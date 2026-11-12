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

// Sample messages for the "Publish" form. Climate values only change through
// messages like these (or a real sensor publishing the same topics).
const PRESETS = [
  { name: '🌡 Comfortable room (23 °C, 50 %)', topic: TOPICS.ENV, payload: { temperature: 23, humidity: 50 }, from: 'device' },
  { name: '🥵 Hot & humid (33 °C, 82 %)', topic: TOPICS.ENV, payload: { temperature: 33, humidity: 82 }, from: 'device' },
  { name: '🥶 Cold room (11 °C, 35 %)', topic: TOPICS.ENV, payload: { temperature: 11, humidity: 35 }, from: 'device' },
  { name: '🌱 Dry soil (18 %)', topic: TOPICS.SOIL, payload: { moisture: 18 }, from: 'device' },
  { name: '🌱 Wet soil (72 %)', topic: TOPICS.SOIL, payload: { moisture: 72 }, from: 'device' },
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
