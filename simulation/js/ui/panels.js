// ============================================================================
// Renders the simulator's quick-control panels from the state. Read-only:
// buttons are wired in controls.js. Detailed statistics, thresholds and logs
// live on the dashboard page (dashboard.html).
// ============================================================================
import { state, hasValue, lampLevel } from '../core/state.js';
import { fmtTime } from '../core/format.js';
import { $, setText, setIcon, setPill, setOn } from './dom.js';
import { hvacText, blindsText, remoteText } from './describe.js';
import { renderAwsStatus } from '../net/awsTelemetry.js';

/** Quick-control tile: highlighted when on, small state text under the name. */
function tile(id, stId, on, text) {
  setOn(id, on);
  setText(stId, text);
}

export function renderPanels() {
  const { security: sec, room, env, garden, garage, hvac, settings: cfg } = state;

  setText('clock', 'Sim time ' + fmtTime(state.t) + (state.paused ? ' · paused' : ''));
  $('alarmBanner').style.display = sec.alarm ? 'block' : 'none';
  setIcon('pause', state.paused ? 'play' : 'pause', state.paused ? 'Resume' : 'Pause');
  renderAwsStatus();

  // ---- security & lamp ----
  const secLabel = sec.alarm ? 'INTRUSION' : sec.armed ? (sec.motion ? 'Armed · motion' : 'Armed') : sec.motion ? 'Motion' : 'OK';
  setPill('secState', secLabel, sec.alarm ? 'r' : sec.armed || sec.motion ? 'y' : 'g');
  tile('armBtn', 'armSt', sec.armed, sec.alarm ? 'INTRUSION!' : sec.armed ? 'on' : 'off');
  tile('alarmBtn', 'alarmSt', sec.alarm, sec.alarm ? 'ringing' : 'silent');
  tile('doorBtn', 'doorSt', sec.door, sec.door ? 'open' : 'closed');
  tile('winBtn', 'winSt', sec.window, sec.window ? 'open' : 'closed');
  tile('lightBtn', 'lightSt', room.light, room.light ? `on · ${Math.round(lampLevel(state) * 100)} %` : 'off');
  const curtainsMoving = Math.abs(room.curtains - room.curtainsTarget) > 0.01;
  tile('curtainsBtn', 'curtainsSt', room.curtainsTarget > 0,
    curtainsMoving ? (room.curtainsTarget ? 'opening…' : 'closing…') : room.curtains > 0.5 ? 'open' : 'closed');

  // ---- real house link ----
  setIcon('remoteBtn', 'globe', remoteText(state.remote));
  setOn('remoteBtn', state.remote.status === 'connected');
  $('remoteBtn').title = state.remote.enabled
    ? `AWS ${state.remote.url} · ${state.remote.prefix}/telemetry · home link ${state.hive.status} (click to disconnect both)`
    : 'Connect to the real house (MQTT over WebSocket)';

  // ---- climate (DHT11 + LDR readings over MQTT, radiators / AC) ----
  const hasT = hasValue(env.temp), hasH = hasValue(env.hum);
  setText('tV', hasT ? env.temp.toFixed(1) + '°' : '—');
  $('tV').style.color = hasT && env.temp > cfg.tempHighC ? 'var(--bad)' : hasT && env.temp < cfg.tempLowC ? 'var(--water)' : '';
  setText('hV', hasH ? Math.round(env.hum) + ' %' : '—');
  $('hV').style.color = hasH && env.hum > cfg.humidityHighPct ? 'var(--warn)' : '';
  setText('luxV', hasValue(room.lux) ? `${room.lux} lx${hasValue(room.lightRaw) ? ` · raw ${Math.round(room.lightRaw)}` : ''}` : '—');
  setPill('hvacState', hvacText(state), hvac.mode === 'heat' ? 'r' : hvac.mode === 'cool' ? 'b' : '');
  setText('envAge', env.updatedAt === null
    ? 'No temperature reading yet (real sensor, or Debug → Publish)'
    : `Temperature sensor read ${Math.max(0, state.t - env.updatedAt)} s ago`);

  // ---- garden (last soil-probe reading) ----
  const hasM = hasValue(garden.moisture);
  setText('mV', hasM ? Math.round(garden.moisture) + ' %' : '—');
  $('mV').style.color = hasM && garden.moisture < cfg.moistureThreshold ? 'var(--warn)' : '';
  $('mBar').style.width = (hasM ? garden.moisture : 0) + '%';
  setPill('valveState', garden.valve ? 'watering' : 'not watering', garden.valve ? 'b' : '');
  setOn('rainBtn', state.weather.rain > 0);

  // ---- garage blinds ----
  tile('blindsBtn', 'blindsState', garage.target > 0, blindsText(garage).toLowerCase());
}
