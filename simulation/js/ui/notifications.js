// Toasts (SNS notifications + info messages), the security event log
// (DynamoDB "SecurityEvents" table) and the data-path diagram flashes.
import { bus } from '../core/bus.js';
import { fmtTime } from '../core/format.js';
import { $ } from './dom.js';

function toast(title, sub, kind = '') {
  const d = document.createElement('div');
  d.className = 'toast ' + kind;
  d.innerHTML = '<b></b><small></small>';
  d.querySelector('b').textContent = title;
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

export function initNotifications() {
  bus.on('sns', ({ subject, message, t }) => toast(`SNS: ${subject}`, `${message} · ${fmtTime(t)}`));
  bus.on('toast', ({ title, sub, kind }) => toast(title, sub, kind));

  bus.on('dynamodb:put', ({ table, item }) => {
    const box = document.getElementById('secLog');     // event log: dashboard only
    if (!box || (table !== 'SecurityEvents' && table !== 'ComfortRequests')) return;
    if (box.dataset.empty !== 'no') { box.innerHTML = ''; box.dataset.empty = 'no'; }
    const d = document.createElement('div');
    d.textContent = `[${fmtTime(item.t)}] ${item.type}: ${item.detail}`;
    if (item.type === 'INTRUSION') d.className = 'bad';
    if (table === 'ComfortRequests') d.textContent = `[${fmtTime(item.t)}] COMFORT ${item.type}: ${item.detail}`;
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
  box.innerHTML = '<div>— no events —</div>';
  box.dataset.empty = 'yes';
}
