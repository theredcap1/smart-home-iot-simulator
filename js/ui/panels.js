// ============================================================================
// Renders the side panels (one per project group) from the state.
// Read-only: buttons are wired in controls.js.
// ============================================================================
import { state } from '../core/state.js';
import { fmtTime } from '../core/format.js';
import { $, setText, setPill, setOn } from './dom.js';
import { nextGardenRunIn } from '../cloud/scheduler.js';
import { outsideTemp } from '../devices/environmentNode.js';
import { SEASONS } from '../config.js';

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

  // ---- Group 3 ----
  const hot = env.temp > cfg.tempHighC, cold = env.temp < cfg.tempLowC, humid = env.hum > cfg.humidityHighPct;
  setText('tV', env.temp.toFixed(1) + ' °C');
  $('tV').style.color = hot ? 'var(--bad)' : cold ? 'var(--water)' : '';
  setText('hV', Math.round(env.hum) + ' %');
  $('hV').style.color = humid ? 'var(--warn)' : '';
  setText('outV', outsideTemp() + ' °C');
  setText('thrHiV', String(cfg.tempHighC));
  setText('thrLoV', String(cfg.tempLowC));
  setText('thrHumV', String(cfg.humidityHighPct));
  const issues = [hot && 'Too hot', cold && 'Too cold', humid && 'Too humid'].filter(Boolean);
  if (issues.length) setPill('envState', issues.join(' · '), hot ? 'r' : cold ? 'b' : 'y');
  else setPill('envState', 'Comfortable', 'g');
  setText('seasonState', SEASONS[state.season].label);

  // ---- Group 4 ----
  setText('mV', Math.round(garden.moisture) + ' %');
  $('mV').style.color = garden.moisture < cfg.moistureThreshold ? 'var(--warn)' : '';
  $('mBar').style.width = garden.moisture + '%';
  setPill('valveState', garden.valve ? 'OPEN — watering' : 'CLOSED', garden.valve ? 'b' : '');
  setText('valveBtn', garden.valve ? '🚰 Close valve' : '🚰 Open valve');
  $('valveBtn').disabled = cfg.gardenAuto;
  setText('thrMV', String(cfg.moistureThreshold));
  setText('stopMV', String(cfg.moistureThreshold + cfg.moistureHysteresis));
  setText('lambdaNext', cfg.gardenAuto
    ? `Lambda check in ${nextGardenRunIn(state.t)} s (1 h scaled to 10 s)`
    : 'Manual mode — Lambda skips its runs');
  setOn('rainBtn', garden.rain > 0);

  // ---- Garage ----
  const moving = Math.abs(garage.shutter - garage.target) > 0.01;
  setPill('shutState',
    moving ? (garage.target ? 'OPENING…' : 'CLOSING…') : (garage.shutter > 0.5 ? 'OPEN' : 'CLOSED'),
    moving ? 'y' : garage.shutter > 0.5 ? 'b' : '');
  setText('autoShutBtn', cfg.autoShutter ? 'ON' : 'OFF');
  setOn('autoShutBtn', cfg.autoShutter);
  const garageMotion = state.t - sec.lastGarageMotion < 2;
  setPill('garMotion', garageMotion ? 'MOTION' : 'idle', garageMotion ? 'r' : '');

  setText('pause', state.paused ? '▶ Resume' : '⏸ Pause');
}
