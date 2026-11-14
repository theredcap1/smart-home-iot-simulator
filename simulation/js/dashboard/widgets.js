// ============================================================================
// Small SVG widgets for the dashboard:
//   createGauge  half-circle dial with coloured zones and a needle
//   createRing   circular percentage
// Each is built once into its container and returns update(value, …) so the
// needle / arc animate smoothly (CSS transitions) instead of being redrawn.
// ============================================================================
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const clamp01 = v => Math.max(0, Math.min(1, v));

// half circle centred at (100, 100), radius R, from the left (180°) to the right (0°)
const CX = 100, CY = 100, R = 78;
const point = (frac, r = R) => {
  const a = Math.PI * (1 - frac);
  return [CX + r * Math.cos(a), CY - r * Math.sin(a)];
};
function arc(f0, f1, r = R) {
  const [x0, y0] = point(f0, r), [x1, y1] = point(f1, r);
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/**
 * Needle gauge.
 * @param {HTMLElement} host
 * @param {{min:number, max:number, unit:string, decimals?:number}} opts
 * @returns {(value:number|null, zones?:{to:number,color:string}[], caption?:string) => void}
 */
export function createGauge(host, { min, max, unit, decimals = 0 }) {
  const svg = el('svg', { viewBox: '0 0 200 128', class: 'gauge', role: 'img' });
  const track = el('path', { d: arc(0, 1), class: 'g-track' });
  const zones = el('g');
  const ticks = el('g', { class: 'g-ticks' });
  for (let i = 0; i <= 10; i++) {
    const [x0, y0] = point(i / 10, R - 15), [x1, y1] = point(i / 10, R - (i % 5 ? 20 : 24));
    ticks.append(el('line', { x1: x0, y1: y0, x2: x1, y2: y1 }));
  }
  const lo = el('text', { x: 18, y: 122, class: 'g-end' }); lo.textContent = min;
  const hi = el('text', { x: 182, y: 122, class: 'g-end', 'text-anchor': 'end' }); hi.textContent = max;
  const needle = el('g', { class: 'g-needle' });
  needle.append(el('path', { d: `M ${CX - 4} ${CY} L ${CX} ${CY - R + 12} L ${CX + 4} ${CY} Z` }), el('circle', { cx: CX, cy: CY, r: 8 }));
  const value = el('text', { x: CX, y: CY + 24, class: 'g-value', 'text-anchor': 'middle' });
  svg.append(track, zones, ticks, lo, hi, needle, value);
  host.prepend(svg);
  const caption = host.querySelector('.g-caption');
  let lastZones = '';

  return (v, zoneList = [], text = '') => {
    const known = typeof v === 'number' && Number.isFinite(v);
    const frac = known ? clamp01((v - min) / (max - min)) : 0;
    needle.style.transform = `rotate(${(frac - 0.5) * 180}deg)`;
    needle.classList.toggle('unknown', !known);
    value.textContent = known ? `${v.toFixed(decimals)}${unit}` : '—';
    const key = JSON.stringify(zoneList);
    if (key !== lastZones) {                              // zones follow the user's thresholds
      lastZones = key;
      zones.replaceChildren();
      let from = min;
      for (const z of zoneList) {
        const to = Math.min(max, z.to);
        if (to > from) zones.append(el('path', { d: arc(clamp01((from - min) / (max - min)), clamp01((to - min) / (max - min))), class: 'g-zone', stroke: z.color }));
        from = Math.max(from, to);
      }
    }
    if (caption && caption.textContent !== text) caption.textContent = text;
  };
}

/**
 * Circular percentage.
 * @returns {(pct:number|null, text?:string, color?:string) => void}
 */
export function createRing(host) {
  const C = 2 * Math.PI * 42;
  const svg = el('svg', { viewBox: '0 0 100 100', class: 'ring', role: 'img' });
  const track = el('circle', { cx: 50, cy: 50, r: 42, class: 'r-track' });
  const bar = el('circle', { cx: 50, cy: 50, r: 42, class: 'r-bar', 'stroke-dasharray': C.toFixed(1), 'stroke-dashoffset': C.toFixed(1), transform: 'rotate(-90 50 50)' });
  const value = el('text', { x: 50, y: 50, class: 'r-value', 'text-anchor': 'middle', 'dominant-baseline': 'central' });
  svg.append(track, bar, value);
  host.prepend(svg);
  const caption = host.querySelector('.r-caption');

  return (pct, text = '', color) => {
    const known = typeof pct === 'number' && Number.isFinite(pct);
    bar.style.strokeDashoffset = (C * (1 - (known ? clamp01(pct / 100) : 0))).toFixed(1);
    if (color) bar.style.stroke = color;
    value.textContent = known ? `${Math.round(pct)}%` : '—';
    if (caption && caption.textContent !== text) caption.textContent = text;
  };
}
