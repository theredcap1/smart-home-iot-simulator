// ============================================================================
// Renders the dashboard from the mirrored state / Timestream: KPI tiles,
// sensor summary, MQTT traffic, and the current value of every control.
// Read-only: controls.js sends the actions.
// ============================================================================
import { state, hasValue, lampLevel } from '../core/state.js';
import { fmtTime, escapeHtml } from '../core/format.js';
import { $, setText, setPill } from '../ui/dom.js';
import { hvacText, blindsText, remoteText } from '../ui/describe.js';
import { link } from './link.js';
import { summary } from './stats.js';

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
  const range = (s, d = 1) => (s.n ? `low ${num(s.min, d)} · high ${num(s.max, d)}` : '');
  const WAIT = 'Waiting for the sensor…';

  const hot = hasValue(env.temp) && env.temp > cfg.tempHighC, cold = hasValue(env.temp) && env.temp < cfg.tempLowC;
  kpi('kTemp', hasValue(env.temp) ? `${env.temp.toFixed(1)} °C` : '—',
    hasValue(env.temp) ? (hot ? 'Too hot · ' : cold ? 'Too cold · ' : '') + range(tS) : WAIT, hot ? 'r' : cold ? 'b' : '');
  kpi('kHum', hasValue(env.hum) ? `${Math.round(env.hum)} %` : '—',
    hasValue(env.hum) ? `${env.hum > cfg.humidityHighPct ? 'Too humid · ' : ''}average ${num(hS.avg, 0)} %` : WAIT,
    hasValue(env.hum) && env.hum > cfg.humidityHighPct ? 'y' : '');
  kpi('kLux', hasValue(room.lux) ? `${room.lux} lx` : '—',
    hasValue(room.lux) ? `${room.lux < 10 ? 'Dark' : room.lux < 150 ? 'Dim' : 'Bright'} · average ${num(lS.avg, 0)} lx` : WAIT);
  const dry = hasValue(garden.moisture) && garden.moisture < cfg.moistureThreshold;
  kpi('kSoil', hasValue(garden.moisture) ? `${Math.round(garden.moisture)} %` : '—',
    hasValue(garden.moisture) ? (garden.valve ? 'Watering now' : dry ? 'Dry · watering soon' : 'Moist enough') : WAIT,
    dry ? 'y' : garden.valve ? 'b' : '');
  kpi('kHvac', hvac.mode === 'heat' ? '🔥 Heating' : hvac.mode === 'cool' ? '❄ Cooling' : 'Off',
    hvac.override ? `You asked: ${hvac.override.reason.replace('_', ' ')} · ${Math.max(0, hvac.override.until - state.t)} s left`
      : cfg.thermostatAuto ? `Automatic · heats below ${cfg.heatOnBelowC}°, cools above ${cfg.acOnAboveC}°` : 'Manual',
    hvac.mode === 'heat' ? 'o' : hvac.mode === 'cool' ? 'b' : '');
  kpi('kSec', sec.alarm ? '🚨 Intrusion!' : sec.armed ? 'Alarm on' : 'Alarm off',
    `Door ${sec.door ? 'open' : 'closed'} · window ${sec.window ? 'open' : 'closed'}`,
    sec.alarm ? 'r' : sec.armed ? 'y' : 'g');
}

function renderSensorTable(t0) {
  const rows = [
    ['🌡 Temperature', 'temperature', '°C', 1, state.env.updatedAt],
    ['💧 Humidity', 'humidity', '%', 0, state.env.updatedAt],
    ['☀ Light', 'lux', 'lx', 0, state.room.luxUpdatedAt],
    ['🌱 Garden soil', 'moisture', '%', 0, state.garden.updatedAt],
  ];
  $('sensorTable').tBodies[0].innerHTML = rows.map(([name, m, unit, d, updated]) => {
    const s = summary(m, t0);
    const f = v => (v === null ? '—' : `${num(v, d)} ${unit}`);
    return `<tr><td>${name}</td><td>${f(s.last?.v ?? null)}</td><td>${f(s.min)}</td><td>${f(s.avg)}</td><td>${f(s.max)}</td>`
      + `<td>${s.n}</td><td class="muted">${age(s.last ? updated ?? s.last.t : null)}</td></tr>`;
  }).join('');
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
/** On/off switch + its small state text (`<id>St`). */
function setSwitch(id, on, text) {
  const el = $(id);
  el.classList.toggle('on', !!on);
  el.setAttribute('aria-checked', on ? 'true' : 'false');
  const st = document.getElementById(id + 'St');
  if (st && text !== undefined && st.textContent !== text) st.textContent = text;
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
    ? `Your request "${hvac.override.reason.replace('_', ' ')}" · ${Math.max(0, hvac.override.until - state.t)} s left`
    : cfg.thermostatAuto ? 'Following your thresholds' : 'Manual: stays as you set it');
  $('dResume').disabled = !hvac.override;

  setRange('dAlertHot', cfg.tempHighC);
  setRange('dAlertCold', cfg.tempLowC);
  setRange('dAlertHum', cfg.humidityHighPct);
  const hasT = hasValue(env.temp), hasH = hasValue(env.hum);
  const issues = [hasT && env.temp > cfg.tempHighC && 'Too hot', hasT && env.temp < cfg.tempLowC && 'Too cold',
    hasH && env.hum > cfg.humidityHighPct && 'Too humid'].filter(Boolean);
  if (!hasT && !hasH) setPill('dEnvState', 'Waiting for the sensor…');
  else setPill('dEnvState', issues.length ? issues.join(' · ') : 'Comfortable', issues.length ? 'r' : 'g');

  setSwitch('dArm', sec.armed, sec.alarm ? 'intrusion!' : sec.armed ? 'on' : 'off');
  setSwitch('dDoor', sec.door, sec.door ? 'open' : 'closed');
  setSwitch('dWindow', sec.window, sec.window ? 'open' : 'closed');
  setSwitch('dLight', room.light, room.light ? `on · ${Math.round(lampLevel(state) * 100)} %` : 'off');
  setSegment('dLampMode', room.lampMode);
  setRange('dBrightness', room.brightness);
  $('dBrightness').disabled = room.lampMode === 'auto';
  const curtainsMoving = Math.abs(room.curtains - room.curtainsTarget) > 0.01;
  setSwitch('dCurtains', room.curtainsTarget > 0,
    curtainsMoving ? (room.curtainsTarget ? 'opening…' : 'closing…') : room.curtains > 0.5 ? 'open' : 'closed');

  const rm = state.remote;
  setPill('dRemoteState', remoteText(rm).replace('🌐 Real house: ', '').replace(/^off$/, 'not connected'),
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
  setSwitch('dValve', garden.valve);
  setText('dValveState', `${garden.valve ? 'watering' : 'off'}${cfg.gardenAuto ? ' · automatic' : ''}`);
  $('dValve').disabled = cfg.gardenAuto;
  $('dValve').title = cfg.gardenAuto ? 'Switch watering to Manual to use it yourself' : '';
  $('dRain').classList.toggle('on', state.weather.rain > 0);

  setPill('dBlindsState', blindsText(garage), Math.abs(garage.blinds - garage.target) > 0.01 ? 'y' : garage.blinds > 0.02 ? 'b' : '');
  setRange('dBlindsPos', Math.round(garage.target * 100));
  setSwitch('dAutoBlinds', cfg.autoBlinds);
  setRange('dAutoClose', cfg.blindsAutoCloseS);
}

export function renderDashboard(windowS, firstT) {
  const t1 = state.t, t0 = windowS === 'all' ? Math.min(firstT, t1) : t1 - windowS;
  setText('clock', `Sim time ${fmtTime(state.t)}${state.paused ? ' ⏸' : ''} · ${state.speed}×`);
  renderKpis(t0);
  renderSensorTable(t0);
  renderTraffic(t1);
  renderControls();
}
