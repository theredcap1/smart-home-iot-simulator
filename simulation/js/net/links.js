// ============================================================================
// Runtime connection links, shared by the simulator and the dashboard.
// Defaults come from config.js; edits made in the dashboard are saved in this
// browser and can be changed again without touching the code.
// ============================================================================
import { bus } from '../core/bus.js';
import { REMOTE, AWS_API } from '../config.js';

const STORE_KEY = 'smart-home:links';
const DEFAULTS = { brokerUrl: REMOTE.url, apiUrl: AWS_API.baseUrl };
const values = { ...DEFAULTS };

try {
  const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
  for (const kind of Object.keys(DEFAULTS)) {
    if (typeof saved[kind] === 'string' && saved[kind].trim()) values[kind] = saved[kind].trim();
  }
} catch { /* ignore corrupt saved links */ }

/** Only browser-friendly URLs: MQTT.js needs ws/wss, fetch needs http/https. */
export function normalizeLink(kind, value) {
  if (!(kind in DEFAULTS)) return null;
  const url = String(value || '').trim().replace(/\/+$/, '');
  const ok = kind === 'brokerUrl' ? /^wss?:\/\/[^\s/]+/i : /^https?:\/\/[^\s/]+/i;
  return ok.test(url) ? url : null;
}

export const links = {
  get brokerUrl() { return values.brokerUrl; },
  get apiUrl() { return values.apiUrl; },
};

/** Short name shown in the UI (host of the configured link). */
export function linkLabel(url) {
  try { return new URL(url).hostname; } catch { return url || '—'; }
}

export function setLink(kind, value) {
  const url = normalizeLink(kind, value);
  if (!url || values[kind] === url) return url;
  values[kind] = url;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(values)); } catch { /* private mode */ }
  bus.emit('links:changed', { kind, url });
  return url;
}

export function resetLinks() {
  for (const [kind, url] of Object.entries(DEFAULTS)) setLink(kind, url);
}

// Another tab (dashboard ↔ simulator) changed a link: adopt it here too.
window.addEventListener('storage', e => {
  if (e.key !== STORE_KEY || !e.newValue) return;
  try {
    const saved = JSON.parse(e.newValue);
    for (const kind of Object.keys(DEFAULTS)) {
      if (typeof saved[kind] === 'string') setLink(kind, saved[kind]);
    }
  } catch { /* ignore */ }
});
