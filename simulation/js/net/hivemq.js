// ============================================================================
// Bridge to AWS IoT Core over Secure WebSockets. The Wokwi ESP32 publishes one
// JSON object to home/telemetry; dashboard actions publish to home/cmd/<target>.
// Telemetry is also mirrored through the regular AWS pipeline (shadow,
// Timestream, alerts) by applyMqttTelemetry(). MQTT.js is loaded on demand.
// ============================================================================
import { state, changed } from '../core/state.js';
import { bus } from '../core/bus.js';
import { createLogger } from '../core/logger.js';
import { AWS_IOT } from '../config.js';
import { DEVICE_COMMANDS, setCommandTransport } from './deviceCommands.js';
import { applyMqttTelemetry, setAwsTelemetryError } from './awsTelemetry.js';

const log = createLogger('net:hivemq');
const STORE_KEY = 'smart-home:aws-iot';
const r = state.remote;
const COMMANDS = new Set(Object.keys(DEVICE_COMMANDS));

let client = null;

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ enabled: r.enabled })); } catch { /* ignore */ }
}

function setStatus(status, error = null) {
  if (r.status === status && r.error === error) return;
  r.status = status;
  r.error = error;
  changed();
}

const trace = (dir, topic, payload) => bus.emit('mqtt:message', { t: state.t, dir, topic, payload: { value: payload } });

function onRemoteMessage(topic, payload) {
  const value = payload.toString();
  r.messages++;
  r.lastAt = state.t;
  trace('in', topic, value);
  if (topic === AWS_IOT.telemetryTopic) {
    let data;
    try { data = JSON.parse(value); } catch {
      log.warn('telemetry is not JSON', value);
      setAwsTelemetryError('Invalid telemetry JSON');
      changed();
      return;
    }
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      applyMqttTelemetry(data);
      r.lastTelemetryAt = state.t;
    } else setAwsTelemetryError('Invalid telemetry payload');
  }
  changed();
}

// ---------------- webapp → real house (user actions only) ----------------
function sendCommand({ target, value }) {
  if (!client || r.status !== 'connected' || !COMMANDS.has(target)) return null;
  const topic = `${AWS_IOT.commandPrefix}/${target}`;
  const payload = String(value);
  client.publish(topic, payload);
  trace('out', topic, payload);
  return Promise.resolve({ topic });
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
    setAwsTelemetryError('Could not load MQTT.js');
    log.error('MQTT.js failed to load', err);
    return;
  }
  if (!r.enabled) return;
  const c = mqtt.connect(r.url, {
    clientId: 'smarthome-web-' + Math.random().toString(16).slice(2, 8),
    protocolVersion: AWS_IOT.protocolVersion,
    username: AWS_IOT.username,
    password: AWS_IOT.password,
    reconnectPeriod: AWS_IOT.reconnectS * 1000,
    connectTimeout: 10000,
    clean: true,
  });
  client = c;
  c.on('connect', () => {
    if (client !== c) return;
    setStatus('connected');
    c.subscribe(AWS_IOT.telemetryTopic, { qos: 0 }, err => { if (err) setStatus('error', 'Subscribe refused: ' + err.message); });
  });
  c.on('message', (topic, payload) => { if (client === c) onRemoteMessage(topic, payload); });
  c.on('reconnect', () => { if (client === c) setStatus('connecting'); });
  c.on('offline', () => { if (client === c) setStatus('connecting', 'AWS IoT unreachable, retrying…'); });
  c.on('error', err => {
    if (client !== c) return;
    const message = err && err.message ? err.message : String(err);
    setStatus('error', message);
    setAwsTelemetryError(message);
  });
  c.on('close', () => { if (client === c && r.enabled) setAwsTelemetryError('AWS IoT connection closed'); });
}

function disconnect(updateStatus = true) {
  if (client) { client.end(true); client = null; }
  if (updateStatus) {
    setStatus('off');
    setAwsTelemetryError('MQTT bridge off');
  }
}

/** Turn the real-house MQTT link on / off (remembered in this browser). */
export function setRemoteEnabled(on) {
  r.enabled = !!on;
  save();
  if (r.enabled) connect(); else disconnect();
  changed();
}

export function initAwsBridge() {
  r.url = AWS_IOT.url;
  r.prefix = 'home';
  changed();
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch { saved = {}; }
  const param = new URLSearchParams(location.search).get('aws');
  r.enabled = param !== null ? param === '1' : (typeof saved.enabled === 'boolean' ? saved.enabled : AWS_IOT.autoConnect);
  setCommandTransport(command => sendCommand(command), 'AWS');
  if (r.enabled) connect(); else setAwsTelemetryError('MQTT bridge off');
  window.addEventListener('pagehide', () => disconnect(false));
}
