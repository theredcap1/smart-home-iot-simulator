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
import { $ } from './dom.js';

let open = false;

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
