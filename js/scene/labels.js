// Floating sensor read-outs in the 3D view. Each entry: position + a function
// returning [text, cssClass] from the current state.
import { label } from './builders.js';
import { state } from '../core/state.js';

const recent = t => state.t - t < 2;

const LABELS = [
  { at: [5.6, 2.05, -1], read: s => [`🌡 DHT22 ${s.env.temp.toFixed(1)}°C · ${Math.round(s.env.hum)}%`, s.env.temp > s.settings.tempThresholdC ? 'r' : ''] },
  { at: [-3.2, 3.15, -3.8], read: s => s.env.smoke > s.settings.smokeThresholdPpm ? [`🔥 SMOKE ${Math.round(s.env.smoke)} ppm`, 'r'] : ['💨 Smoke OK', 'g'] },
  { at: [5.6, 3.2, -3.6], read: s => recent(s.security.lastRoomMotion) ? ['👁 PIR: MOTION', 'r'] : ['👁 PIR: idle', ''] },
  { at: [0.5, 2.7, 0.4], read: s => s.energy.light ? ['💡 Light ON · 60 W', 'y'] : ['💡 Light OFF', ''] },
  { at: [4.5, 2.95, -3.6], read: s => s.energy.ac ? [`❄ AC ON · ${Math.round(s.energy.pAc)} W`, 'b'] : ['❄ AC OFF', ''] },
  { at: [-4.3, 2.6, 0.9], read: s => s.security.door ? ['🚪 Door OPEN', 'r'] : ['🚪 Door closed', 'g'] },
  { at: [2.8, 2.55, -3.8], read: s => s.security.window ? ['🪟 Window OPEN', 'r'] : ['🪟 Window closed', 'g'] },
  { at: [-8.2, 1.15, 2.6], read: s => [`🌱 Soil ${Math.round(s.garden.moisture)}%`, s.garden.moisture < s.settings.moistureThreshold ? 'y' : 'b'] },
  { at: [-5.0, 1.1, -2.0], read: s => s.garden.valve ? ['🚰 Valve OPEN', 'b'] : ['🚰 Valve closed', ''] },
  { at: [9.3, 3.15, 4.3], read: s => {
      const g = s.garage, moving = Math.abs(g.shutter - g.target) > 0.01;
      if (moving) return [g.target ? '⬆ Shutter opening…' : '⬇ Shutter closing…', 'y'];
      return g.shutter > 0.5 ? ['Shutter OPEN', 'b'] : ['Shutter closed', ''];
    } },
  { at: [11.95, 3.0, 4.3], read: s => recent(s.security.lastGarageMotion) ? ['👁 PIR: MOTION', 'r'] : ['👁 PIR: idle', ''] },
  { at: [-1.9, 1.25, -3.4], read: () => ['📶 Wi-Fi AP + ESP32', ''] },
  { at: [1, 3.5, 4.3], read: s => [`⚡ ${Math.round(s.energy.pTotal)} W total`, 'y'] },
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
