// ============================================================================
// Renders the side panels (one per project group) from the state.
// Read-only: buttons are wired in controls.js.
// ============================================================================
import { state, hasValue } from '../core/state.js';
import { fmtTime } from '../core/format.js';
import { $, setText, setPill, setOn } from './dom.js';
import { nextGardenRunIn } from '../cloud/scheduler.js';
import { TOPICS } from '../config.js';

/** "🔥 HEATING · too cold 95 s" / "❄ COOLING · thermostat" / "OFF". */
export function hvacText(s) {
  const { mode, override, source } = s.hvac;
  const name = mode === 'heat' ? '🔥 HEATING' : mode === 'cool' ? '❄ COOLING' : 'OFF';
  if (override) return `${name} · ${override.reason.replace('_', ' ')} ${Math.max(0, override.until - s.t)} s`;
  return mode === 'off' ? (s.settings.thermostatAuto ? 'OFF · auto' : 'OFF · manual') : `${name} · ${source.replace('_', ' ')}`;
}

/** "RAISING… 40 %" / "OPEN" / "CLOSED" / "45 % open". */
export function blindsText(g) {
  const p = Math.round(g.blinds * 100);
  if (Math.abs(g.blinds - g.target) > 0.01) return `${g.target > g.blinds ? 'RAISING' : 'LOWERING'}… ${p} %`;
  return p >= 100 ? 'OPEN' : p <= 0 ? 'CLOSED' : `${p} % open`;
}

/** "12 s ago" from a sim time, or "—" if never received. */
const age = t => (t === null ? '—' : `${Math.max(0, state.t - t)} s ago`);

export function renderPanels() {
  const { security: sec, room, env, garden, garage, settings: cfg } = state;

  setText('clock', 'Sim time ' + fmtTime(state.t) + (state.paused ? ' ⏸' : ''));
  $('alarmBanner').style.display = sec.alarm ? 'block' : 'none';

  // ---- Group 1 ----
  setText('armBtn', sec.armed ? '🔒 Armed' : '🔓 Disarmed');
  setOn('armBtn', sec.armed);
  setPill('secState', sec.alarm ? 'INTRUSION' : sec.armed ? 'Armed' : 'OK', sec.alarm ? 'r' : sec.armed ? 'y' : 'g');
  setText('doorBtn', '🚪 Door: ' + (sec.door ? 'open' : 'closed'));
  setText('winBtn', '🪟 Window: ' + (sec.window ? 'open' : 'closed'));
  setOn('doorBtn', sec.door);
  setOn('winBtn', sec.window);
  const roomMotion = state.t - sec.lastRoomMotion < 2;
  setPill('roomMotion', roomMotion ? 'MOTION' : 'idle', roomMotion ? 'r' : '');

  // ---- living-room light ----
  setText('lightBtn', '💡 Light ' + (room.light ? 'ON' : 'OFF'));
  setOn('lightBtn', room.light);

  // ---- Group 3 (values = last DHT11 telemetry, null until the first message) ----
  const hasT = hasValue(env.temp), hasH = hasValue(env.hum);
  const hot = hasT && env.temp > cfg.tempHighC, cold = hasT && env.temp < cfg.tempLowC;
  const humid = hasH && env.hum > cfg.humidityHighPct;
  setText('tV', hasT ? env.temp.toFixed(1) + ' °C' : '—');
  $('tV').style.color = hot ? 'var(--bad)' : cold ? 'var(--water)' : '';
  setText('hV', hasH ? Math.round(env.hum) + ' %' : '—');
  $('hV').style.color = humid ? 'var(--warn)' : '';
  setText('envAge', age(env.updatedAt));
  setText('thrHiV', String(cfg.tempHighC));
  setText('thrLoV', String(cfg.tempLowC));
  setText('thrHumV', String(cfg.humidityHighPct));
  const issues = [hot && 'Too hot', cold && 'Too cold', humid && 'Too humid'].filter(Boolean);
  if (!hasT && !hasH) setPill('envState', 'No data yet', '');
  else if (issues.length) setPill('envState', issues.join(' · '), hot ? 'r' : cold ? 'b' : 'y');
  else setPill('envState', 'Comfortable', 'g');

  // ---- radiators / air conditioning ----
  setPill('hvacState', hvacText(state), state.hvac.mode === 'heat' ? 'r' : state.hvac.mode === 'cool' ? 'b' : '');

  // ---- ceiling LDR (last home/room/light/lux reading) ----
  if (hasValue(room.lux)) {
    setText('luxV', `${room.lux} lx`);
    const [txt, kind] = room.lux < 10 ? ['dark', ''] : room.lux < 150 ? ['dim', 'y'] : ['bright', 'b'];
    setPill('luxState', `${txt} · ${age(room.luxUpdatedAt)}`, kind);
  } else {
    setText('luxV', '—');
    setPill('luxState', 'no data yet');
  }

  // ---- Group 4 (moisture = last soil telemetry) ----
  const hasM = hasValue(garden.moisture);
  setText('mV', hasM ? Math.round(garden.moisture) + ' %' : '—');
  $('mV').style.color = hasM && garden.moisture < cfg.moistureThreshold ? 'var(--warn)' : '';
  $('mBar').style.width = (hasM ? garden.moisture : 0) + '%';
  setText('soilAge', hasM ? `last reading ${age(garden.updatedAt)}` : `no data yet — waiting for ${TOPICS.SOIL}`);
  setPill('valveState', garden.valve ? 'OPEN — watering' : 'CLOSED', garden.valve ? 'b' : '');
  setText('valveBtn', garden.valve ? '🚰 Close valve' : '🚰 Open valve');
  $('valveBtn').disabled = cfg.gardenAuto;
  setText('thrMV', String(cfg.moistureThreshold));
  setText('stopMV', String(cfg.moistureThreshold + cfg.moistureHysteresis));
  setText('lambdaNext', cfg.gardenAuto
    ? `Lambda check in ${nextGardenRunIn(state.t)} s (1 h scaled to 10 s)`
    : 'Manual mode — Lambda skips its runs');
  setOn('rainBtn', state.weather.rain > 0);

  // ---- Garage ----
  setPill('blindsState', blindsText(garage), Math.abs(garage.blinds - garage.target) > 0.01 ? 'y' : garage.blinds > 0.02 ? 'b' : '');
  setText('autoBlindsBtn', cfg.autoBlinds ? 'ON' : 'OFF');
  setOn('autoBlindsBtn', cfg.autoBlinds);
  const garageMotion = state.t - sec.lastGarageMotion < 2;
  setPill('garMotion', garageMotion ? 'MOTION' : 'idle', garageMotion ? 'r' : '');

  setText('pause', state.paused ? '▶ Resume' : '⏸ Pause');
}
