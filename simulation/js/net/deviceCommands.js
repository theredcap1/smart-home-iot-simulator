import { state, changed } from '../core/state.js';
import { bus } from '../core/bus.js';
import { API_URL, AWS_API } from '../config.js';
import { awsStatus } from './awsTelemetry.js';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const transports = [];   // AWS bridge + HiveMQ bridge can both receive a command
const names = [];        // same index, for an honest "sent via …" toast

export const commandUrl = `${API_URL}${AWS_API.commandPath}`;

const LABELS = {
  main_light: 'Main light',
  auto_light: 'Auto light mode',
  brightness: 'Brightness',
  detector: 'Motion detector',
  alarm: 'Alarm',
  garage: 'Garage door',
  curtains: 'Curtains',
};

export const DEVICE_COMMANDS = {
  main_light: value => ({ target: 'main_light', value: value ? 'ON' : 'OFF' }),
  auto_light: value => ({ target: 'auto_light', value: value ? 'ON' : 'OFF' }),
  brightness: value => ({ target: 'brightness', value: clamp(Math.round(Number(value) || 0), 0, 100) }),
  detector: value => ({ target: 'detector', value: value ? 'ON' : 'OFF' }),
  alarm: value => ({ target: 'alarm', value: value ? 'ON' : 'OFF' }),
  garage: value => ({ target: 'garage', value: value ? 'OPEN' : 'CLOSE' }),
  curtains: value => ({ target: 'curtains', value: value ? 'OPEN' : 'CLOSE' }),
};

const ACTION_COMMANDS = {
  toggleLight: () => ['main_light', !state.room.light],
  setLampMode: mode => ['auto_light', mode === 'auto'],
  setLampBrightness: pct => ['brightness', pct],
  toggleArmed: () => ['detector', !state.security.armed],
  toggleAlarm: () => ['alarm', !state.security.alarm],
  setAlarm: active => ['alarm', active],
  toggleCurtains: () => ['curtains', state.room.curtainsTarget === 0],
  toggleBlinds: () => ['garage', state.garage.target === 0],
  setBlindsPosition: pct => ['garage', pct > 0],
};

function applyOptimistic(name, value) {
  switch (name) {
    case 'main_light': state.room.light = !!value; break;
    case 'auto_light': state.room.lampMode = value ? 'auto' : 'manual'; break;
    case 'brightness': state.room.brightness = clamp(Math.round(Number(value) || 0), 0, 100); break;
    case 'detector':
      state.security.armed = !!value;
      if (!value) state.security.alarm = false;
      break;
    case 'alarm':
      state.security.alarm = !!value;
      if (!value) state.security.alarmSources = [];
      break;
    case 'garage': state.garage.target = value ? 1 : 0; break;
    case 'curtains': state.room.curtainsTarget = value ? 1 : 0; break;
    default: return;
  }
  changed();
}

async function postCommand(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AWS_API.timeoutMs);
  try {
    const response = await fetch(commandUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json().catch(() => ({}));
    if (result && result.ok === false) throw new Error(result.error || 'command rejected');
    return result;
  } finally {
    clearTimeout(timer);
  }
}

function isLive() {
  return AWS_API.enabled && awsStatus.live;
}

function dispatchTransport(payload, message) {
  const live = transports.map((fn, i) => ({ name: names[i], request: fn(payload, message) }))
    .filter(c => c.request && typeof c.request.then === 'function');
  if (!live.length && isLive()) live.push({ name: 'AWS API', request: postCommand(payload) });

  if (!live.length) {
    // Only warn when the user believes a real house is linked — otherwise the
    // simulator is intentionally standalone and silence is correct.
    if (state.remote.enabled || state.hive.enabled) {
      bus.emit('toast', {
        title: 'Command not sent — no broker connected',
        sub: `${payload.target}: AWS ${state.remote.status}, Google Home link ${state.hive.status}`,
        kind: 'warn',
      });
    }
    return;
  }

  Promise.allSettled(live.map(c => c.request)).then(results => {
    const failed = results.map((r, i) => ({ ...r, name: live[i].name })).filter(r => r.status === 'rejected');
    if (failed.length) {
      bus.emit('toast', {
        title: 'Command failed',
        sub: `${payload.target} via ${failed.map(f => f.name).join(', ')}: ${
          failed[0].reason && failed[0].reason.message ? failed[0].reason.message : 'request failed'}`,
        kind: 'error',
      });
      return;
    }
    const sent = results.map((r, i) => `${live[i].name} → ${r.value && r.value.topic || 'sent'}`).join(' · ');
    bus.emit('toast', {
      title: `${LABELS[payload.target] || payload.target} command sent`,
      sub: `${payload.target} = ${payload.value} via ${sent}`,
      kind: 'ok',
    });
  });
}

export function setCommandTransport(fn, name = 'AWS') {
  transports.length = 0;
  names.length = 0;
  if (typeof fn === 'function') { transports.push(fn); names.push(name); }
}

/** Add another command destination (the HiveMQ bridge) without replacing AWS. */
export function addCommandTransport(fn, name = 'MQTT') {
  if (typeof fn === 'function') { transports.push(fn); names.push(name); }
}

export function sendDeviceCommand(name, value, meta = {}) {
  const build = DEVICE_COMMANDS[name];
  if (!build) return null;
  const payload = build(value);
  if (meta.optimistic) applyOptimistic(name, value);
  const { optimistic, ...eventMeta } = meta;
  const message = { ...payload, ...eventMeta, ts: Date.now() };
  bus.emit('device:command', message);
  dispatchTransport(payload, message);
  return message;
}

export function sendActionCommand(action, ...args) {
  const build = ACTION_COMMANDS[action];
  if (!build) return null;
  const [name, value] = build(...args);
  return sendDeviceCommand(name, value, { action, optimistic: true });
}
