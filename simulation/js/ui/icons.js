// ============================================================================
// Line icons used instead of emojis. One SVG sprite is injected into the page
// the first time this module loads, so every page (simulator, dashboard) and
// every piece of JS-built text can use the same icons:
//   static HTML:  <svg class="ico"><use href="#ico-sun"/></svg>
//   JS:           setIconText(el, 'sun', 'Day')     (icon + text, text never parsed as HTML)
// Add a new icon by adding its paths to ICONS (24 x 24 grid, stroke style).
// ============================================================================
const NS = 'http://www.w3.org/2000/svg';

export const ICONS = {
  home: '<path d="M4 10.6 12 4l8 6.6"/><path d="M6.5 9.5V20h11V9.5"/><path d="M10 20v-5.2h4V20"/>',
  leaf: '<path d="M5 20c0-7.2 4.2-12.8 14-14 0 9-5 14.2-11 14.2-1 0-2-.1-3-.2Z"/><path d="M5 20c2.2-4.1 5.3-7.1 9.2-9.2"/>',
  sofa: '<path d="M5 11V8.5A2.5 2.5 0 0 1 7.5 6h9A2.5 2.5 0 0 1 19 8.5V11"/><path d="M3.5 13a2 2 0 0 1 4 0v1.5h9V13a2 2 0 0 1 4 0v4.5h-17V13Z"/><path d="M6 17.5V19M18 17.5V19"/>',
  car: '<path d="M5 16.5h14v-3.2l-1.6-4.1A2 2 0 0 0 15.5 8h-7a2 2 0 0 0-1.9 1.2L5 13.3v3.2Z"/><path d="M5 12.5h14"/><path d="M7 16.5v1.8M17 16.5v1.8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4"/>',
  moon: '<path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.2 8.2 0 1 0 10.2 10.2Z"/>',
  pause: '<path d="M9.2 5.2v13.6M14.8 5.2v13.6"/>',
  play: '<path d="M8 5.5v13l10-6.5-10-6.5Z"/>',
  step: '<path d="M6 5.5v13l8-6.5-8-6.5Z"/><path d="M18 5.5v13"/>',
  close: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
  globe: '<circle cx="12" cy="12" r="8.6"/><path d="M3.4 12h17.2"/><path d="M12 3.4c2.6 2.4 3.8 5.3 3.8 8.6s-1.2 6.2-3.8 8.6c-2.6-2.4-3.8-5.3-3.8-8.6S9.4 5.8 12 3.4Z"/>',
  bug: '<rect x="8" y="8" width="8" height="11" rx="4"/><path d="M9.6 8a2.4 2.4 0 0 1 4.8 0M4 12h4M16 12h4M5 7l3 2.4M19 7l-3 2.4M5 19l3-2.6M19 19l-3-2.6"/>',
  chart: '<path d="M4 4v16h16"/><path d="m7 15 3.2-4.2 3 2.2 4.8-6"/>',
  siren: '<path d="M7 18v-5a5 5 0 0 1 10 0v5"/><path d="M5 18h14v2.4H5z"/><path d="M12 3v2M4.6 6l1.4 1.4M19.4 6 18 7.4"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2.4"/><path d="M8.2 10V7.8a3.8 3.8 0 0 1 7.6 0V10"/><path d="M12 14v2.4"/>',
  unlock: '<rect x="5" y="10" width="14" height="10" rx="2.4"/><path d="M8.2 10V7.8a3.8 3.8 0 0 1 7.2-1.7"/><path d="M12 14v2.4"/>',
  door: '<path d="M5 21h14"/><path d="M7.2 21V4.2h9.6V21"/><path d="M13.8 12.2h.01"/>',
  window: '<rect x="4" y="4" width="16" height="16" rx="2.4"/><path d="M12 4v16M4 12h16"/>',
  bulb: '<path d="M9.2 18.2h5.6"/><path d="M10.2 21h3.6"/><path d="M8.6 14.6a6 6 0 1 1 6.8 0c-.8.6-1.4 1.5-1.4 2.4h-4c0-.9-.6-1.8-1.4-2.4Z"/>',
  curtain: '<path d="M4 4h16"/><path d="M7 4v16c2.1 0 3.2-2.2 3.2-4.4V4"/><path d="M17 4v16c-2.1 0-3.2-2.2-3.2-4.4V4"/><path d="M4 20h16"/>',
  blinds: '<rect x="4" y="4" width="16" height="16" rx="2.2"/><path d="M4 8.4h16M4 12.6h16M4 16.8h16"/>',
  flame: '<path d="M12 3.2s5 4.5 5 9a5 5 0 0 1-10 0c0-2 1-3.6 2.1-4.7 0 2 .9 3.1 2 3.1 0-3 1-5.4.9-7.4Z"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/>',
  eye: '<path d="M2.8 12S6.2 6.2 12 6.2 21.2 12 21.2 12 17.8 17.8 12 17.8 2.8 12 2.8 12Z"/><circle cx="12" cy="12" r="2.6"/>',
  smile: '<circle cx="12" cy="12" r="8.6"/><path d="M8.4 14.4a4.6 4.6 0 0 0 7.2 0"/><path d="M9.2 9.6h.01M14.8 9.6h.01"/>',
  block: '<circle cx="12" cy="12" r="8.6"/><path d="m6.2 6.2 11.6 11.6"/>',
  droplet: '<path d="M12 3.2s6 6.1 6 10.4a6 6 0 0 1-12 0C6 9.3 12 3.2 12 3.2Z"/>',
  thermometer: '<path d="M14 14.6V6.1a2 2 0 1 0-4 0v8.5a4 4 0 1 0 4 0Z"/><path d="M12 9.2v5.6"/>',
  'temp-up': '<path d="M11 14.6V6.1a2 2 0 1 0-4 0v8.5a4 4 0 1 0 4 0Z"/><path d="M9 9.2v5.6"/><path d="M18 8.5V3m0 0-2 2m2-2 2 2"/>',
  'temp-down': '<path d="M11 14.6V6.1a2 2 0 1 0-4 0v8.5a4 4 0 1 0 4 0Z"/><path d="M9 9.2v5.6"/><path d="M18 3.5V9m0 0-2-2m2 2 2-2"/>',
  rain: '<path d="M7.2 15.2a4.1 4.1 0 0 1-.5-8.2A5.6 5.6 0 0 1 17.2 8a3.6 3.6 0 0 1 .4 7.2H7.2Z"/><path d="M8.4 18.2l-1 3M12.2 18.2l-1 3M16 18.2l-1 3"/>',
  wifi: '<path d="M2.5 8.6a15 15 0 0 1 19 0M5.4 12a10.6 10.6 0 0 1 13.2 0M8.6 15.4a5.8 5.8 0 0 1 6.8 0"/><circle cx="12" cy="19" r="1"/>',
  camera: '<rect x="3" y="6.2" width="12" height="11.6" rx="3"/><path d="m15 10.4 5.2-3v9.2L15 13.6"/>',
  up: '<path d="M12 19V5"/><path d="m6.2 10.8 5.8-5.8 5.8 5.8"/>',
  down: '<path d="M12 5v14"/><path d="m6.2 13.2 5.8 5.8 5.8-5.8"/>',
  mouse: '<rect x="7" y="3.5" width="10" height="17" rx="5"/><path d="M12 3.5v6"/>',
  keyboard: '<rect x="3" y="6.5" width="18" height="11" rx="2.4"/><path d="M7 10.5h.01M10 10.5h.01M13 10.5h.01M16 10.5h.01M8 14.5h8"/>',
};

const STROKE = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';

/** Inject the sprite once (safe to call again). */
export function installIcons() {
  if (document.getElementById('ico-sprite')) return;
  const svg = document.createElementNS(NS, 'svg');
  svg.id = 'ico-sprite';
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  svg.innerHTML = Object.entries(ICONS)
    .map(([name, body]) => `<symbol id="ico-${name}" viewBox="0 0 24 24" ${STROKE}>${body}</symbol>`)
    .join('');
  document.body.prepend(svg);
}

if (document.body) installIcons();
else document.addEventListener('DOMContentLoaded', installIcons);

/** A detached <svg class="ico"> showing the named icon. */
export function iconNode(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'ico');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', `#ico-${name}`);
  svg.appendChild(use);
  return svg;
}

/** Replace an element's content with [icon] + text. `name` may be empty for text only. */
export function setIconText(el, name, text) {
  const key = `${name || ''}|${text}`;
  if (el._iconKey === key) return;
  el._iconKey = key;
  el.replaceChildren();
  if (name) el.append(iconNode(name), ' ');
  el.append(text);
}
