// Floating sensor read-outs in the 3D view. Each entry: position + a function
// returning [text, cssClass] from the current state.
import { label } from './builders.js';
import { LAYOUT } from './layout.js';
import { state, hasValue, lampLevel } from '../core/state.js';

const recent = t => state.t - t < 2;
/** " · too cold 95 s" while a user request overrides the thermostat. */
const overrideTxt = s => (s.hvac.override ? ` · ${s.hvac.override.reason.replace('_', ' ')} ${Math.max(0, s.hvac.override.until - s.t)}s` : '');

const LABELS = [
  { at: [5.6, 2.05, -1], read: s => {
      const { temp, hum } = s.env, cfg = s.settings;
      if (!hasValue(temp) && !hasValue(hum)) return ['🌡 DHT11 — no data yet', ''];
      const tTxt = hasValue(temp) ? `${temp.toFixed(1)}°C` : '—°C';
      const hTxt = hasValue(hum) ? `${Math.round(hum)}%` : '—%';
      const cls = temp > cfg.tempHighC ? 'r' : temp < cfg.tempLowC ? 'b' : hum > cfg.humidityHighPct ? 'y' : '';
      return [`🌡 DHT11 ${tTxt} · ${hTxt}`, cls];
    } },
  { at: [2.8, 1.2, -3.55], read: s => (s.hvac.mode === 'heat' ? [`🔥 Radiators ON${overrideTxt(s)}`, 'r'] : ['🔥 Radiators off', '']) },
  { at: [5.55, 3.0, 0.6], read: s => (s.hvac.mode === 'cool' ? [`❄ AC ON${overrideTxt(s)}`, 'b'] : ['❄ AC off', '']) },
  { at: LAYOUT.roomPirLabel, read: s => recent(s.security.lastRoomMotion) ? ['👁 PIR: MOTION', 'r'] : ['👁 PIR: idle', ''] },
  { at: [0.5, 2.7, 0.4], read: s => (s.room.light
      ? [`💡 Light ON ${Math.round(lampLevel(s) * 100)}%${s.room.lampMode === 'auto' ? ' · auto' : ''}`, 'y']
      : ['💡 Light OFF', '']) },
  { at: [1.5, 2.25, -3.6], read: s => {
      const r = s.room;
      if (Math.abs(r.curtains - r.curtainsTarget) > 0.01) return [r.curtainsTarget ? 'Curtains opening…' : 'Curtains closing…', 'y'];
      return r.curtains > 0.5 ? ['Curtains open', 'b'] : ['Curtains closed', ''];
    } },
  { at: [-4.3, 2.6, 0.9], read: s => s.security.door ? ['🚪 Door OPEN', 'r'] : ['🚪 Door closed', 'g'] },
  { at: [2.8, 2.55, -3.8], read: s => s.security.window ? ['🪟 Window OPEN', 'r'] : ['🪟 Window closed', 'g'] },
  { at: [-8.2, 1.15, 2.6], read: s => (hasValue(s.garden.moisture)
      ? [`🌱 Soil ${Math.round(s.garden.moisture)}%`, s.garden.moisture < s.settings.moistureThreshold ? 'y' : 'b']
      : ['🌱 Soil — no data yet', '']) },
  { at: [-5.0, 1.1, -2.0], read: s => s.garden.valve ? ['🚰 Valve OPEN', 'b'] : ['🚰 Valve closed', ''] },
  { at: [9.3, 3.15, 4.3], read: s => {
      const g = s.garage, p = Math.round(g.blinds * 100);
      if (Math.abs(g.blinds - g.target) > 0.01) return [`${g.target > g.blinds ? '⬆ Blinds raising' : '⬇ Blinds lowering'} ${p}%`, 'y'];
      return p >= 100 ? ['🪟 Blinds OPEN', 'b'] : p <= 0 ? ['🪟 Blinds closed', ''] : [`🪟 Blinds ${p}% open`, 'b'];
    } },
  { at: [9.3, 3.75, 4.4], read: s => {           // garage access decision, shown for 12 s
      const a = s.access.last;
      if (!a || s.t - a.at > 12) return s.access.watching === 'watching' ? ['📹 Garage camera watching', ''] : ['', 'hidden'];
      return a.allowed ? [`🙂 ${a.name} — welcome`, 'g'] : [`⛔ ${a.name} — access denied`, 'r'];
    } },
  { at: [11.95, 3.0, 4.3], read: s => recent(s.security.lastGarageMotion) ? ['👁 PIR: MOTION', 'r'] : ['👁 PIR: idle', ''] },
  { at: [-1.9, 1.25, -3.4], read: () => ['📶 Wi-Fi AP + ESP32', ''] },
  { at: LAYOUT.ldrLabel, read: s => (hasValue(s.room.lux)
      ? [`☀ LDR ${s.room.lux} lx`, s.room.lux < 10 ? '' : s.room.lux < 150 ? 'y' : 'b']
      : ['☀ LDR — no data yet', '']) },
];

export function createLabels(scene, container) {
  const divs = LABELS.map(l => label(scene, ...l.at));

  function update() {
    LABELS.forEach((l, i) => {
      const [text, cls] = l.read(state);
      const div = divs[i];
      if (div.textContent !== text) div.textContent = text;
      const className = 'lbl3d ' + cls;
      if (div.className !== className) div.className = className;
    });
  }

  function setVisible(on) { container.style.display = on ? '' : 'none'; }

  return { update, setVisible };
}
