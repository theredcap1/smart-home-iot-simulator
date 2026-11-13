// ============================================================================
// User actions. The ONLY entry point for anything the user does, whether it
// comes from a panel button or a click on a 3D object. Easy to call from the
// console too: app.actions.toggleDoor()
// ============================================================================
import { state, changed } from './core/state.js';
import { bus } from './core/bus.js';
import { setSpeed, setPaused } from './core/clock.js';
import { devices } from './devices/index.js';
import { environmentLambda } from './cloud/lambdas/environmentLambda.js';
import { thermostatLambda } from './cloud/lambdas/thermostatLambda.js';
import { publish } from './cloud/iotCore.js';
import { TOPICS } from './config.js';
import { startRain } from './world/weather.js';
import { setSoil } from './world/soil.js';
import { setRemoteEnabled } from './net/hivemq.js';
import {
  residentInside, residentBusy, visitorBusy, sendResidentIn, sendResidentOut, sendVisitor,
} from './world/people.js';

const { securityNode, lightNode, gardenNode, garageNode, soilNode, curtainNode } = devices;

// Thermostat limits, coldest first; each stays at least 1 °C above the previous one
const THERMO_ORDER = ['heatOnBelowC', 'heatOffAtC', 'acOffAtC', 'acOnAboveC'];
function setThermostatLimit(key, value) {
  const s = state.settings, i = THERMO_ORDER.indexOf(key);
  s[key] = value;
  for (let j = i + 1; j < THERMO_ORDER.length; j++) s[THERMO_ORDER[j]] = Math.max(s[THERMO_ORDER[j]], s[THERMO_ORDER[j - 1]] + 1);
  for (let j = i - 1; j >= 0; j--) s[THERMO_ORDER[j]] = Math.min(s[THERMO_ORDER[j]], s[THERMO_ORDER[j + 1]] - 1);
  changed();
  thermostatLambda.reevaluate({}, { quiet: true });
}

/** The user's comfort request goes over MQTT like it would from the phone app. */
const comfort = payload => publish(TOPICS.COMFORT, { ...payload, from: 'app' });

/** Open the door for someone walking through, close it again unless the alarm is armed. */
function passThroughDoor() {
  if (state.security.door) return;
  securityNode.setDoor(true);
  if (!state.security.armed) setTimeout(() => securityNode.setDoor(false), 4500 / state.speed);
}

export const actions = {
  // ---- Group 1: security ----
  toggleArmed: () => securityNode.setArmed(!state.security.armed),
  toggleDoor: () => securityNode.setDoor(!state.security.door),
  toggleWindow: () => securityNode.setWindow(!state.security.window),
  personEnter() {
    if (residentInside() || residentBusy()) return;
    passThroughDoor();
    sendResidentIn();
  },
  personLeave() {
    if (!residentInside() || residentBusy()) return;
    passThroughDoor();
    sendResidentOut();
  },

  // ---- living-room light ----
  toggleLight: () => lightNode.setLight(!state.room.light),
  setLampMode: mode => lightNode.setMode(mode),
  setLampBrightness: pct => lightNode.setBrightness(pct),
  toggleCurtains: () => curtainNode.setCurtains(state.room.curtainsTarget === 0),

  // ---- Group 3: environment (alert limits; the values themselves come over MQTT) ----
  setTempHigh(c) { state.settings.tempHighC = c; environmentLambda.resetAlerts({}, { quiet: true }); changed(); },
  setTempLow(c) { state.settings.tempLowC = c; environmentLambda.resetAlerts({}, { quiet: true }); changed(); },
  setHumidityHigh(pct) { state.settings.humidityHighPct = pct; environmentLambda.resetAlerts({}, { quiet: true }); changed(); },

  // ---- climate control: radiators + air conditioning ----
  tooHot: () => comfort({ request: 'too_hot' }),        // → AC on
  tooCold: () => comfort({ request: 'too_cold' }),      // → radiators on
  setHvacMode: mode => comfort({ request: 'mode', mode }),
  resumeThermostat: () => comfort({ request: 'auto' }),
  /** 3D click on a radiator / the AC unit: switch that appliance on, or off if it is running. */
  toggleHeating: () => comfort({ request: 'mode', mode: state.hvac.mode === 'heat' ? 'off' : 'heat' }),
  toggleCooling: () => comfort({ request: 'mode', mode: state.hvac.mode === 'cool' ? 'off' : 'cool' }),
  setThermostatAuto(auto) {
    state.settings.thermostatAuto = auto;
    state.hvac.override = null;
    changed();
    thermostatLambda.reevaluate({}, { quiet: true });
  },
  setHeatOnBelow: c => setThermostatLimit('heatOnBelowC', c),
  setHeatOffAt: c => setThermostatLimit('heatOffAtC', c),
  setAcOnAbove: c => setThermostatLimit('acOnAboveC', c),
  setAcOffAt: c => setThermostatLimit('acOffAtC', c),

  // ---- Group 4: garden ----
  toggleValve() {
    if (state.settings.gardenAuto) {
      bus.emit('toast', { title: 'Garden is in Auto mode', sub: 'Switch to Manual to control the valve yourself', kind: 'info' });
      return;
    }
    gardenNode.setValve(!state.garden.valve);
  },
  setGardenAuto(auto) { state.settings.gardenAuto = auto; changed(); },
  setMoistureThreshold(pct) { state.settings.moistureThreshold = pct; changed(); },
  setMoistureHysteresis(pct) { state.settings.moistureHysteresis = pct; changed(); },
  rain: () => startRain(15),   // also wets the simulated soil
  /** 3D garden control: set the simulated soil; `report` = the probe publishes at once. */
  setSoilMoisture(pct, report = true) {
    setSoil(pct);
    if (report) soilNode.tick(state.t, true);
  },
  adjustSoil: delta => actions.setSoilMoisture(state.garden.actual + delta),
  /** Click on the soil bed / probe in 3D: the UI opens the soil control. */
  openSoilControl: () => bus.emit('ui:soil'),

  // ---- Garage ----
  toggleBlinds: () => garageNode.setBlinds(state.garage.target > 0 ? 0 : 1),
  setBlindsPosition: pct => garageNode.setBlinds(pct / 100),
  toggleAutoBlinds() { state.settings.autoBlinds = !state.settings.autoBlinds; changed(); },
  setBlindsAutoClose(s) { state.settings.blindsAutoCloseS = s; changed(); },
  visitorArrives() { if (!visitorBusy()) sendVisitor(6); },

  // ---- real house on HiveMQ ----
  setRemote: (on, prefix) => setRemoteEnabled(on, prefix),
  toggleRemote: () => setRemoteEnabled(!state.remote.enabled),

  // ---- simulation ----
  setNight(night) { state.night = night; changed(); },
  setSpeed,
  togglePause: () => setPaused(!state.paused),
};
