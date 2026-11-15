// ============================================================================
// 🐞 Debug panel (button in the header, or press the ` key).
// Shows live: state (device shadow), Lambda memory, MQTT subscriptions,
// IoT rules, schedules, Timestream sizes. Lets you pause + step one second,
// publish any MQTT message by hand, and switch console log namespaces.
// ============================================================================
import { state } from '../core/state.js';
import { bus } from '../core/bus.js';
import { step } from '../core/clock.js';
import { setDebug, getDebug } from '../core/logger.js';
import { publish, subscriptions } from '../cloud/iotCore.js';
import { RULES } from '../cloud/iotRules.js';
import { SCHEDULES } from '../cloud/scheduler.js';
import { registry as lambdas } from '../cloud/lambdas/runtime.js';
import { timestream, s3 } from '../cloud/storage.js';
import { TOPICS } from '../config.js';
import { $ } from './dom.js';

let open = false;

// Sample messages for the "Publish" form. Temperature and humidity only change
// through messages like these (or a real DHT11 publishing the same topic).
// Soil moisture is simulated: change it by clicking the soil bed in 3D.
const PRESETS = [
  { name: '🌡 Comfortable room (23 °C, 50 %)', topic: TOPICS.ENV, payload: { temperature: 23, humidity: 50 }, from: 'device' },
  { name: '🥵 Hot & humid (33 °C, 82 %)', topic: TOPICS.ENV, payload: { temperature: 33, humidity: 82 }, from: 'device' },
  { name: '🥶 Cold room (11 °C, 35 %)', topic: TOPICS.ENV, payload: { temperature: 11, humidity: 35 }, from: 'device' },
  { name: '🌡 Chilly room (16 °C) → radiators', topic: TOPICS.ENV, payload: { temperature: 16, humidity: 45 }, from: 'device' },
  { name: '🌡 Warm room (29 °C) → AC', topic: TOPICS.ENV, payload: { temperature: 29, humidity: 60 }, from: 'device' },
  { name: '👁 Motion in the living room', topic: TOPICS.ROOM_MOTION, payload: { motion: true }, from: 'device' },
  { name: '👁 Motion at the garage (raises the blinds only if Face access is off)', topic: TOPICS.GARAGE_MOTION, payload: { motion: true }, from: 'device' },
  { name: '🙂 Allowed face at the garage (opens it)', topic: TOPICS.FACE, payload: { name: 'Redouane', known: true, allowed: true, similarity: 0.72 }, from: 'device' },
  { name: '⛔ Unknown face at the garage (denied)', topic: TOPICS.FACE, payload: { name: 'Unknown', known: false, allowed: false, similarity: 0.12 }, from: 'device' },
  { name: '☀ LDR reading (500 lx)', topic: TOPICS.LUX, payload: { lux: 500, raw: 3150 }, from: 'device' },
  { name: '🚰 Command: open valve', topic: TOPICS.VALVE_CMD, payload: { valve: 'open' }, from: 'cloud' },
];

function render() {
  if (!open) return;
  $('dbgState').textContent = JSON.stringify(state, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v), 2);
  $('dbgLambdas').textContent = lambdas.map(l => `${l.name}: ${JSON.stringify(l.memory)}`).join('\n');
  $('dbgStorage').textContent =
    `Timestream rows: ${JSON.stringify(timestream.measures())}\nS3: ${JSON.stringify(s3.stats())}\nBus listeners: ${JSON.stringify(bus.listenerCounts())}`;
}

function renderStatic() {
  $('dbgSubs').textContent = subscriptions().join('\n');
  $('dbgRules').textContent = RULES.map(r => `${r.name.padEnd(18)} ${r.sql}`).join('\n')
    + '\n\nEventBridge:\n' + SCHEDULES.map(s => `  every ${s.everyS}s  ${s.name}`).join('\n');
}

function toggle(force) {
  open = force ?? !open;
  $('debugPanel').hidden = !open;
  $('debugBtn').classList.toggle('on', open);
  if (open) { renderStatic(); render(); }
}

export function initDebugPanel() {
  $('debugBtn').addEventListener('click', () => toggle());
  $('dbgClose').addEventListener('click', () => toggle(false));
  document.addEventListener('keydown', e => {
    if (e.key === '`' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) toggle();
  });

  $('dbgStep').addEventListener('click', () => {
    if (!state.paused) { state.paused = true; bus.emit('state:changed'); }
    step();
  });

  const preset = $('dbgPreset');
  PRESETS.forEach((p, i) => preset.add(new Option(p.name, String(i))));
  preset.addEventListener('change', () => {
    const p = PRESETS[+preset.value];
    if (!p) return;
    $('dbgTopic').value = p.topic;
    $('dbgPayload').value = JSON.stringify(p.payload);
    $('dbgFrom').value = p.from;
  });

  $('dbgPublish').addEventListener('click', () => {
    try {
      const payload = JSON.parse($('dbgPayload').value || '{}');
      publish($('dbgTopic').value.trim(), payload, { from: $('dbgFrom').value });
      $('dbgPubErr').textContent = '';
    } catch (err) {
      $('dbgPubErr').textContent = 'Invalid JSON: ' + err.message;
    }
  });

  $('dbgNs').value = getDebug();
  $('dbgNs').addEventListener('change', e => setDebug(e.target.value));

  bus.on('tick', render);
  bus.on('state:changed', render);
}
