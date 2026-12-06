// ============================================================================
// SECOND real-house bridge: HiveMQ over Secure WebSockets. Runs alongside the
// AWS IoT Core bridge in hivemq.js — both are live at the same time.
//
//   ESP32 ── telemetry ──► AWS      (home/telemetry)      → simulation
//   ESP32 ── telemetry ──► HiveMQ   (<prefix>/telemetry)  → simulation
//   ESP32 ── states ─────► HiveMQ   (<prefix>/<device>)   → simulation
//   Google Home (Sinric) ─► HiveMQ  (<prefix>/<device>/set) → ESP32
//   simulation buttons ──► HiveMQ  (<prefix>/<device>/set) → ESP32
//
// This is the SAME topic scheme google_bridge.py uses, so the simulator, the
// real ESP32 and Google Home all stay in sync on the public broker.
// ============================================================================
import { state, changed } from '../core/state.js';
import { bus } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { HIVE } from '../config.js';
import { devices } from '../devices/index.js';
import { addCommandTransport } from './deviceCommands.js';
import { applyMqttTelemetry } from './awsTelemetry.js';

const log = createLogger('net:home-link');
const STORE_KEY = 'smart-home:hivemq';
const { lightNode, garageNode, curtainNode, securityNode } = devices;
const h = state.hive;

let client = null;
let connecting = false;
let generation = 0;  // invalidates a connect attempt that was superseded
const outbox = [];   // commands clicked while the link was down — never dropped

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ enabled: h.enabled })); } catch { /* ignore */ }
}

// Simulation command target → HiveMQ topic key (what the ESP32 subscribes to).
const TARGET_KEY = {
  main_light: 'light/power',
  auto_light: 'light/mode',
  brightness: 'light/brightness',
  detector: 'detector',
  alarm: 'alarm',
  garage: 'garage',
  curtains: 'curtains',
};

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v
  : typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : null);

function setStatus(status, error = null) {
  if (h.status === status && h.error === error) return;
  h.status = status;
  h.error = error;
  changed();
}

const trace = (dir, topic, payload) => bus.emit('mqtt:message', { t: state.t, dir, topic, payload: { value: payload } });

// ---------------- HiveMQ → simulator ----------------
function applyState(key, value) {
  switch (key) {
    case 'light/power': lightNode.setLight(value === 'ON'); break;
    case 'light/mode': lightNode.setMode(value === 'AUTO' ? 'auto' : 'manual'); break;
    case 'light/brightness': {
      const n = num(value);
      if (n !== null) lightNode.setBrightness(n);
      break;
    }
    case 'light/pwm': {
      const n = num(value);
      if (n !== null) lightNode.setPwm(n);
      break;
    }
    case 'garage': garageNode.setBlinds(value === 'ON' ? 1 : 0, 'remote'); break;
    case 'curtains': curtainNode.setCurtains(value === 'ON', 'remote'); break;
    case 'alarm': securityNode.setRemoteAlarm(value === 'TRIGGERED'); break;
    case 'detector': {
      const armed = value === 'ON';
      if (state.security.armed !== armed) securityNode.setArmed(armed);
      break;
    }
    default: break;
  }
}

function onMessage(topic, payload) {
  if (topic.endsWith('/set')) return;                       // our own commands echo back
  if (!topic.startsWith(HIVE.prefix + '/')) return;
  const key = topic.slice(HIVE.prefix.length + 1);
  const value = payload.toString().trim();
  h.messages++;
  trace('in', topic, value);

  if (key === 'telemetry') {
    let data;
    try { data = JSON.parse(value); } catch { log.warn('telemetry is not JSON', value); changed(); return; }
    // Same JSON as AWS, but it arrived on HiveMQ — don't mark AWS as live.
    if (data && typeof data === 'object' && !Array.isArray(data)) applyMqttTelemetry(data, { markAws: false });
  } else applyState(key, value);                            // retained device states

  changed();
}

// ---------------- simulator → HiveMQ (user actions only) ----------------
function flush() {
  if (!client || h.status !== 'connected') return;
  while (outbox.length) {
    const msg = outbox.shift();
    client.publish(msg.topic, msg.payload);
    trace('out', msg.topic, msg.payload);
    msg.done({ topic: msg.topic });
  }
}

function sendCommand({ target, value }) {
  const key = TARGET_KEY[target];
  if (!key) return null;

  // DEVICE_COMMANDS sends strings ('ON'/'OFF', 'OPEN'/'CLOSE'), not just booleans.
  // 'OFF' is truthy — never use a bare `value ? A : B` check here.
  const yes = value === true || /^(ON|OPEN|AUTO|TRUE|1)$/i.test(String(value));
  let payload = String(value);
  if (key === 'light/mode') payload = yes ? 'AUTO' : 'MANUAL';
  else if (key === 'garage' || key === 'curtains') payload = yes ? 'ON' : 'OFF';
  else if (key === 'alarm') payload = yes ? 'ON' : 'STOP';   // ESP32 accepts STOP/OFF/0

  const topic = `${HIVE.prefix}/${key}/set`;
  if (client && h.status === 'connected') {
    client.publish(topic, payload);
    trace('out', topic, payload);
    return Promise.resolve({ topic });
  }

  // Link still down / reconnecting: keep the command and bring the link up now
  // instead of silently dropping the user's click.
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const i = outbox.findIndex(m => m.done === done);
      if (i >= 0) outbox.splice(i, 1);
      reject(new Error(`Google Home link ${h.status} — timed out before sending`));
    }, 8000);
    const done = result => { clearTimeout(timer); resolve(result); };
    outbox.push({ topic, payload, done });
    setHiveEnabled(true);            // make sure the bidirectional link is live
    if (!client) connect();
  });
}

// ---------------- connection ----------------
async function connect() {
  if (connecting) return;
  disconnect(false);
  connecting = true;
  const gen = ++generation;
  setStatus('connecting');
  let mqtt;
  try {
    ({ default: mqtt } = await import('mqtt'));
  } catch (err) {
    connecting = false;
    setStatus('error', 'Could not load MQTT.js from the CDN (offline?)');
    log.error('MQTT.js failed to load', err);
    return;
  }
  if (!h.enabled || gen !== generation) { connecting = false; return; }
  const c = mqtt.connect(HIVE.url, {
    clientId: 'smarthome-sim-' + Math.random().toString(16).slice(2, 8),
    protocolVersion: 4,
    reconnectPeriod: HIVE.reconnectS * 1000,
    connectTimeout: 10000,
    clean: true,
  });
  client = c;
  connecting = false;
  const live = () => client === c && gen === generation;
  c.on('connect', () => {
    if (!live()) return;
    setStatus('connected');
    flush();                         // deliver anything clicked while connecting
    c.subscribe(`${HIVE.prefix}/#`, { qos: 0 }, err => { if (err) setStatus('error', 'Subscribe refused: ' + err.message); });
  });
  c.on('message', (topic, payload) => { if (live()) onMessage(topic, payload); });
  c.on('reconnect', () => { if (live()) setStatus('connecting'); });
  c.on('offline', () => { if (live()) setStatus('connecting', 'Google Home link unreachable, retrying…'); });
  c.on('error', err => { if (!live()) return; setStatus('error', err && err.message ? err.message : String(err)); });
}

function disconnect(updateStatus = true) {
  generation++;
  connecting = false;
  if (client) { client.end(true); client = null; }
  if (updateStatus) setStatus('off');
}

export function setHiveEnabled(on) {
  const toggle = h.enabled !== !!on;
  h.enabled = !!on;
  save();
  if (!h.enabled) disconnect();
  else if (toggle || !client) connect();
  changed();
}

export function initHiveBridge() {
  addCommandTransport(sendCommand, 'Google Home link');
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch { saved = {}; }
  const param = new URLSearchParams(location.search).get('hive');
  h.enabled = param !== null ? param === '1' : (typeof saved.enabled === 'boolean' ? saved.enabled : true);
  if (h.enabled) connect();
  window.addEventListener('pagehide', () => disconnect(false));
}
