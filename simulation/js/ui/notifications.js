// Toasts (SNS notifications + info messages), the "Recent events" list on the
// dashboard (DynamoDB SecurityEvents / ComfortRequests, as plain sentences) and
// the data-path diagram flashes.
import { bus } from '../core/bus.js';
import { fmtTime } from '../core/format.js';
import { $ } from './dom.js';
import { iconNode } from './icons.js';

function toast(title, sub, kind = '', icon = '') {
  const d = document.createElement('div');
  d.className = 'toast ' + kind;
  d.innerHTML = '<b></b><small></small>';
  const b = d.querySelector('b');
  if (icon) b.append(iconNode(icon), ' ');
  b.append(title);
  d.querySelector('small').textContent = sub;
  $('toasts').appendChild(d);
  setTimeout(() => d.remove(), 5000);
}

function flashNode(id, alert) {
  const n = document.getElementById('n-' + id);
  if (!n) return;
  n.classList.add('flash');
  if (alert) n.classList.add('a');
  setTimeout(() => n.classList.remove('flash', 'a'), 450);
}

/** A DynamoDB event as a sentence: [kind, text, isAlarm]. */
function describeEvent(table, item) {
  let detail = {};
  try { detail = JSON.parse(item.detail); } catch { /* plain text */ }
  if (table === 'ComfortRequests') {
    const what = { TOO_HOT: 'Someone was too hot', TOO_COLD: 'Someone was too cold', MODE: 'Heating / cooling set by hand' }[item.type] || item.type;
    return ['request', `${what} ${item.detail}`, false];
  }
  if (table === 'AccessEvents') {
    return item.type === 'GRANTED' ? ['access', `${item.detail} recognised · garage opened, light on`, false]
      : ['denied', `${item.detail} at the garage · access denied`, true];
  }
  switch (item.type) {
    case 'INTRUSION': return ['intrusion', `Intrusion: ${item.detail}`, true];
    case 'DOOR': return ['door', `Front door ${detail.door === 'open' ? 'opened' : 'closed'}`, false];
    case 'WINDOW': return ['window', `Window ${detail.window === 'open' ? 'opened' : 'closed'}`, false];
    case 'MODE': return ['alarm', detail.armed ? 'Alarm turned on' : 'Alarm turned off', false];
    default: return ['other', `${item.type}: ${item.detail}`, false];
  }
}

export function initNotifications() {
  bus.on('sns', ({ subject, message, t, icon }) => toast(subject, `${message} · ${fmtTime(t)}`, '', icon));
  bus.on('toast', ({ title, sub, kind, icon }) => toast(title, sub, kind, icon));

  bus.on('dynamodb:put', ({ table, item }) => {
    const box = document.getElementById('secLog');     // event log: dashboard only
    if (!box || !['SecurityEvents', 'ComfortRequests', 'AccessEvents'].includes(table)) return;
    if (box.dataset.empty !== 'no') { box.innerHTML = ''; box.dataset.empty = 'no'; }
    const [kind, text, alarm] = describeEvent(table, item);
    const d = document.createElement('div');
    if (alarm) d.className = 'bad';
    const dot = document.createElement('span');
    dot.className = `ev-dot ev-${kind}`;
    dot.setAttribute('aria-hidden', 'true');
    d.append(dot, document.createTextNode(`${fmtTime(item.t)}  ${text}`));
    box.prepend(d);
    while (box.children.length > 60) box.lastChild.remove();
  });

  bus.on('flow', ({ nodes, alert = false, delay = 0 }) => {
    nodes.forEach((id, i) => setTimeout(() => flashNode(id, alert), delay + i * 160));
  });
}

export function clearSecurityLog() {
  const box = document.getElementById('secLog');
  if (!box) return;
  box.innerHTML = '<div>— nothing yet —</div>';
  box.dataset.empty = 'yes';
}
