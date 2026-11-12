// ============================================================================
// Renders the simulator's quick-control panels from the state. Read-only:
// buttons are wired in controls.js. Detailed statistics, thresholds and logs
// live on the dashboard page (dashboard.html).
// ============================================================================
import { state, hasValue, lampLevel } from '../core/state.js';
import { fmtTime } from '../core/format.js';
import { $, setText, setPill, setOn } from './dom.js';
import { hvacText, blindsText, remoteText } from './describe.js';

export function renderPanels() {
  const { security: sec, room, env, garden, garage, hvac, settings: cfg } = state;

  setText('clock', 'Sim time ' + fmtTime(state.t) + (state.paused ? ' ⏸' : ''));
  $('alarmBanner').style.display = sec.alarm ? 'block' : 'none';
  setText('pause', state.paused ? '▶ Resume' : '⏸ Pause');

  // ---- security & lamp ----
  setPill('secState', sec.alarm ? 'INTRUSION' : sec.armed ? 'Armed' : 'OK', sec.alarm ? 'r' : sec.armed ? 'y' : 'g');
  setText('armBtn', sec.armed ? '🔒 Armed' : '🔓 Disarmed');
  setOn('armBtn', sec.armed);
  setText('doorBtn', sec.door ? '🚪 Door open' : '🚪 Door');
  setOn('doorBtn', sec.door);
  setText('winBtn', sec.window ? '🪟 Window open' : '🪟 Window');
  setOn('winBtn', sec.window);
  setText('lightBtn', room.light ? `💡 Light ${Math.round(lampLevel(state) * 100)} %` : '💡 Light');
  setOn('lightBtn', room.light);
  const curtainsMoving = Math.abs(room.curtains - room.curtainsTarget) > 0.01;
  setText('curtainsBtn', curtainsMoving ? (room.curtainsTarget ? 'Curtains opening…' : 'Curtains closing…')
    : room.curtains > 0.5 ? 'Curtains open' : 'Curtains closed');
  setOn('curtainsBtn', room.curtainsTarget > 0);

  // ---- real house link ----
  setText('remoteBtn', remoteText(state.remote));
  setOn('remoteBtn', state.remote.status === 'connected');
  $('remoteBtn').title = state.remote.enabled
    ? `${state.remote.url} · ${state.remote.prefix}/#${state.remote.error ? ' · ' + state.remote.error : ''} (click to disconnect)`
    : 'Mirror the real house on HiveMQ (MQTT over WebSocket)';

  // ---- climate (DHT11 + LDR readings over MQTT, radiators / AC) ----
  const hasT = hasValue(env.temp), hasH = hasValue(env.hum);
  setText('tV', hasT ? env.temp.toFixed(1) + '°' : '—');
  $('tV').style.color = hasT && env.temp > cfg.tempHighC ? 'var(--bad)' : hasT && env.temp < cfg.tempLowC ? 'var(--water)' : '';
  setText('hV', hasH ? Math.round(env.hum) + ' %' : '—');
  $('hV').style.color = hasH && env.hum > cfg.humidityHighPct ? 'var(--warn)' : '';
  setText('luxV', hasValue(room.lux) ? `${room.lux} lx` : '—');
  setPill('hvacState', hvacText(state), hvac.mode === 'heat' ? 'r' : hvac.mode === 'cool' ? 'b' : '');
  setText('envAge', env.updatedAt === null
    ? 'No DHT11 reading yet — 🐞 Debug → Publish'
    : `Last DHT11 reading ${Math.max(0, state.t - env.updatedAt)} s ago`);

  // ---- garden (last soil-probe reading) ----
  const hasM = hasValue(garden.moisture);
  setText('mV', hasM ? Math.round(garden.moisture) + ' %' : '—');
  $('mV').style.color = hasM && garden.moisture < cfg.moistureThreshold ? 'var(--warn)' : '';
  $('mBar').style.width = (hasM ? garden.moisture : 0) + '%';
  setPill('valveState', garden.valve ? 'watering' : 'valve closed', garden.valve ? 'b' : '');
  setOn('rainBtn', state.weather.rain > 0);

  // ---- garage blinds ----
  const moving = Math.abs(garage.blinds - garage.target) > 0.01;
  setPill('blindsState', blindsText(garage), moving ? 'y' : garage.blinds > 0.02 ? 'b' : '');
}
