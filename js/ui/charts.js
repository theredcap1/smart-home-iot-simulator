// ============================================================================
// Grafana-like charts. They read ONLY from Timestream (like Amazon Managed
// Grafana does), so an empty chart means the IoT rule did not store the data.
// ============================================================================
import { state } from '../core/state.js';
import { timestream } from '../cloud/storage.js';
import { SIM } from '../config.js';
import { $ } from './dom.js';

const N = SIM.HISTORY_POINTS;
const values = measure => timestream.series(measure).map(r => r.v);

function setup(canvas) {
  const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = w * dpr; canvas.height = h * dpr; }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

const xAt = (w, i) => 34 + (w - 36) * i / (N - 1);
const yAt = (h, v, min, max) => 8 + (h - 22) * (1 - (v - min) / (max - min));

function grid(ctx, w, h, min, max, unit) {
  ctx.strokeStyle = '#2a3340'; ctx.fillStyle = '#6e7681'; ctx.font = '10px system-ui'; ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = 8 + (h - 22) * i / 4;
    ctx.beginPath(); ctx.moveTo(34, y); ctx.lineTo(w, y); ctx.stroke();
    ctx.fillText(Math.round(max - (max - min) * i / 4) + unit, 0, y + 3);
  }
}

function line(ctx, w, h, data, min, max, color, fill) {
  if (data.length < 2) return;
  const off = N - data.length;
  ctx.beginPath();
  data.forEach((v, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, xAt(w, i + off), yAt(h, v, min, max)));
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  if (fill) {
    ctx.lineTo(xAt(w, data.length - 1 + off), h - 14);
    ctx.lineTo(xAt(w, off), h - 14);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  }
}

function threshold(ctx, w, h, v, min, max, color) {
  ctx.setLineDash([4, 4]); ctx.strokeStyle = color;
  const y = yAt(h, v, min, max);
  ctx.beginPath(); ctx.moveTo(34, y); ctx.lineTo(w, y); ctx.stroke();
  ctx.setLineDash([]);
}

function drawPower() {
  const { ctx, w, h } = setup($('cPower'));
  const total = values('power_total');
  const max = Math.max(400, ...total) * 1.1;
  grid(ctx, w, h, 0, max, '');
  line(ctx, w, h, total, 0, max, '#f0a73a', '#f0a73a22');
  line(ctx, w, h, values('power_light'), 0, max, '#ffe082');
  if (total.length) { ctx.fillStyle = '#f0a73a'; ctx.fillText(`peak ${Math.round(Math.max(...total))} W`, w - 80, 18); }
}

function drawEnvironment() {
  const { ctx, w, h } = setup($('cEnv'));
  grid(ctx, w, h, 0, 100, '');
  threshold(ctx, w, h, state.settings.tempThresholdC, 0, 100, '#f8514988');
  line(ctx, w, h, values('temperature'), 0, 100, '#ff8a65');
  line(ctx, w, h, values('humidity'), 0, 100, '#c792ea');
}

function drawSoil() {
  const { ctx, w, h } = setup($('cSoil'));
  const valve = values('valve');
  const off = N - valve.length, band = (w - 36) / N;
  ctx.fillStyle = '#4fc3f733';
  valve.forEach((v, i) => { if (v) ctx.fillRect(xAt(w, i + off) - band / 2, 8, band + 1, h - 22); });
  grid(ctx, w, h, 0, 100, '%');
  threshold(ctx, w, h, state.settings.moistureThreshold, 0, 100, '#e3b34199');
  line(ctx, w, h, values('moisture'), 0, 100, '#4fc3f7', '#4fc3f722');
}

export function drawCharts() {
  drawPower();
  drawEnvironment();
  drawSoil();
}
