// ============================================================================
// Grafana-like charts. They read ONLY from Timestream (like Amazon Managed
// Grafana does), so an empty chart means no telemetry was received/stored.
// Telemetry is event-driven (it arrives when a sensor publishes), so the
// x-axis is TIME: the last SIM.CHART_WINDOW_S seconds, each reading drawn at
// the moment it arrived.
// ============================================================================
import { state } from '../core/state.js';
import { timestream } from '../cloud/storage.js';
import { SIM, TOPICS } from '../config.js';
import { $ } from './dom.js';

const PAD_L = 34, PAD_T = 8, PAD_B = 14;

function setup(canvas) {
  const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = w * dpr; canvas.height = h * dpr; }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const t1 = state.t, t0 = t1 - SIM.CHART_WINDOW_S;
  return {
    ctx, w, h,
    x: t => PAD_L + (w - PAD_L - 2) * (t - t0) / (t1 - t0),
    y: (v, min, max) => PAD_T + (h - PAD_T - PAD_B - 8) * (1 - (v - min) / (max - min)),
    visible: rows => rows.filter(r => r.t >= t0 - 1),
  };
}

function grid(c, min, max, unit) {
  const { ctx, w } = c;
  ctx.strokeStyle = '#2a3340'; ctx.fillStyle = '#6e7681'; ctx.font = '10px system-ui'; ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = max - (max - min) * i / 4, y = c.y(v, min, max);
    ctx.beginPath(); ctx.moveTo(PAD_L, y); ctx.lineTo(w, y); ctx.stroke();
    ctx.fillText(Math.round(v) + unit, 0, y + 3);
  }
  ctx.fillText(`−${SIM.CHART_WINDOW_S}s`, PAD_L, c.h - 2);
  ctx.fillText('now', w - 22, c.h - 2);
}

function noData(c, topic) {
  const { ctx, w, h } = c;
  ctx.fillStyle = '#8b98a8'; ctx.font = '12px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('No data yet', (w + PAD_L) / 2, h / 2 - 6);
  ctx.font = '10px ui-monospace, Consolas, monospace';
  ctx.fillText(`waiting for ${topic}`, (w + PAD_L) / 2, h / 2 + 10);
  ctx.textAlign = 'left';
}

/** Readings as a line with dots; the last value is held (dashed) until "now". */
function series(c, rows, min, max, color, fill) {
  const { ctx } = c;
  if (!rows.length) return;
  const pts = rows.map(r => [c.x(r.t), c.y(r.v, min, max)]);
  const nowX = c.x(state.t);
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
  ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(nowX, ly); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = color;
  for (const [px, py] of pts) { ctx.beginPath(); ctx.arc(px, py, 2.5, 0, Math.PI * 2); ctx.fill(); }
}

function threshold(c, v, min, max, color) {
  const { ctx, w } = c, y = c.y(v, min, max);
  ctx.setLineDash([4, 4]); ctx.strokeStyle = color; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(PAD_L, y); ctx.lineTo(w, y); ctx.stroke();
  ctx.setLineDash([]);
}

function drawTemperature() {
  const c = setup($('cTemp'));
  const rows = c.visible(timestream.series('temperature'));
  const vals = rows.map(r => r.v);
  const min = Math.min(0, ...vals.map(v => Math.floor(v / 5) * 5 - 5));
  const max = Math.max(45, ...vals.map(v => Math.ceil(v / 5) * 5 + 5));
  grid(c, min, max, '°');
  threshold(c, state.settings.tempHighC, min, max, '#f8514999');
  threshold(c, state.settings.tempLowC, min, max, '#4fc3f799');
  if (rows.length) series(c, rows, min, max, '#ff8a65', '#ff8a6518'); else noData(c, TOPICS.ENV);
}

function drawHumidity() {
  const c = setup($('cHum'));
  const rows = c.visible(timestream.series('humidity'));
  grid(c, 0, 100, '%');
  threshold(c, state.settings.humidityHighPct, 0, 100, '#e3b34199');
  if (rows.length) series(c, rows, 0, 100, '#c792ea', '#c792ea18'); else noData(c, TOPICS.ENV);
}

function drawSoil() {
  const c = setup($('cSoil'));
  // valve bands: step function of the valve state changes, held until "now"
  const valve = timestream.series('valve');
  c.ctx.fillStyle = '#4fc3f733';
  valve.forEach((r, i) => {
    if (!r.v) return;
    const end = i + 1 < valve.length ? valve[i + 1].t : state.t;
    const x0 = Math.max(PAD_L, c.x(r.t)), x1 = c.x(end);
    if (x1 > x0) c.ctx.fillRect(x0, PAD_T, Math.max(2, x1 - x0), c.h - PAD_T - PAD_B - 8);
  });
  const rows = c.visible(timestream.series('moisture'));
  grid(c, 0, 100, '%');
  threshold(c, state.settings.moistureThreshold, 0, 100, '#e3b34199');
  if (rows.length) series(c, rows, 0, 100, '#4fc3f7', '#4fc3f722'); else noData(c, TOPICS.SOIL);
}

export function drawCharts() {
  drawTemperature();
  drawHumidity();
  drawSoil();
}
