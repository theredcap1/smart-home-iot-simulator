import { state, changed } from '../core/state.js';
import { bus } from '../core/bus.js';
import { AWS_API } from '../config.js';
import { awsStatus } from './awsTelemetry.js';
import { links } from './links.js';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
let transport = null;

export const commandUrl = () => `${links.apiUrl}${AWS_API.commandPath}`;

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
    const response = await fetch(commandUrl(), {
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
  const request = transport
    ? transport(payload, message)
    : (isLive() ? postCommand(payload) : null);
  if (!request || typeof request.then !== 'function') return;
  request.then(result => {
    bus.emit('toast', {
      title: `${LABELS[payload.target] || payload.target} command sent`,
      sub: `${payload.target} = ${payload.value}${result && result.topic ? ` · ${result.topic}` : ''}`,
      kind: 'ok',
    });
  }).catch(error => {
    bus.emit('toast', {
      title: 'Command failed',
      sub: `${payload.target}: ${error && error.message ? error.message : 'request failed'}`,
      kind: 'error',
    });
  });
}

export function setCommandTransport(fn) {
  transport = typeof fn === 'function' ? fn : null;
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
