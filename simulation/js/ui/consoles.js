// ============================================================================
// Log consoles with tabs:
//   MQTT        every message through IoT Core (↑ uplink / ↓ downlink command)
//   CloudWatch  Lambda logs (decisions, errors)
// The filter box matches topic, function name or payload text.
// ============================================================================
import { bus } from '../core/bus.js';
import { fmtTime, escapeHtml } from '../core/format.js';
import { $ } from './dom.js';

const MAX_LINES = 200;
const logs = { mqtt: [], cloudwatch: [] };
let active = 'mqtt';
let filter = '';

function add(kind, text, html) {
  const list = logs[kind];
  list.push({ text, html });
  if (list.length > MAX_LINES) list.shift();
  if (kind === active && matches(text)) {
    const box = $('logBox');
    const div = document.createElement('div');
    div.innerHTML = html;
    box.appendChild(div);
    while (box.children.length > MAX_LINES) box.firstChild.remove();
    if (!$('logPause').classList.contains('on')) box.scrollTop = box.scrollHeight;
  }
  if (kind !== active) $(`tab-${kind}`).classList.add('unread');
}

const matches = text => !filter || text.toLowerCase().includes(filter);

function rerender() {
  const box = $('logBox');
  box.innerHTML = logs[active].filter(l => matches(l.text)).map(l => `<div>${l.html}</div>`).join('');
  box.scrollTop = box.scrollHeight;
}

export function initConsoles() {
  bus.on('mqtt:message', ({ t, dir, topic, payload }) => {
    const json = JSON.stringify(payload);
    const cls = payload.intrusion || payload.alert ? 'alert' : dir === 'in' || dir === 'out' ? 'remote' : dir;
    const tag = { up: '↑ PUB', down: '↓ CMD', in: 'LINK IN', out: 'LINK SET' }[dir] || dir;
    const body = dir === 'in' || dir === 'out' ? String(payload.value) : json;   // real-house link payloads are plain strings
    add('mqtt', `${topic} ${body}`,
      `<span class="t">${fmtTime(t)}</span> <span class="${cls}">${tag} ${escapeHtml(topic)}</span> ${escapeHtml(body)}`);
  });

  bus.on('cloudwatch', ({ t, fn, msg }) => {
    const cls = msg.startsWith('ERROR') ? 'alert' : msg.startsWith('START') ? 't' : 'down';
    add('cloudwatch', `${fn} ${msg}`,
      `<span class="t">${fmtTime(t)}</span> <span class="fn">${escapeHtml(fn)}</span> <span class="${cls}">${escapeHtml(msg)}</span>`);
  });

  $('logTabs').addEventListener('click', e => {
    const b = e.target.closest('button[data-log]');
    if (!b) return;
    active = b.dataset.log;
    document.querySelectorAll('#logTabs button[data-log]').forEach(x => x.classList.toggle('on', x === b));
    b.classList.remove('unread');
    rerender();
  });
  $('logFilter').addEventListener('input', e => { filter = e.target.value.trim().toLowerCase(); rerender(); });
  $('logClear').addEventListener('click', () => { logs[active].length = 0; rerender(); });
  $('logPause').addEventListener('click', e => e.currentTarget.classList.toggle('on'));
}

/** Empty both consoles (used after the start-up warm-up). */
export function clearConsoles() {
  logs.mqtt.length = 0;
  logs.cloudwatch.length = 0;
  rerender();
  document.querySelectorAll('#logTabs .unread').forEach(b => b.classList.remove('unread'));
}
