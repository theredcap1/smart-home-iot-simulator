// ============================================================================
// AWS IoT Core (simulated): the MQTT broker.
// Devices and IoT rules subscribe with MQTT topic filters (+ and # wildcards).
// Every message is emitted on the bus as "mqtt:message" for the console.
//
// Debug:  app.iot.publish('home/room/light/cmd', {light:'on'}, {from:'cloud'})
//         app.iot.subscriptions()
//         ?debug=mqtt  logs every message in the browser console
// ============================================================================
import { bus } from '../core/bus.js';
import { state } from '../core/state.js';
import { createLogger } from '../core/logger.js';

const log = createLogger('mqtt');
const subs = [];
const counts = {};          // messages per topic since start (dashboard statistics)

/** MQTT topic-filter matching: "+" = one level, "#" = all remaining levels. */
export function topicMatches(filter, topic) {
  const f = filter.split('/'), t = topic.split('/');
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '#') return true;
    if (f[i] !== '+' && f[i] !== t[i]) return false;
  }
  return f.length === t.length;
}

export function subscribe(filter, handler, who = 'anonymous') {
  subs.push({ filter, handler, who });
  log(`SUB ${filter}  ← ${who}`);
}

/**
 * Publish a message.
 * @param {'device'|'cloud'} opts.from  device = uplink (sensor → cloud), cloud = downlink command
 */
export function publish(topic, payload, { from = 'device' } = {}) {
  const dir = from === 'cloud' ? 'down' : 'up';
  const msg = { t: state.t, dir, topic, payload };
  counts[topic] = (counts[topic] || 0) + 1;
  log(`${dir === 'up' ? '↑' : '↓'} ${topic}`, payload);
  bus.emit('mqtt:message', msg);
  bus.emit('flow', dir === 'up'
    ? { nodes: ['dev', 'wifi', 'iot'] }
    : { nodes: ['lambda', 'iot', 'wifi', 'dev'], delay: 650 });

  for (const s of subs) {
    if (!topicMatches(s.filter, topic)) continue;
    try { s.handler(payload, topic); }
    catch (err) { log.error(`subscriber "${s.who}" failed on ${topic}`, err); }
  }
}

export const subscriptions = () => subs.map(s => `${s.filter}  →  ${s.who}`);
export const topicCounts = () => ({ ...counts });
