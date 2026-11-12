// ============================================================================
// Dashboard side of the simulator link (see net/protocol.js).
// Keeps LOCAL MIRRORS of what the simulator's cloud holds — the device shadow
// (core/state.js), Timestream and DynamoDB (cloud/storage.js) — and replays the
// live events on this page's own event bus, so the shared UI modules (charts,
// MQTT / CloudWatch consoles, toasts, event log, data path) work unchanged.
// It follows one simulator tab (host id) and re-syncs when another takes over.
// ============================================================================
import { state } from '../core/state.js';
import { bus } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { timestream, dynamodb } from '../cloud/storage.js';
import { CHANNEL, HOST_TIMEOUT_MS } from '../net/protocol.js';

const log = createLogger('net:dashboard');

export const link = {
  online: false,
  host: null,
  lastSeen: 0,
  counts: {},        // MQTT messages per topic (from the broker)
  lambdas: {},       // Lambda memory
  mqtt: [],          // recent MQTT messages (for the traffic statistics)
  onFrame: null,     // CCTV frame handler (set by cctv.js)
};

let ch = null;

function applySnapshot(s) {
  for (const [k, v] of Object.entries(s.state)) state[k] = v;   // mirror of the device shadow
  link.counts = s.counts || {};
  link.lambdas = s.lambdas || {};
}

function resetMirrors(h) {
  timestream.load(h.timestream);
  dynamodb.clear();
  bus.emit('link:reset');
  applySnapshot(h.snapshot);
  for (const item of h.dynamodb || []) dynamodb.putItem(item.table, item);   // also fills the event log
  link.mqtt = (h.mqtt || []).slice();
  for (const msg of h.mqtt || []) bus.emit('mqtt:message', msg);
  for (const entry of h.cloudwatch || []) bus.emit('cloudwatch', entry);
}

function handle(m) {
  switch (m.type) {
    case 'history': resetMirrors(m); bus.emit('state:changed'); break;
    case 'snapshot': applySnapshot(m); bus.emit('state:changed'); break;
    case 'mqtt':
      link.mqtt.push(m.msg);
      if (link.mqtt.length > 2000) link.mqtt.shift();
      bus.emit('mqtt:message', m.msg);
      break;
    case 'cloudwatch': bus.emit('cloudwatch', m.entry); break;
    case 'sns': bus.emit('sns', m.entry); break;
    case 'toast': bus.emit('toast', m); break;
    case 'flow': bus.emit('flow', m); break;
    case 'dynamodb': dynamodb.putItem(m.table, m.item); break;
    case 'ts': timestream.write(m.measure, m.v, m.t); break;
    case 'frame': link.onFrame?.(m); break;
    case 'bye': setOnline(false); link.host = null; break;
    default: break;
  }
}

function setOnline(on) {
  if (link.online === on) return;
  link.online = on;
  log(on ? `connected to simulator ${link.host}` : 'simulator offline');
  bus.emit('link:status', on);
}

export function connectLink() {
  if (typeof BroadcastChannel === 'undefined') { setOnline(false); return; }
  ch = new BroadcastChannel(CHANNEL);
  ch.onmessage = e => {
    const m = e.data || {};
    if (!m.host) return;
    const now = performance.now();
    if (link.host && m.host !== link.host) {
      if (link.online && now - link.lastSeen < HOST_TIMEOUT_MS) return;   // stay with the current simulator
      link.host = null;
    }
    if (!link.host) {
      if (m.type === 'bye') return;
      link.host = m.host;                       // new simulator: ask for everything
      ch.postMessage({ type: 'hello' });
    }
    link.lastSeen = now;
    if (m.type !== 'bye') setOnline(true);
    handle(m);
  };
  ch.postMessage({ type: 'hello' });
  setInterval(() => {
    if (link.online && performance.now() - link.lastSeen > HOST_TIMEOUT_MS) { setOnline(false); link.host = null; }
    if (!link.online) ch.postMessage({ type: 'hello' });
  }, 1000);
}

/** Run an action in the simulator (same names as actions.js). */
export function act(name, ...args) {
  if (!ch || !link.online) { bus.emit('toast', { title: 'Simulator offline', sub: 'Open the 3D simulator to control the house', kind: 'info' }); return; }
  ch.postMessage({ type: 'action', name, args });
}

/** Ask the simulator to keep streaming its CCTV camera (renew every second). */
export function requestCctv() {
  if (ch && link.online) ch.postMessage({ type: 'cctv' });
}
