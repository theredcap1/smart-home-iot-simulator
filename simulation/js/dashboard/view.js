// ============================================================================
// Renders the dashboard from the mirrored state / Timestream: KPI tiles,
// sensor statistics, actuator & activity table, MQTT traffic, and the current
// values of every control. Read-only: controls.js sends the actions.
// ============================================================================
import { state, hasValue, lampLevel } from '../core/state.js';
import { fmtTime, escapeHtml } from '../core/format.js';
import { $, setText, setPill, setOn } from '../ui/dom.js';
import { hvacText, blindsText, remoteText } from '../ui/describe.js';
import { TOPICS } from '../config.js';
import { link } from './link.js';
import { summary, onTime, countRows, countItems, duration } from './stats.js';

const VALVE_LPM = 10;     // sprinkler flow used for the water estimate (litres / minute)

const age = t => (t === null || t === undefined ? '—' : `${Math.max(0, state.t - t)} s ago`);
const num = (v, d = 1) => (hasValue(v) ? (d ? v.toFixed(d) : String(Math.round(v))) : '—');

function kpi(id, value, sub, kind = '') {
  const el = $(id);
  el.className = 'kpi ' + kind;
  const [v, s] = el.querySelectorAll('.v, .s');
  if (v.textContent !== value) v.textContent = value;
  if (s.textContent !== sub) s.textContent = sub;
}

function renderKpis(t0) {
  const { env, room, garden, hvac, security: sec, settings: cfg } = state;
  const tS = summary('temperature', t0), hS = summary('humidity', t0), lS = summary('lux', t0), mS = summary('moisture', t0);
  const range = (s, d = 1) => (s.n ? `min ${num(s.min, d)} · max ${num(s.max, d)}` : '');

  const hot = hasValue(env.temp) && env.temp > cfg.tempHighC, cold = hasValue(env.temp) && env.temp < cfg.tempLowC;
  kpi('kTemp', hasValue(env.temp) ? `${env.temp.toFixed(1)} °C` : '—',
    hasValue(env.temp) ? `${age(env.updatedAt)} · ${range(tS)}` : `waiting for ${TOPICS.ENV}`, hot ? 'r' : cold ? 'b' : '');
  kpi('kHum', hasValue(env.hum) ? `${Math.round(env.hum)} %` : '—',
    hasValue(env.hum) ? `${age(env.updatedAt)} · avg ${num(hS.avg, 0)} %` : `waiting for ${TOPICS.ENV}`,
    hasValue(env.hum) && env.hum > cfg.humidityHighPct ? 'y' : '');
  kpi('kLux', hasValue(room.lux) ? `${room.lux} lx` : '—',
    hasValue(room.lux) ? `${room.lux < 10 ? 'dark' : room.lux < 150 ? 'dim' : 'bright'} · avg ${num(lS.avg, 0)} lx` : 'no data yet');
  const dry = hasValue(garden.moisture) && garden.moisture < cfg.moistureThreshold;
  kpi('kSoil', hasValue(garden.moisture) ? `${Math.round(garden.moisture)} %` : '—',
    hasValue(garden.moisture) ? `valve ${garden.valve ? 'OPEN' : 'closed'} · ${range(mS, 0)} %` : 'no data yet', dry ? 'y' : garden.valve ? 'b' : '');
  kpi('kHvac', hvac.mode === 'heat' ? '🔥 Heating' : hvac.mode === 'cool' ? '❄ Cooling' : 'Off',
    hvac.override ? `${hvac.override.reason.replace('_', ' ')} · ${Math.max(0, hvac.override.until - state.t)} s left`
      : `${cfg.thermostatAuto ? 'Auto' : 'Manual'} · heat < ${cfg.heatOnBelowC}° · AC > ${cfg.acOnAboveC}°`,
    hvac.mode === 'heat' ? 'o' : hvac.mode === 'cool' ? 'b' : '');
  kpi('kSec', sec.alarm ? 'INTRUSION' : sec.armed ? 'Armed' : 'Disarmed',
    `door ${sec.door ? 'OPEN' : 'closed'} · window ${sec.window ? 'OPEN' : 'closed'}`,
    sec.alarm ? 'r' : sec.armed ? 'y' : 'g');
}

function renderSensorTable(t0) {
  const rows = [
    ['🌡 Temperature', 'temperature', '°C', 1, state.env.updatedAt],
    ['💧 Humidity', 'humidity', '%', 0, state.env.updatedAt],
    ['☀ Light (LDR)', 'lux', 'lx', 0, state.room.luxUpdatedAt],
    ['🌱 Soil moisture', 'moisture', '%', 0, state.garden.updatedAt],
  ];
  $('sensorTable').tBodies[0].innerHTML = rows.map(([name, m, unit, d, updated]) => {
    const s = summary(m, t0);
    const f = v => (v === null ? '—' : `${num(v, d)} ${unit}`);
    return `<tr><td>${name}</td><td>${f(s.last?.v ?? null)}</td><td>${f(s.min)}</td><td>${f(s.avg)}</td><td>${f(s.max)}</td>`
      + `<td>${s.n}</td><td class="muted">${age(s.last ? updated ?? s.last.t : null)}</td></tr>`;
  }).join('');
}

function renderActivity(t0, t1) {
  const heat = onTime('heating', t0, t1), cool = onTime('cooling', t0, t1);
  const valve = onTime('valve', t0, t1), blinds = onTime('blinds', t0, t1);
  const pct = r => `${Math.round(r * 100)} %`;
  const rows = [
    ['🔥 Radiators', duration(heat.on), `${pct(heat.ratio)} of the time · ${heat.switches} start(s)`],
    ['❄ Air conditioning', duration(cool.on), `${pct(cool.ratio)} of the time · ${cool.switches} start(s)`],
    ['🚰 Garden valve', duration(valve.on), `≈ ${(valve.on / 60 * VALVE_LPM).toFixed(1)} L at ${VALVE_LPM} L/min · ${valve.switches} run(s)`],
    ['🪟 Garage blinds', `${blinds.switches} opening(s)`, `not closed ${pct(blinds.ratio)} of the time`],
    ['👁 Room motion', `${countRows('roomMotion', t0)} event(s)`, `PIR beside the front door`],
    ['👁 Garage motion', `${countRows('garageMotion', t0)} event(s)`, `PIR over the driveway`],
    ['🚨 Intrusions', String(countItems('SecurityEvents', t0, 'INTRUSION')), state.security.armed ? 'system armed' : 'system disarmed'],
    ['🗣 Comfort requests', String(countItems('ComfortRequests', t0)), 'too hot / too cold / forced mode'],
  ];
  $('activityTable').tBodies[0].innerHTML = rows
    .map(([a, b, c]) => `<tr><td>${a}</td><td>${b}</td><td class="muted">${c}</td></tr>`).join('');
}

function renderTraffic(t1) {
  const recent = link.mqtt.filter(m => m.t > t1 - 60);
  const up = recent.filter(m => m.dir === 'up').length;
  const total = Object.values(link.counts).reduce((a, b) => a + b, 0);
  $('mqttStats').innerHTML = [
    ['Total', total], ['Last min', recent.length], ['Up / down', `${up} / ${recent.length - up}`],
  ].map(([l, v]) => `<div class="stat"><div class="lbl">${l}</div><div class="v">${v}</div></div>`).join('');
  $('topicTable').tBodies[0].innerHTML = Object.entries(link.counts).sort((a, b) => b[1] - a[1])
    .map(([topic, n]) => `<tr><td><code>${escapeHtml(topic)}</code></td><td>${n}</td></tr>`).join('')
    || '<tr><td class="muted" colspan="2">no messages yet</td></tr>';
}

/** Put the current settings into the controls (skipped while the user drags a slider). */
function setRange(id, value, label = value) {
  const el = $(id);
  if (document.activeElement !== el && el.dataset.dragging !== '1') el.value = String(value);
  setText(id + 'V', String(label));
}
function setSegment(id, value) {
  $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === value));
}

function renderControls() {
  const { settings: cfg, hvac, garden, garage, security: sec, room, env } = state;
  setPill('dHvacState', hvacText(state), hvac.mode === 'heat' ? 'r' : hvac.mode === 'cool' ? 'b' : '');
  setSegment('dThermoMode', cfg.thermostatAuto ? 'auto' : 'manual');
  setRange('dHeatOn', cfg.heatOnBelowC);
  setRange('dHeatOff', cfg.heatOffAtC);
  setRange('dAcOn', cfg.acOnAboveC);
  setRange('dAcOff', cfg.acOffAtC);
  setSegment('dHvacMode', hvac.override || !cfg.thermostatAuto ? hvac.mode : '');
  setText('dOverride', hvac.override
    ? `Request "${hvac.override.reason.replace('_', ' ')}" · ${Math.max(0, hvac.override.until - state.t)} s left`
    : cfg.thermostatAuto ? 'Following the thresholds' : 'Manual mode');
  $('dResume').disabled = !hvac.override;

  setRange('dAlertHot', cfg.tempHighC);
  setRange('dAlertCold', cfg.tempLowC);
  setRange('dAlertHum', cfg.humidityHighPct);
  const hasT = hasValue(env.temp), hasH = hasValue(env.hum);
  const issues = [hasT && env.temp > cfg.tempHighC && 'Too hot', hasT && env.temp < cfg.tempLowC && 'Too cold',
    hasH && env.hum > cfg.humidityHighPct && 'Too humid'].filter(Boolean);
  if (!hasT && !hasH) setPill('dEnvState', 'No data yet');
  else setPill('dEnvState', issues.length ? issues.join(' · ') : 'Comfortable', issues.length ? 'r' : 'g');

  setText('dArm', sec.armed ? '🔒 Armed' : '🔓 Disarmed'); setOn('dArm', sec.armed);
  setText('dDoor', `🚪 Door: ${sec.door ? 'open' : 'closed'}`); setOn('dDoor', sec.door);
  setText('dWindow', `🪟 Window: ${sec.window ? 'open' : 'closed'}`); setOn('dWindow', sec.window);
  setText('dLight', room.light ? `💡 Light ON ${Math.round(lampLevel(state) * 100)} %` : '💡 Light OFF'); setOn('dLight', room.light);
  setSegment('dLampMode', room.lampMode);
  setRange('dBrightness', room.brightness);
  const curtainsMoving = Math.abs(room.curtains - room.curtainsTarget) > 0.01;
  setText('dCurtains', curtainsMoving ? (room.curtainsTarget ? 'Opening…' : 'Closing…') : room.curtains > 0.5 ? 'Open' : 'Closed');
  setOn('dCurtains', room.curtainsTarget > 0);

  const rm = state.remote;
  setPill('dRemoteState', remoteText(rm).replace('🌐 Real house: ', ''),
    rm.status === 'connected' ? 'g' : rm.status === 'error' ? 'r' : rm.enabled ? 'y' : '');
  setText('dRemoteUrl', rm.url || '—');
  if (document.activeElement !== $('dRemotePrefix')) $('dRemotePrefix').value = rm.prefix || '';
  $('dRemotePrefix').disabled = rm.enabled;
  setText('dRemoteBtn', rm.enabled ? 'Disconnect' : 'Connect');
  if (rm.enabled) {
    const parts = [rm.error || (rm.status === 'connected' ? `${rm.messages} message(s), last ${age(rm.lastAt)}` : 'connecting…'),
      `telemetry ${rm.lastTelemetryAt === null ? 'not received yet' : age(rm.lastTelemetryAt)}`];
    if (hasValue(room.ldrPct)) parts.push(`real LDR ${Math.round(room.ldrPct)} %`);
    setText('dRemoteInfo', parts.join(' · '));
  }

  setSegment('dGardenMode', cfg.gardenAuto ? 'auto' : 'manual');
  setRange('dMoistThr', cfg.moistureThreshold);
  setRange('dMoistHyst', cfg.moistureHysteresis);
  setText('dMoistCloseV', String(cfg.moistureThreshold + cfg.moistureHysteresis));
  setPill('dValveState', garden.valve ? 'OPEN' : 'closed', garden.valve ? 'b' : '');
  setText('dValve', garden.valve ? '🚰 Close valve' : '🚰 Open valve');
  $('dValve').disabled = cfg.gardenAuto;
  $('dValve').title = cfg.gardenAuto ? 'Switch irrigation to Manual first' : '';
  setOn('dRain', state.weather.rain > 0);

  setPill('dBlindsState', blindsText(garage), Math.abs(garage.blinds - garage.target) > 0.01 ? 'y' : garage.blinds > 0.02 ? 'b' : '');
  setRange('dBlindsPos', Math.round(garage.target * 100));
  setText('dAutoBlinds', cfg.autoBlinds ? 'ON' : 'OFF'); setOn('dAutoBlinds', cfg.autoBlinds);
  setRange('dAutoClose', cfg.blindsAutoCloseS);
}

export function renderDashboard(windowS, firstT) {
  const t1 = state.t, t0 = windowS === 'all' ? Math.min(firstT, t1) : t1 - windowS;
  setText('clock', `Sim time ${fmtTime(state.t)}${state.paused ? ' ⏸' : ''} · ${state.speed}×`);
  renderKpis(t0);
  renderSensorTable(t0);
  renderActivity(t0, t1);
  renderTraffic(t1);
  renderControls();
}
