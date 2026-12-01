import { state, changed } from '../core/state.js';
import { bus } from '../core/bus.js';
import { every, clearEvery } from '../core/timers.js';
import { createLogger } from '../core/logger.js';
import { timestream } from '../cloud/storage.js';
import { AWS_API } from '../config.js';

const log = createLogger('net:aws');
const ADC_MAX = 4095;
const DIVIDER_K = 150;
const FIELDS = [
  'temp', 'hum', 'light_raw', 'brightness_pct', 'main_light_on', 'auto_light',
  'manual_brightness', 'led_pwm', 'detector_enabled', 'motion', 'alarm_ringing',
  'garage_open', 'curtains_open',
];

const recordedTs = new Set();
const lastData = {};
let writeHistory = false;
let recordLocal = true;   // this page writes telemetry into its own Timestream
let timerId = null;
let historyBusy = false;

export const awsStatus = {
  mode: 'connecting',
  live: false,
  lastAt: null,
  lastTs: null,
  error: null,
  historyCount: 0,
};

const has = (obj, key) => !!obj && Object.prototype.hasOwnProperty.call(obj, key);

function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v)) return +v;
  return null;
}

function bool(v) {
  if (typeof v === 'boolean') return v;
  const n = num(v);
  if (n !== null) return n !== 0;
  if (typeof v === 'string') return /^(true|on|yes|1)$/i.test(v.trim());
  return null;
}

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const rawToLux = raw => Math.round(Math.min(800, DIVIDER_K * raw / Math.max(1, ADC_MAX - raw)));

function stamp(ts) {
  const n = num(ts);
  if (n === null) return '—';
  const d = new Date(n);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString();
}

export function renderAwsStatus() {
  const chip = document.getElementById('awsChip');
  if (!chip) return;
  const dot = document.getElementById('awsDot');
  const text = document.getElementById('awsText');
  const time = document.getElementById('awsTime');
  const label = { live: 'Live AWS IoT', fallback: 'Local simulator (fallback)', connecting: 'Connecting to AWS…' }[awsStatus.mode]
    || 'Connecting to AWS…';
  if (text && text.textContent !== label) text.textContent = label;
  if (dot) dot.className = 'dot' + (awsStatus.mode === 'live' ? '' : awsStatus.mode === 'fallback' ? ' off' : ' wait');
  if (time) time.textContent = awsStatus.lastAt ? '· ' + stamp(awsStatus.lastAt) : '· —';
  const api = `${AWS_API.baseUrl}${AWS_API.latestPath}`;
  chip.title = `${label}${awsStatus.error ? ' · ' + awsStatus.error : ''} · ${api}`;
}

function setMode(mode, error = null) {
  if (awsStatus.mode === mode && awsStatus.error === error) return;
  const wasLive = awsStatus.live;
  awsStatus.mode = mode;
  awsStatus.live = mode === 'live';
  awsStatus.error = error;
  if (mode === 'live') log('live AWS telemetry');
  else if (wasLive) log.warn('local simulator fallback', error || '');
  renderAwsStatus();
  bus.emit('aws:status', awsStatus);
  changed();
}

function recordTelemetry(data, ts) {
  const t = num(ts);
  if (t === null) return false;
  const key = Math.round(t);
  if (recordedTs.has(key)) return false;
  recordedTs.add(key);
  if (recordedTs.size > 5000) recordedTs.delete(recordedTs.values().next().value);
  const pointT = state.t + (t - Date.now()) / 1000;
  const temp = num(data.temp), hum = num(data.hum), raw = num(data.light_raw);
  const pct = num(data.brightness_pct), moisture = num(data.moisture);
  const lightOn = bool(data.main_light_on);
  if (temp !== null) timestream.write('temperature', temp, pointT);
  if (hum !== null) timestream.write('humidity', hum, pointT);
  if (lightOn !== null) timestream.write('light_on', lightOn ? 1 : 0, pointT);
  // HiveMQ's ESP32 sends brightness_pct instead of the ADC raw value.
  const luxRaw = raw !== null ? raw : (pct !== null ? pct / 100 * ADC_MAX : null);
  if (luxRaw !== null && luxRaw >= 0) timestream.write('lux', rawToLux(luxRaw), pointT);
  if (moisture !== null) timestream.write('moisture', clamp(moisture, 0, 100), pointT);
  return true;
}

function applyTelemetry(data, ts, { updateState = true, record = true, merge = true } = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  if (merge) for (const key of FIELDS) if (has(data, key)) lastData[key] = data[key];
  const d = merge ? lastData : data;
  let applied = false;
  const mark = () => { applied = true; };

  if (updateState) {
    if (has(data, 'temp') || has(data, 'hum')) {
      const temp = num(d.temp), hum = num(d.hum);
      if (temp !== null) { state.env.temp = temp; mark(); }
      if (hum !== null) { state.env.hum = hum; mark(); }
      if (temp !== null || hum !== null) { state.env.updatedAt = state.t; mark(); }
    }
    if (has(data, 'light_raw')) {
      const raw = num(d.light_raw);
      if (raw !== null) {
        state.room.lightRaw = raw;
        state.room.lux = rawToLux(raw);
        state.room.luxUpdatedAt = state.t;
        mark();
      }
    }
    if (has(data, 'brightness_pct')) {
      const pct = num(d.brightness_pct);
      if (pct !== null) { state.room.ldrPct = clamp(pct, 0, 100); mark(); }
    }
    if (has(data, 'main_light_on')) {
      const on = bool(d.main_light_on);
      if (on !== null) { state.room.light = on; mark(); }
    }
    if (has(data, 'auto_light')) {
      const auto = bool(d.auto_light);
      if (auto !== null) { state.room.lampMode = auto ? 'auto' : 'manual'; mark(); }
    }
    if (has(data, 'manual_brightness')) {
      const pct = num(d.manual_brightness);
      if (pct !== null) { state.room.brightness = clamp(pct, 0, 100); mark(); }
    }
    if (has(data, 'led_pwm')) {
      const pwm = num(d.led_pwm);
      if (pwm !== null) { state.room.ledPwm = clamp(pwm, 0, 255); mark(); }
    }
    if (has(data, 'detector_enabled')) {
      const armed = bool(d.detector_enabled);
      if (armed !== null) { state.security.armed = armed; mark(); }
    }
    if (has(data, 'motion')) {
      const motion = bool(d.motion);
      if (motion !== null) {
        state.security.motion = motion;
        state.security.lastRoomMotion = motion ? state.t : -999;
        mark();
      }
    }
    if (has(data, 'alarm_ringing')) {
      const alarm = bool(d.alarm_ringing);
      if (alarm !== null) {
        state.security.alarm = alarm;
        if (!alarm) state.security.alarmSources = [];
        mark();
      }
    }
    if (has(data, 'garage_open')) {
      const open = bool(d.garage_open);
      if (open !== null) {
        state.garage.target = open ? 1 : 0;
        state.garage.blinds = open ? 1 : 0;
        mark();
      }
    }
    if (has(data, 'curtains_open')) {
      const open = bool(d.curtains_open);
      if (open !== null) {
        state.room.curtainsTarget = open ? 1 : 0;
        state.room.curtains = open ? 1 : 0;
        mark();
      }
    }
  }

  if (record && recordTelemetry(d, ts)) applied = true;
  return applied;
}

/**
 * Feed telemetry from a real broker into the simulator's state/history.
 * markAws = false is used by the HiveMQ bridge: the data is identical, but it
 * arrived on the *other* link, so it must not make AWS look connected.
 */
export function applyMqttTelemetry(data, { markAws = true } = {}) {
  const ts = Date.now();
  const applied = applyTelemetry(data, ts, { updateState: true, record: true, merge: true });
  if (markAws) {
    awsStatus.lastTs = Math.round(ts);
    awsStatus.lastAt = Math.round(ts);
    setMode('live');
  }
  return applied;
}

export function setAwsTelemetryError(error) {
  if (awsStatus.lastAt === null) awsStatus.lastAt = Date.now();
  setMode('fallback', error && error.message ? error.message : String(error));
}

async function fetchJson(path) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), AWS_API.timeoutMs);
  try {
    const res = await fetch(`${AWS_API.baseUrl}${path}`, {
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function pollLatest() {
  try {
    const json = await fetchJson(AWS_API.latestPath);
    const data = json && json.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('no telemetry data');
    const ts = num(json.ts) ?? Date.now();
    applyTelemetry(data, ts, { updateState: true, record: recordLocal, merge: true });
    awsStatus.lastTs = Math.round(ts);
    awsStatus.lastAt = Math.round(ts);
    setMode('live');
  } catch (err) {
    awsStatus.error = err && err.message ? err.message : String(err);
    if (awsStatus.lastAt === null) awsStatus.lastAt = Date.now();
    setMode('fallback', awsStatus.error);
  }
}

export async function loadAwsHistory({ force = false } = {}) {
  if (!AWS_API.enabled) return;
  if (force) recordedTs.clear();
  if (historyBusy) return;
  historyBusy = true;
  try {
    const minutes = encodeURIComponent(String(AWS_API.historyMinutes));
    const json = await fetchJson(`${AWS_API.historyPath}?minutes=${minutes}`);
    const items = Array.isArray(json && json.items) ? json.items : [];
    let added = 0;
    for (const item of items) {
      if (!item || !item.data || typeof item.data !== 'object' || Array.isArray(item.data)) continue;
      if (applyTelemetry(item.data, item.ts, { updateState: false, record: true, merge: false })) added++;
    }
    awsStatus.historyCount = items.length;
    bus.emit('aws:history', { count: items.length, added });
    renderAwsStatus();
  } catch (err) {
    log.warn('history unavailable', err && err.message ? err.message : String(err));
  } finally {
    historyBusy = false;
  }
}

export function initAwsTelemetry({ writeHistory: history = false, localRecording = true } = {}) {
  if (timerId !== null) return;
  writeHistory = !!history;
  recordLocal = !!localRecording;
  renderAwsStatus();
  if (!AWS_API.enabled) return;
  pollLatest();
  if (writeHistory) loadAwsHistory();
  timerId = every(AWS_API.pollMs, pollLatest);
}

export function stopAwsTelemetry() {
  if (timerId === null) return;
  clearEvery(timerId);
  timerId = null;
}
