// ============================================================================
// Renders the side panels (one per project group) from the state.
// Read-only: buttons are wired in controls.js.
// ============================================================================
import { state } from '../core/state.js';
import { fmtTime } from '../core/format.js';
import { $, setText, setPill, setOn } from './dom.js';
import { energyLambda } from '../cloud/lambdas/energyLambda.js';
import { nextGardenRunIn } from '../cloud/scheduler.js';

export function renderPanels() {
  const { security: sec, energy: en, env, garden, garage, settings: cfg } = state;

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

  // ---- Group 2 ----
  setText('pTot', Math.round(en.pTotal) + ' W');
  setText('pLight', en.pLight + ' W');
  setText('pAc', Math.round(en.pAc) + ' W');
  setText('lightBtn', '💡 Light ' + (en.light ? 'ON' : 'OFF'));
  setText('acBtn', '❄ AC ' + (en.ac ? 'ON' : 'OFF'));
  setOn('lightBtn', en.light);
  setOn('acBtn', en.ac);
  setText('kwh', en.kwh.toFixed(3) + ' kWh');
  setText('inactV', String(cfg.inactivityS));
  setText('autoOnBtn', cfg.autoLightOn ? 'ON' : 'OFF');
  setOn('autoOnBtn', cfg.autoLightOn);
  const idle = state.t - (energyLambda.memory.lastMotion ?? -999);
  if (state.t - sec.lastRoomMotion < 2) setPill('roomMotion', 'MOTION', 'r');
  else if (en.light) setPill('roomMotion', `no motion ${Math.min(idle, cfg.inactivityS)}s / ${cfg.inactivityS}s`, 'y');
  else setPill('roomMotion', 'idle');

  // ---- Group 3 ----
  const hot = env.temp > cfg.tempThresholdC, smoky = env.smoke > cfg.smokeThresholdPpm;
  setText('tV', env.temp.toFixed(1) + ' °C');
  $('tV').style.color = hot ? 'var(--bad)' : '';
  setText('hV', Math.round(env.hum) + ' %');
  setText('sV', Math.round(env.smoke) + ' ppm');
  $('sV').style.color = smoky ? 'var(--bad)' : '';
  setText('thrTV', String(cfg.tempThresholdC));
  if (smoky) setPill('envState', 'SMOKE ALERT', 'r');
  else if (hot) setPill('envState', 'High temperature', 'y');
  else setPill('envState', 'Normal', 'g');
  setOn('heatBtn', env.heatWave);
  setOn('smokeBtn', env.smokeSource);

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
