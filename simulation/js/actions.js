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

/** A user move of the garage blinds; refuses to open them while Face access is on. */
function moveBlinds(target) {
  if (state.settings.faceAccess && target > state.garage.target) {
    bus.emit('toast', { title: 'Face access is on', sub: 'Only an allowed face opens the garage. Turn Face access off to open the blinds yourself.', kind: 'info' });
    changed();                                  // so a dashboard slider snaps back to the real position
    return;
  }
  garageNode.setBlinds(target);
}

/** The user's comfort request goes over MQTT like it would from the phone app. */
const comfort = payload => publish(TOPICS.COMFORT, { ...payload, from: 'app' });

export const actions = {
  // ---- Group 1: security ----
  toggleArmed: () => securityNode.setArmed(!state.security.armed),
  toggleDoor: () => securityNode.setDoor(!state.security.door),
  toggleWindow: () => securityNode.setWindow(!state.security.window),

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
  toggleThermostatAuto: () => actions.setThermostatAuto(!state.settings.thermostatAuto),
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
  toggleGardenAuto: () => actions.setGardenAuto(!state.settings.gardenAuto),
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
  // While Face access is on, the user cannot raise the blinds by hand (3D click, panel,
  // dashboard): only an allowed face opens them (accessLambda). Closing/lowering always works.
  toggleBlinds: () => moveBlinds(state.garage.target > 0 ? 0 : 1),
  setBlindsPosition: pct => moveBlinds(pct / 100),
  toggleFaceAccess() { state.settings.faceAccess = !state.settings.faceAccess; changed(); },
  toggleAutoBlinds() { state.settings.autoBlinds = !state.settings.autoBlinds; changed(); },
  setBlindsAutoClose(s) { state.settings.blindsAutoCloseS = s; changed(); },

  // ---- real house on HiveMQ ----
  setRemote: (on, prefix) => setRemoteEnabled(on, prefix),
  toggleRemote: () => setRemoteEnabled(!state.remote.enabled),

  // ---- simulation ----
  setNight(night) { state.night = night; changed(); },
  setSpeed,
  togglePause: () => setPaused(!state.paused),
};
