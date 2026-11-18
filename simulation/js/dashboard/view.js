// ============================================================================
// Renders the dashboard from the mirrored state / Timestream: needle dials,
// percentage rings, status cards, control-centre tiles, sliders, sensor
// summary and MQTT traffic. Read-only: controls.js sends the actions.
// ============================================================================
import { state, hasValue, lampLevel, currentFace } from '../core/state.js';
import { fmtTime, escapeHtml } from '../core/format.js';
import { $, setText, setPill } from '../ui/dom.js';
import { hvacText, blindsText, remoteText } from '../ui/describe.js';
import { link } from './link.js';
import { links, linkLabel } from '../net/links.js';
import { summary } from './stats.js';
import { createGauge, createRing } from './widgets.js';

const COLORS = { cold: '#5aa9e6', ok: '#4cc38a', warm: '#f2a65a', hot: '#f06a6a', dry: '#e3b341', wet: '#4fc3f7', dim: '#5c6b7f', light: '#ffd54f' };

const age = t => (t === null || t === undefined ? '—' : `${Math.max(0, state.t - t)} s ago`);
const num = (v, d = 1) => (hasValue(v) ? (d ? v.toFixed(d) : String(Math.round(v))) : '—');
const cap = s => s.replace(/^\w/, c => c.toUpperCase());
// Shared status texts still carry emoji for the 3D view; the dashboard uses icons.
const clean = s => s.replace(/[^\x20-\x7E·]/g, '').replace(/\s+/g, ' ').trim();

const ACCESS_ICONS = { idle: 'i-camera', ok: 'i-smile', denied: 'i-block', person: 'i-user' };
function setAccessIcon(kind) {
  const el = $('accessIc');
  if (el.dataset.icon === kind) return;
  el.dataset.icon = kind;
  el.innerHTML = `<svg class="ic" aria-hidden="true"><use href="#${ACCESS_ICONS[kind] || 'i-camera'}"/></svg>`;
}

// ---------------- widgets (built once) ----------------
let w = null;
function widgets() {
  if (w) return w;
  w = {
    temp: createGauge($('gTemp'), { min: 0, max: 40, unit: '°C', decimals: 1 }),
    hum: createGauge($('gHum'), { min: 0, max: 100, unit: '%' }),
    lux: createGauge($('gLux'), { min: 0, max: 800, unit: ' lx' }),
    soil: createRing($('rSoil')), lamp: createRing($('rLamp')), blinds: createRing($('rBlinds')), curtains: createRing($('rCurtains')),
    lampCtl: createRing($('rLampCtl')), soilCtl: createRing($('rSoilCtl')), blindsCtl: createRing($('rBlindsCtl')),
  };
  return w;
}

function statusCard(id, big, sub, kind) {
  const el = $(id);
  el.className = `card status-card ${kind}`;
  const b = el.querySelector('.s-big'), c = el.querySelector('.r-caption');
  if (b.textContent !== big) b.textContent = big;
  if (c.textContent !== sub) c.textContent = sub;
}

function renderOverview(t0) {
  const W = widgets();
  const { env, room, garden, garage, hvac, security: sec, settings: cfg } = state;
  const tS = summary('temperature', t0), lS = summary('lux', t0);
  const WAIT = 'Waiting for the sensor…';

  // temperature dial: its colour zones follow the thermostat and alert settings
  const t = env.temp;
  const tWord = t > cfg.tempHighC ? 'Too hot' : t < cfg.tempLowC ? 'Too cold'
    : t < cfg.heatOnBelowC ? 'Chilly' : t > cfg.acOnAboveC ? 'Warm' : 'Comfortable';
  W.temp(t, [
    { to: cfg.tempLowC, color: COLORS.cold }, { to: cfg.heatOnBelowC, color: '#7cc0ee' },
    { to: cfg.acOnAboveC, color: COLORS.ok }, { to: cfg.tempHighC, color: COLORS.warm }, { to: 40, color: COLORS.hot },
  ], hasValue(t) ? `${tWord}${tS.n > 1 ? ` · low ${num(tS.min)}° · high ${num(tS.max)}°` : ''}` : WAIT);

  const h = env.hum;
  W.hum(h, [{ to: 30, color: COLORS.dry }, { to: cfg.humidityHighPct, color: COLORS.ok }, { to: 100, color: COLORS.wet }],
    !hasValue(h) ? WAIT : h > cfg.humidityHighPct ? 'Too humid' : h < 30 ? 'Dry air' : 'Pleasant');

  const lx = room.lux;
  const rawText = hasValue(room.lightRaw) ? ` · raw ${Math.round(room.lightRaw)}` : '';
  W.lux(lx, [{ to: 50, color: COLORS.dim }, { to: 150, color: '#b9a35a' }, { to: 800, color: COLORS.light }],
    !hasValue(lx) ? WAIT : `${lx < 10 ? 'Dark' : lx < 150 ? 'Dim' : 'Bright'} · average ${num(lS.avg, 0)} lx${rawText}`);

  const m = garden.moisture, dry = hasValue(m) && m < cfg.moistureThreshold;
  W.soil(hasValue(m) ? m : null, !hasValue(m) ? WAIT : garden.valve ? 'Watering now' : dry ? 'Dry · watering soon' : 'Moist enough',
    dry ? COLORS.dry : COLORS.wet);
  const ldrText = hasValue(room.ldrPct) ? ` · LDR ${Math.round(room.ldrPct)} %` : '';
  W.lamp(Math.round(lampLevel(state) * 100), room.light ? (room.lampMode === 'auto' ? `On · automatic${ldrText}` : 'On') : 'Off', COLORS.light);
  W.blinds(Math.round(garage.blinds * 100), cap(blindsText(garage).toLowerCase()), '#6ea8fe');
  const curtainsMoving = Math.abs(room.curtains - room.curtainsTarget) > 0.01;
  W.curtains(Math.round(room.curtains * 100), curtainsMoving ? (room.curtainsTarget ? 'Opening…' : 'Closing…') : room.curtains > 0.5 ? 'Open' : 'Closed', '#9b8cf2');

  statusCard('sHvac', hvac.mode === 'heat' ? 'Heating' : hvac.mode === 'cool' ? 'Cooling' : 'Resting',
    hvac.override ? `You asked: ${hvac.override.reason.replace('_', ' ')} · ${Math.max(0, hvac.override.until - state.t)} s left`
      : cfg.thermostatAuto ? `Auto · heats below ${cfg.heatOnBelowC}°, cools above ${cfg.acOnAboveC}°` : 'Manual',
    hvac.mode === 'heat' ? 'o' : hvac.mode === 'cool' ? 'b' : '');
  statusCard('sSec', sec.alarm ? 'Intrusion!' : sec.armed ? 'Alarm on' : 'Alarm off',
    `Door ${sec.door ? 'open' : 'closed'} · window ${sec.window ? 'open' : 'closed'}${sec.motion ? ' · motion' : ''}`,
    sec.alarm ? 'r' : sec.armed || sec.motion ? 'y' : 'g');
}

function renderSensorTable(t0) {
  const rows = [
    ['Temperature', 'temperature', '°C', 1, state.env.updatedAt],
    ['Humidity', 'humidity', '%', 0, state.env.updatedAt],
    ['Light', 'lux', 'lx', 0, state.room.luxUpdatedAt],
    ['Garden soil', 'moisture', '%', 0, state.garden.updatedAt],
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

// ---------------- garage access by face ----------------
function renderAccess() {
  const a = state.access, last = a.last, el = $('accessBanner');
  const ago = last ? Math.max(0, state.t - last.at) : null;
  let kind = 'idle', icon = 'idle', title = 'Garage access', sub;
  if (last && ago < 60) {
    kind = last.allowed ? 'ok' : 'denied';
    icon = last.allowed ? 'ok' : 'denied';
    title = last.allowed ? `${last.name} — welcome` : `${last.name} — access denied`;
    sub = `${cap(last.action)} · ${Math.round(Math.max(0, last.similarity) * 100)} % match · ${ago} s ago`;
  } else if (!state.settings.faceAccess) {
    sub = 'Face check is off: anyone can open the garage blinds.';
  } else if (currentFace()) {
    const f = currentFace();
    icon = f.allowed ? 'ok' : 'person';
    title = `Sees ${f.name}`;
    sub = f.allowed ? 'Allowed: the garage blinds open for you.' : `${f.known ? 'Not allowed' : 'Unknown'}: the garage blinds stay closed.`;
  } else {
    sub = { watching: 'Watching: the garage blinds open by themselves for an allowed face.',
      starting: 'FaceCam is running but its camera is not connected yet…',
      unavailable: location.protocol === 'https:'
        ? 'Camera bridge not reachable: run start.bat on this computer and allow "local network access" in Chrome/Edge (Safari is not supported).'
        : 'Camera bridge not reachable: start start.bat on this computer.',
      off: 'FaceCam is not running: start it (run.bat) so faces can open the blinds.' }[a.watching] || '';
  }
  if (el.dataset.kind !== kind) el.dataset.kind = kind;
  setAccessIcon(icon);
  setText('accessTitle', title);
  setText('accessSub', sub);
}

// ---------------- controls ----------------
/** Put a setting into its slider (skipped while the user drags it). */
function setRange(id, value, label = value) {
  const el = $(id);
  if (document.activeElement !== el && el.dataset.dragging !== '1') el.value = String(value);
  setText(id + 'V', String(label));
}
function setSegment(id, value) {
  $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === value));
}
/** Control-centre tile: filled when on, its state written inside. */
function cc(id, on, text) {
  const el = $(id);
  el.classList.toggle('on', !!on);
  el.setAttribute('aria-pressed', on ? 'true' : 'false');
  const st = document.getElementById(id + 'St');
  if (st && st.textContent !== text) st.textContent = text;
}

function renderControls() {
  const W = widgets();
  const { settings: cfg, hvac, garden, garage, security: sec, room, env } = state;

  // quick tiles
  cc('dLight', room.light, room.light ? `on · ${Math.round(lampLevel(state) * 100)} %` : 'off');
  const curtainsMoving = Math.abs(room.curtains - room.curtainsTarget) > 0.01;
  cc('dCurtains', room.curtainsTarget > 0, curtainsMoving ? (room.curtainsTarget ? 'opening…' : 'closing…') : room.curtains > 0.5 ? 'open' : 'closed');
  cc('dArm', sec.armed, sec.alarm ? 'intrusion!' : sec.armed ? 'on' : 'off');
  $('dArm').classList.toggle('alert', sec.alarm);
  cc('dAlarm', sec.alarm, sec.alarm ? 'ringing' : 'silent');
  $('dAlarm').classList.toggle('alert', sec.alarm);
  cc('dDoor', sec.door, sec.door ? 'open' : 'closed');
  cc('dWindow', sec.window, sec.window ? 'open' : 'closed');
  cc('dValve', garden.valve, garden.valve ? 'watering' : cfg.gardenAuto ? 'off · auto' : 'off');
  $('dValve').disabled = cfg.gardenAuto;
  $('dValve').title = cfg.gardenAuto ? 'Turn Auto watering off to use the sprinkler yourself' : '';
  cc('dThermoAuto', cfg.thermostatAuto, cfg.thermostatAuto ? 'on' : 'off');
  cc('dAutoWater', cfg.gardenAuto, cfg.gardenAuto ? 'on' : 'off');
  cc('dAutoBlinds', cfg.autoBlinds, cfg.autoBlinds ? 'on' : 'off');
  cc('dFaceAccess', cfg.faceAccess, cfg.faceAccess ? 'allowed faces only' : 'off');

  // garage: exactly the same toggle as the 3D home page tile
  const garagePct = Math.round(garage.blinds * 100);
  const garageMoving = Math.abs(garage.blinds - garage.target) > 0.01;
  const garageOpen = garage.target > 0;
  setText('dGarageState', garageMoving
    ? (garage.target > garage.blinds ? 'opening…' : 'closing…')
    : garagePct >= 100 ? 'open' : garagePct <= 0 ? 'closed' : `${garagePct} % open`);
  setText('dGarageLabel', garageMoving
    ? (garage.target > garage.blinds ? 'Opening…' : 'Closing…')
    : garageOpen ? 'Close garage' : 'Open garage');
  $('dGarage').classList.toggle('is-open', garageOpen);
  $('dGarage').setAttribute('aria-pressed', garageOpen ? 'true' : 'false');
  renderAccess();
  cc('dRain', state.weather.rain > 0, state.weather.rain > 0 ? `raining · ${state.weather.rain} s` : 'dry');

  // heating & cooling
  setPill('dHvacState', clean(hvacText(state)), hvac.mode === 'heat' ? 'r' : hvac.mode === 'cool' ? 'b' : '');
  setText('dOverride', hvac.override
    ? `Your request: ${hvac.override.reason.replace('_', ' ')} · ${Math.max(0, hvac.override.until - state.t)} s left`
    : cfg.thermostatAuto ? 'Following your temperatures' : 'Manual: stays as you set it');
  setSegment('dHvacMode', hvac.override || !cfg.thermostatAuto ? hvac.mode : '');
  $('dResume').disabled = !hvac.override;
  setRange('dHeatOn', cfg.heatOnBelowC);
  setRange('dHeatOff', cfg.heatOffAtC);
  setRange('dAcOn', cfg.acOnAboveC);
  setRange('dAcOff', cfg.acOffAtC);

  // lamp
  W.lampCtl(Math.round(lampLevel(state) * 100), room.light ? (room.lampMode === 'auto' ? 'automatic' : 'on') : 'off', COLORS.light);
  setSegment('dLampMode', room.lampMode);
  setRange('dBrightness', room.brightness);
  $('dBrightness').disabled = room.lampMode === 'auto';

  // garden
  const m = garden.moisture;
  W.soilCtl(hasValue(m) ? m : null, garden.valve ? 'watering' : 'soil moisture', hasValue(m) && m < cfg.moistureThreshold ? COLORS.dry : COLORS.wet);
  setRange('dMoistThr', cfg.moistureThreshold);
  setRange('dMoistHyst', cfg.moistureHysteresis);
  const closeAt = cfg.moistureThreshold + cfg.moistureHysteresis;
  setText('dMoistCloseV', String(closeAt));
  setText('dMoistThrV2', String(cfg.moistureThreshold));
  setText('dMoistCloseV2', String(closeAt));

  // garage blinds
  W.blindsCtl(Math.round(garage.blinds * 100), 'open', '#6ea8fe');
  setRange('dBlindsPos', Math.round(garage.target * 100));
  setRange('dAutoClose', cfg.blindsAutoCloseS);

  // alerts
  setRange('dAlertHot', cfg.tempHighC);
  setRange('dAlertCold', cfg.tempLowC);
  setRange('dAlertHum', cfg.humidityHighPct);
  const hasT = hasValue(env.temp), hasH = hasValue(env.hum);
  const issues = [hasT && env.temp > cfg.tempHighC && 'Too hot', hasT && env.temp < cfg.tempLowC && 'Too cold',
    hasH && env.hum > cfg.humidityHighPct && 'Too humid'].filter(Boolean);
  if (!hasT && !hasH) setPill('dEnvState', 'Waiting for the sensor…');
  else setPill('dEnvState', issues.length ? issues.join(' · ') : 'All comfortable', issues.length ? 'r' : 'g');

  // real house
  const rm = state.remote;
  setPill('dRemoteState', clean(remoteText(rm).replace('Real house: ', '')).replace(/^off$/, 'not connected'),
    rm.status === 'connected' ? 'g' : rm.status === 'error' ? 'r' : rm.enabled ? 'y' : '');
  setText('dRemoteTag', linkLabel(links.brokerUrl));
  setText('dRemoteUrl', rm.url || links.brokerUrl || '—');
  if (!$('dBrokerUrl').dataset.dirty) $('dBrokerUrl').value = links.brokerUrl || '';
  if (!$('dApiUrl').dataset.dirty) $('dApiUrl').value = links.apiUrl || '';
  if (document.activeElement !== $('dRemotePrefix')) $('dRemotePrefix').value = rm.prefix || '';
  $('dRemotePrefix').disabled = rm.enabled;
  setText('dRemoteBtn', rm.enabled ? 'Disconnect' : 'Connect');
  if (rm.enabled) {
    const parts = [rm.error || (rm.status === 'connected' ? `${rm.messages} message(s), last ${age(rm.lastAt)}` : 'connecting…'),
      `telemetry ${rm.lastTelemetryAt === null ? 'not received yet' : age(rm.lastTelemetryAt)}`];
    if (hasValue(room.ldrPct)) parts.push(`real LDR ${Math.round(room.ldrPct)} %`);
    setText('dRemoteInfo', parts.join(' · '));
  }
}

export function renderDashboard(windowS, firstT) {
  const t1 = state.t, t0 = windowS === 'all' ? Math.min(firstT, t1) : t1 - windowS;
  setText('clock', `Sim time ${fmtTime(state.t)}${state.paused ? ' ⏸' : ''} · ${state.speed}×`);
  renderOverview(t0);
  renderSensorTable(t0);
  renderTraffic(t1);
  renderControls();
}
