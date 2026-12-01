// ============================================================================
// Grafana-like charts. They read ONLY from Timestream (like Amazon Managed
// Grafana does), so an empty chart means no telemetry was received/stored.
// Telemetry is event-driven (it arrives when a sensor publishes), so the
// x-axis is TIME: the chosen window (last N seconds), each reading drawn at
// the moment it arrived. On/off measures (heating, cooling, valve) are drawn
// as shaded bands behind the line.
// Used by the dashboard page, which mirrors the simulator's Timestream.
// ============================================================================
import { state } from '../core/state.js';
import { timestream } from '../cloud/storage.js';
import { TOPICS } from '../config.js';

const PAD_L = 38, PAD_T = 8, PAD_B = 16;

function setup(canvas, windowS) {
  const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return null;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const t1 = Math.max(state.t, 1), t0 = t1 - windowS;
  return {
    ctx, w, h, t0, t1, windowS,
    x: t => PAD_L + (w - PAD_L - 4) * (t - t0) / (t1 - t0),
    y: (v, min, max) => PAD_T + (h - PAD_T - PAD_B - 6) * (1 - (v - min) / (max - min)),
    visible: rows => rows.filter(r => r.t >= t0 - 1),
  };
}

const span = s => (s >= 120 ? `${Math.round(s / 60)} min` : `${s} s`);

function grid(c, min, max, unit, decimals = 0) {
  const { ctx, w } = c;
  ctx.strokeStyle = '#e7ddcf'; ctx.fillStyle = '#9a8f82'; ctx.font = '10px system-ui'; ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = max - (max - min) * i / 4, y = c.y(v, min, max);
    ctx.beginPath(); ctx.moveTo(PAD_L, y); ctx.lineTo(w, y); ctx.stroke();
    ctx.fillText(v.toFixed(decimals) + unit, 0, y + 3);
  }
  ctx.fillText(`−${span(c.windowS)}`, PAD_L, c.h - 3);
  ctx.textAlign = 'right'; ctx.fillText('now', w - 2, c.h - 3); ctx.textAlign = 'left';
}

function noData(c, text, sub) {
  const { ctx, w, h } = c;
  ctx.fillStyle = '#8f8476'; ctx.font = '12px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(text, (w + PAD_L) / 2, h / 2 - 6);
  ctx.font = '10px ui-monospace, Consolas, monospace';
  ctx.fillText(sub, (w + PAD_L) / 2, h / 2 + 10);
  ctx.textAlign = 'left';
}

/** Readings as a line with dots; the last value is held (dashed) until "now". */
function series(c, rows, min, max, color, fill) {
  const { ctx } = c;
  if (!rows.length) return;
  const pts = rows.map(r => [Math.max(PAD_L, c.x(r.t)), c.y(r.v, min, max)]);
  ctx.strokeStyle = color; ctx.lineWidth = 2;
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.stroke();
  if (fill && pts.length > 1) {
    const baseY = c.y(min, min, max);
    ctx.lineTo(pts[pts.length - 1][0], baseY); ctx.lineTo(pts[0][0], baseY); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
  }
  const [lx, ly] = pts[pts.length - 1];
  ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(c.x(c.t1), ly); ctx.stroke(); ctx.setLineDash([]);
  if (pts.length <= 240) {
    ctx.fillStyle = color;
    for (const [px, py] of pts) { ctx.beginPath(); ctx.arc(px, py, 2.2, 0, Math.PI * 2); ctx.fill(); }
  }
}

function threshold(c, v, min, max, color) {
  if (v < min || v > max) return;
  const { ctx, w } = c, y = c.y(v, min, max);
  ctx.setLineDash([4, 4]); ctx.strokeStyle = color; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(PAD_L, y); ctx.lineTo(w, y); ctx.stroke();
  ctx.setLineDash([]);
}

/** Shaded bands where an on/off measure (step function) is on, held until "now". */
function bands(c, measure, color) {
  const rows = timestream.series(measure);
  c.ctx.fillStyle = color;
  rows.forEach((r, i) => {
    if (!r.v) return;
    const end = i + 1 < rows.length ? rows[i + 1].t : c.t1;
    const x0 = Math.max(PAD_L, c.x(r.t)), x1 = Math.min(c.w, c.x(end));
    if (x1 > x0) c.ctx.fillRect(x0, PAD_T, Math.max(2, x1 - x0), c.h - PAD_T - PAD_B - 6);
  });
}

function drawTemperature(canvas, windowS) {
  const c = setup(canvas, windowS);
  if (!c) return;
  const s = state.settings;
  bands(c, 'heating', '#ff8a3d26');
  bands(c, 'cooling', '#4fc3f726');
  const rows = c.visible(timestream.series('temperature'));
  const vals = rows.map(r => r.v);
  const min = Math.min(0, ...vals.map(v => Math.floor(v / 5) * 5 - 5));
  const max = Math.max(45, ...vals.map(v => Math.ceil(v / 5) * 5 + 5));
  grid(c, min, max, '°');
  threshold(c, s.tempHighC, min, max, '#f8514999');
  threshold(c, s.tempLowC, min, max, '#4fc3f799');
  threshold(c, s.heatOnBelowC, min, max, '#ff8a3d88');
  threshold(c, s.acOnAboveC, min, max, '#79c0ff88');
  if (rows.length) series(c, rows, min, max, '#ff8a65', '#ff8a6514');
  else noData(c, 'No data yet', `waiting for ${TOPICS.ENV}`);
}

function drawHumidity(canvas, windowS) {
  const c = setup(canvas, windowS);
  if (!c) return;
  const rows = c.visible(timestream.series('humidity'));
  grid(c, 0, 100, '%');
  threshold(c, state.settings.humidityHighPct, 0, 100, '#e3b34199');
  if (rows.length) series(c, rows, 0, 100, '#c792ea', '#c792ea18');
  else noData(c, 'No data yet', `waiting for ${TOPICS.ENV}`);
}

function drawSoil(canvas, windowS) {
  const c = setup(canvas, windowS);
  if (!c) return;
  const s = state.settings;
  bands(c, 'valve', '#4fc3f733');
  const rows = c.visible(timestream.series('moisture'));
  grid(c, 0, 100, '%');
  threshold(c, s.moistureThreshold, 0, 100, '#e3b34199');
  threshold(c, s.moistureThreshold + s.moistureHysteresis, 0, 100, '#3fb95099');
  if (rows.length) series(c, rows, 0, 100, '#4fc3f7', '#4fc3f722');
  else noData(c, 'No data yet', `waiting for ${TOPICS.SOIL}`);
}

function drawLux(canvas, windowS) {
  const c = setup(canvas, windowS);
  if (!c) return;
  bands(c, 'light_on', '#ffd54f33');   // shaded while the lamp is on
  const rows = c.visible(timestream.series('lux'));
  const max = Math.max(100, ...rows.map(r => Math.ceil(r.v / 100) * 100));
  grid(c, 0, max, '');
  if (rows.length) series(c, rows, 0, max, '#ffd54f', '#ffd54f18');
  else noData(c, 'No data yet', `waiting for ${TOPICS.LUX}`);
}

const CHARTS = { cTemp: drawTemperature, cHum: drawHumidity, cSoil: drawSoil, cLux: drawLux };

/** Draw every chart canvas present on the page over the last `windowS` seconds. */
export function drawCharts(windowS) {
  for (const [id, draw] of Object.entries(CHARTS)) {
    const canvas = document.getElementById(id);
    if (canvas) draw(canvas, windowS);
  }
}
