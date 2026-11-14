// ============================================================================
// Simulator side of the dashboard link (see protocol.js). Forwards the bus
// events a dashboard needs, answers "hello" with the full history, runs the
// actions it asks for and streams the simulated CCTV camera on request.
// ============================================================================
import { bus } from '../core/bus.js';
import { state } from '../core/state.js';
import { every } from '../core/timers.js';
import { createLogger } from '../core/logger.js';
import { timestream, s3, dynamodb } from '../cloud/storage.js';
import { topicCounts } from '../cloud/iotCore.js';
import { registry as lambdas } from '../cloud/lambdas/runtime.js';
import { CCTV } from '../config.js';
import { CHANNEL, SNAPSHOT_MS, CCTV_LEASE_MS, HISTORY_LINES } from './protocol.js';

const log = createLogger('net:host');

function ring(max) {
  const items = [];
  return { push(x) { items.push(x); if (items.length > max) items.shift(); }, all: () => items.slice() };
}

export function startHost({ actions, scene }) {
  if (typeof BroadcastChannel === 'undefined') { log.warn('BroadcastChannel unsupported: no dashboard link'); return null; }
  const ch = new BroadcastChannel(CHANNEL);
  const host = Math.random().toString(36).slice(2, 10);
  const post = msg => {
    try { ch.postMessage({ ...msg, host }); } catch (err) { log.error('post failed', msg.type, err); }
  };
  const history = { mqtt: ring(HISTORY_LINES), cloudwatch: ring(HISTORY_LINES), sns: ring(50) };
  let cctvUntil = 0;                         // a dashboard is watching the CCTV until then

  const snapshot = () => ({
    state: JSON.parse(JSON.stringify(state)),
    counts: topicCounts(),
    s3: s3.stats(),
    lambdas: Object.fromEntries(lambdas.map(l => [l.name, l.memory])),
    cctv: { ip: CCTV.simulatedIp, streaming: cctvUntil > performance.now() },
  });

  // ---- forward live events ----
  bus.on('mqtt:message', msg => { history.mqtt.push(msg); post({ type: 'mqtt', msg }); });
  bus.on('cloudwatch', entry => { history.cloudwatch.push(entry); post({ type: 'cloudwatch', entry }); });
  bus.on('sns', entry => { history.sns.push(entry); post({ type: 'sns', entry }); });
  bus.on('dynamodb:put', ({ table, item }) => post({ type: 'dynamodb', table, item }));
  bus.on('timestream:write', row => post({ type: 'ts', ...row }));
  bus.on('flow', f => post({ type: 'flow', ...f }));
  bus.on('toast', t => post({ type: 'toast', ...t }));

  // snapshots: regularly, plus right after a change (at most once per frame-ish)
  let pending = false;
  bus.on('state:changed', () => {
    if (pending) return;
    pending = true;
    // a microtask, not a timer: timers are slowed down while the simulator tab is in the background
    queueMicrotask(() => { pending = false; post({ type: 'snapshot', ...snapshot() }); });
  });
  every(SNAPSHOT_MS, () => post({ type: 'snapshot', ...snapshot() }));

  // ---- requests from dashboards ----
  ch.onmessage = e => {
    const m = e.data || {};
    if (m.type === 'hello') {
      post({
        type: 'history',
        timestream: timestream.dump(),
        mqtt: history.mqtt.all(), cloudwatch: history.cloudwatch.all(), sns: history.sns.all(),
        dynamodb: dynamodb.all(),
        snapshot: snapshot(),
      });
    } else if (m.type === 'action') {
      const fn = actions[m.name];
      if (typeof fn !== 'function') { log.warn(`dashboard asked for unknown action "${m.name}"`); return; }
      log(`dashboard → actions.${m.name}`, m.args);
      fn(...(Array.isArray(m.args) ? m.args : []));
    } else if (m.type === 'cctv') {
      cctvUntil = performance.now() + CCTV_LEASE_MS;
    }
  };

  // ---- simulated CCTV stream (only while a dashboard is watching) ----
  every(1000 / CCTV.fps, () => {
    if (cctvUntil < performance.now() || !scene?.captureCctv) return;
    const url = scene.captureCctv();
    if (url) post({ type: 'frame', url, t: state.t });
  });

  window.addEventListener('pagehide', () => post({ type: 'bye' }));
  log(`dashboard link open on "${CHANNEL}" as host ${host}`);
  return { host };
}
