// ============================================================================
// Bridge to the REAL house on a public MQTT broker (HiveMQ) over a WebSocket.
// Opt-in (🌐 button / dashboard), remembered in this browser.
//
//   real house ──(retained states)──► 3D house      digital twin: the scene
//   3D clicks  ──(prefix/<topic>/set)──► real house  follows the real devices
//
// Remote topics under REMOTE.prefix (see config.js):
//   light/power ON|OFF · light/mode AUTO|MANUAL · light/brightness 0–100 · light/pwm 0–255
//   garage ON|OFF → garage blinds · curtains ON|OFF → window curtains
//   alarm TRIGGERED|STOPPED · detector ON|OFF → alarm armed
//   telemetry {"temp","hum","brightness_pct","led_pwm"} → DHT11 telemetry inside the simulator
// Only the user's own actions are sent to the real house (source "manual"):
// simulated automations (PIR, Lambdas) never move real devices.
// MQTT.js is loaded from the CDN on first connection (import map "mqtt").
// ============================================================================
import { state, changed } from '../core/state.js';
import { bus } from '../core/bus.js';
import { publish, subscribe } from '../cloud/iotCore.js';
import { createLogger } from '../core/logger.js';
import { devices } from '../devices/index.js';
import { REMOTE, TOPICS } from '../config.js';
import { links, setLink } from './links.js';

const log = createLogger('net:hivemq');
const STORE_KEY = 'smart-home:hivemq';
const r = state.remote;
const { lightNode, garageNode, curtainNode, securityNode } = devices;

let client = null;
let applying = false;                 // true while a remote message is applied (no echo back)
const known = {};                     // last value seen / sent per remote topic

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : null));

/** Topic prefix rules: no wildcards, no leading / trailing slash. */
export function validPrefix(p) {
  p = String(p || '').trim();
  return p && !/[#+\s]/.test(p) && !p.startsWith('/') && !p.endsWith('/') ? p : null;
}

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ enabled: r.enabled, prefix: r.prefix })); } catch { /* ignore */ }
}

function setStatus(status, error = null) {
  if (r.status === status && r.error === error) return;
  r.status = status;
  r.error = error;
  changed();
}

/** Show HiveMQ traffic in the MQTT log (dir "in" / "out"). */
const trace = (dir, topic, payload) => bus.emit('mqtt:message', { t: state.t, dir, topic, payload: { value: payload } });

// ---------------- real house → simulator ----------------
const HANDLERS = {
  'light/power': v => lightNode.setLight(v === 'ON'),
  'light/mode': v => lightNode.setMode(v === 'AUTO' ? 'auto' : 'manual'),
  'light/brightness': v => { const n = num(v); if (n !== null) lightNode.setBrightness(n); },
  'light/pwm': v => { const n = num(v); if (n !== null) lightNode.setPwm(n); },
  garage: v => garageNode.setBlinds(v === 'ON' ? 1 : 0, 'remote'),
  curtains: v => curtainNode.setCurtains(v === 'ON', 'remote'),
  alarm: v => securityNode.setRemoteAlarm(v === 'TRIGGERED'),
  detector: v => { const armed = v === 'ON'; if (state.security.armed !== armed) securityNode.setArmed(armed); },
  telemetry: v => {
    let data;
    try { data = JSON.parse(v); } catch { log.warn('telemetry is not JSON', v); return; }
    const temperature = num(data.temp), humidity = num(data.hum), pwm = num(data.led_pwm), ldr = num(data.brightness_pct);
    if (pwm !== null) lightNode.setPwm(pwm);
    if (ldr !== null) { state.room.ldrPct = Math.max(0, Math.min(100, ldr)); changed(); }
    const env = {};
    if (temperature !== null) env.temperature = temperature;
    if (humidity !== null) env.humidity = humidity;
    if (Object.keys(env).length) publish(TOPICS.ENV, env);      // → shadow, Timestream, alerts, thermostat
    r.lastTelemetryAt = state.t;
  },
};

function onRemoteMessage(topic, payload) {
  if (!topic.startsWith(r.prefix + '/') || topic.endsWith('/set')) return;   // our own commands echo back
  const key = topic.slice(r.prefix.length + 1);
  const value = payload.toString().trim();
  r.messages++;
  r.lastAt = state.t;
  known[key] = value;
  trace('in', topic, value);
  const handler = HANDLERS[key];
  if (!handler) { changed(); return; }
  applying = true;
  try { handler(value); } catch (err) { log.error(`failed to apply ${topic}`, err); } finally { applying = false; }
  changed();
}

// ---------------- simulator → real house (user actions only) ----------------
function send(key, value) {
  if (!client || r.status !== 'connected' || applying) return;
  if (known[key] === value) return;            // the real house is already there
  known[key] = value;
  const topic = `${r.prefix}/${key}/set`;
  client.publish(topic, value);
  trace('out', topic, value);
}

function watchLocalChanges() {
  subscribe(TOPICS.LIGHT_STATE, p => {
    send('light/power', p.light === 'on' ? 'ON' : 'OFF');
    send('light/mode', p.mode === 'auto' ? 'AUTO' : 'MANUAL');
    send('light/brightness', String(p.brightness));
  }, 'bridge:hivemq');
  subscribe(TOPICS.SECURITY_MODE, p => send('detector', p.armed ? 'ON' : 'OFF'), 'bridge:hivemq');
  subscribe(TOPICS.BLINDS_STATE, p => {
    // your own clicks, and face-access decisions (a real person at the real camera), move the real garage
    if ((p.source === 'manual' || p.source === 'face') && (p.blinds === 'opening' || p.blinds === 'closing')) send('garage', p.target > 0 ? 'ON' : 'OFF');
  }, 'bridge:hivemq');
  subscribe(TOPICS.CURTAINS_STATE, p => {
    if (p.source === 'manual') send('curtains', p.curtains === 'opening' ? 'ON' : 'OFF');
  }, 'bridge:hivemq');
}

// ---------------- connection ----------------
async function connect() {
  disconnect(false);
  setStatus('connecting');
  let mqtt;
  try {
    ({ default: mqtt } = await import('mqtt'));
  } catch (err) {
    setStatus('error', 'Could not load MQTT.js from the CDN (offline?)');
    log.error('MQTT.js failed to load', err);
    return;
  }
  if (!r.enabled) return;                      // switched off while loading
  r.url = links.brokerUrl;
  for (const k of Object.keys(known)) delete known[k];
  const c = mqtt.connect(r.url, {
    clientId: 'SmartHome3D_' + Math.random().toString(16).slice(2, 8),
    reconnectPeriod: REMOTE.reconnectS * 1000,
    connectTimeout: 10000,
    clean: true,
  });
  client = c;
  c.on('connect', () => {
    if (client !== c) return;
    log(`connected to ${r.url}, subscribing ${r.prefix}/#`);
    setStatus('connected');
    c.subscribe(`${r.prefix}/#`, { qos: 0 }, err => { if (err) setStatus('error', 'Subscribe refused: ' + err.message); });
  });
  c.on('message', (topic, payload) => { if (client === c) onRemoteMessage(topic, payload); });
  c.on('reconnect', () => { if (client === c) setStatus('connecting'); });
  c.on('offline', () => { if (client === c) setStatus('connecting', 'Broker unreachable, retrying…'); });
  c.on('error', err => { if (client === c) setStatus('error', err.message); });
}

function disconnect(updateStatus = true) {
  if (client) { client.end(true); client = null; }
  if (updateStatus) setStatus('off');
}

/** Turn the real-house link on / off (remembered in this browser). */
export function setRemoteEnabled(on, prefix, url) {
  let reconnect = r.enabled !== !!on;
  if (prefix !== undefined) {
    const p = validPrefix(prefix);
    if (!p) { bus.emit('toast', { title: 'Invalid topic prefix', sub: 'Example: houssem/smarthome (no #, + or spaces)', kind: 'info' }); return; }
    reconnect = reconnect || p !== r.prefix;
    r.prefix = p;
  }
  if (url !== undefined && url !== null && String(url).trim()) {
    const next = setLink('brokerUrl', url);
    if (!next) {
      bus.emit('toast', { title: 'Invalid broker link', sub: 'Use ws:// or wss://… (MQTT over WebSocket)', kind: 'error' });
      return;
    }
    reconnect = reconnect || next !== r.url;
    r.url = next;
  }
  r.enabled = !!on;
  save();
  if (r.enabled && (reconnect || !client)) connect(); else if (!r.enabled) disconnect();
  changed();
}

// A link edited in the other tab (or by "Use defaults") takes effect here too.
bus.on('links:changed', ({ kind }) => {
  if (kind !== 'brokerUrl' || links.brokerUrl === r.url) return;
  r.url = links.brokerUrl;
  if (r.enabled) connect(); else changed();
});

export function initHiveMq() {
  r.url = links.brokerUrl;
  r.prefix = REMOTE.prefix;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}'); } catch { /* ignore */ }
  if (validPrefix(saved.prefix)) r.prefix = saved.prefix;
  const param = new URLSearchParams(location.search).get('hivemq');   // ?hivemq=1 / ?hivemq=0
  r.enabled = param !== null ? param === '1' : !!saved.enabled;
  watchLocalChanges();
  if (r.enabled) connect();
  window.addEventListener('pagehide', () => disconnect(false));
}
