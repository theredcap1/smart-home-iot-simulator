// ============================================================================
// Living-room TV showing a live mini dashboard.
// Drawn on a <canvas> from the app's real data — the state (device shadow) and
// Timestream series, never by copying the page DOM — and used as the texture
// of an unlit screen, so it glows even at night. Redrawn REFRESH_MS apart,
// not every frame.
// ============================================================================
import * as THREE from 'three';
import { state, hasValue } from '../core/state.js';
import { timestream } from '../cloud/storage.js';
import { fmtTime } from '../core/format.js';

const W = 640, H = 360;            // 16:9 canvas
const REFRESH_MS = 400;            // 2.5 redraws per second
const SPARK_POINTS = 30;           // readings shown per sparkline
const SCREEN = { w: 1.8, h: 1.0125, x: -1.6, y: 1.5, z: -3.815 };
const C = { bg0: '#071426', bg1: '#0d2240', text: '#e6f1ff', muted: '#7f9bbd', ok: '#3fb950', warn: '#e3b341', bad: '#ff5f56', info: '#4fc3f7', line: '#1d3a5f' };

function pill(ctx, x, y, w, label, value, color) {
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  roundRect(ctx, x, y, w, 46, 10); ctx.fill();
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x + 16, y + 23, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = C.muted; ctx.font = '600 12px system-ui, sans-serif'; ctx.fillText(label.toUpperCase(), x + 30, y + 19);
  ctx.fillStyle = C.text; ctx.font = '700 16px system-ui, sans-serif'; ctx.fillText(value, x + 30, y + 37);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Sparkline of the last SPARK_POINTS readings of a Timestream measure (evenly spaced). */
function sparkline(ctx, x, y, w, h, measure, title, unit, color) {
  ctx.fillStyle = 'rgba(255,255,255,0.04)'; roundRect(ctx, x, y, w, h, 10); ctx.fill();
  const rows = timestream.series(measure).slice(-SPARK_POINTS);
  ctx.fillStyle = C.muted; ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillText(title.toUpperCase(), x + 12, y + 20);
  if (!rows.length) {
    ctx.fillStyle = C.muted; ctx.font = '14px system-ui, sans-serif';
    ctx.fillText('no data yet', x + 12, y + h / 2 + 12);
    return;
  }
  const vals = rows.map(r => r.v);
  let min = Math.min(...vals), max = Math.max(...vals);
  if (max - min < 1) { min -= 1; max += 1; }
  const px = i => x + 10 + (w - 20) * (rows.length > 1 ? i / (rows.length - 1) : 1);
  const py = v => y + h - 12 - (h - 42) * (v - min) / (max - min);
  ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.lineJoin = 'round';
  ctx.beginPath();
  rows.forEach((r, i) => (i ? ctx.lineTo(px(i), py(r.v)) : ctx.moveTo(px(i), py(r.v))));
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(px(rows.length - 1), py(rows[rows.length - 1].v), 4, 0, Math.PI * 2); ctx.fill();
  const last = rows[rows.length - 1].v;
  ctx.fillStyle = C.text; ctx.font = '700 16px system-ui, sans-serif'; ctx.textAlign = 'right';
  ctx.fillText(`${Number.isInteger(last) ? last : last.toFixed(1)} ${unit}`, x + w - 12, y + 21);
  ctx.textAlign = 'left';
}

function draw(ctx) {
  const s = state, sec = s.security;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, C.bg1); g.addColorStop(1, C.bg0);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  // header: title + clocks
  ctx.fillStyle = C.text; ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillText('SMART HOME', 20, 38);
  ctx.fillStyle = sec.alarm ? C.bad : C.info; ctx.beginPath(); ctx.arc(170, 31, 5, 0, Math.PI * 2); ctx.fill();
  const now = new Date();
  ctx.textAlign = 'right';
  ctx.fillStyle = C.text; ctx.font = '700 26px ui-monospace, Consolas, monospace';
  ctx.fillText(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, W - 20, 38);
  ctx.fillStyle = C.muted; ctx.font = '12px ui-monospace, Consolas, monospace';
  ctx.fillText(`sim ${fmtTime(s.t)}${s.paused ? ' · paused' : ''}`, W - 20, 56);
  ctx.textAlign = 'left';
  ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(20, 66); ctx.lineTo(W - 20, 66); ctx.stroke();

  // status pills (2 rows × 4)
  const blindsMoving = Math.abs(s.garage.blinds - s.garage.target) > 0.01, blindsPct = Math.round(s.garage.blinds * 100);
  const pills = [
    ['Alarm', sec.alarm ? 'INTRUSION' : sec.armed ? 'Armed' : 'Disarmed', sec.alarm ? C.bad : sec.armed ? C.warn : C.ok],
    ['Door', sec.door ? 'Open' : 'Closed', sec.door ? C.bad : C.ok],
    ['Window', sec.window ? 'Open' : 'Closed', sec.window ? C.bad : C.ok],
    ['Light', s.room.light ? 'On' : 'Off', s.room.light ? C.warn : C.muted],
    ['Valve', s.garden.valve ? 'Watering' : 'Closed', s.garden.valve ? C.info : C.muted],
    ['Blinds', blindsMoving ? `${s.garage.target > s.garage.blinds ? 'Raising' : 'Lowering'}` : blindsPct >= 100 ? 'Open' : blindsPct <= 0 ? 'Closed' : `${blindsPct}%`,
      blindsMoving ? C.warn : blindsPct > 0 ? C.info : C.muted],
    ['Climate', s.hvac.mode === 'heat' ? 'Heating' : s.hvac.mode === 'cool' ? 'Cooling' : 'Off',
      s.hvac.mode === 'heat' ? '#ff8a3d' : s.hvac.mode === 'cool' ? C.info : C.muted],
    ['Thermostat', s.hvac.override ? 'Request' : s.settings.thermostatAuto ? 'Auto' : 'Manual', s.hvac.override ? C.warn : C.ok],
  ];
  const pw = (W - 40 - 3 * 10) / 4;
  pills.forEach(([label, value, color], i) => pill(ctx, 20 + (i % 4) * (pw + 10), 78 + Math.floor(i / 4) * 54, pw, label, value, color));

  // readings
  const fmt = (v, d, u) => (hasValue(v) ? `${d ? v.toFixed(d) : Math.round(v)} ${u}` : '—');
  const readings = [['Temp', fmt(s.env.temp, 1, '°C')], ['Humidity', fmt(s.env.hum, 0, '%')], ['Soil', fmt(s.garden.moisture, 0, '%')], ['Light', fmt(s.room.lux, 0, 'lx')]];
  const rw = (W - 40) / 4;
  readings.forEach(([label, value], i) => {
    ctx.fillStyle = C.muted; ctx.font = '600 11px system-ui, sans-serif'; ctx.fillText(label.toUpperCase(), 20 + i * rw, 202);
    ctx.fillStyle = C.text; ctx.font = '700 20px system-ui, sans-serif'; ctx.fillText(value, 20 + i * rw, 226);
  });

  // sparklines
  const sw = (W - 40 - 10) / 2;
  sparkline(ctx, 20, 240, sw, 104, 'temperature', 'Temperature', '°C', '#ff8a65');
  sparkline(ctx, 30 + sw, 240, sw, 104, 'lux', 'Light level', 'lx', '#ffd54f');
}

export function createTvDashboard(scene) {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  // unlit material + no tone mapping = the screen looks self-illuminated
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h),
    new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  screen.position.set(SCREEN.x, SCREEN.y, SCREEN.z);
  scene.add(screen);

  // soft blue spill on the wall and the cabinet
  const glow = new THREE.PointLight(0x6aa8ff, 1.4, 3.2, 2);
  glow.position.set(SCREEN.x, SCREEN.y, SCREEN.z + 0.5);
  scene.add(glow);

  let lastDraw = -Infinity;
  function update({ now }) {
    if (now - lastDraw < REFRESH_MS) return;
    lastDraw = now;
    draw(ctx);
    texture.needsUpdate = true;
    glow.intensity = state.security.alarm && Math.floor(now / 300) % 2 ? 2.2 : 1.4;
  }
  update({ now: performance.now() });

  return { update, canvas };
}
