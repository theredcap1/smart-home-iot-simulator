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
import { accessLambda } from './cloud/lambdas/accessLambda.js';
import { publish } from './cloud/iotCore.js';
import { TOPICS } from './config.js';
import { startRain } from './world/weather.js';
import { setSoil } from './world/soil.js';
import { setRemoteEnabled } from './net/hivemq.js';
import { setHiveEnabled } from './net/hiveBridge.js';
import { sendDeviceCommand } from './net/deviceCommands.js';

const { securityNode, lightNode, gardenNode, garageNode, soilNode, curtainNode } = devices;

/** Ask the FaceAccess Lambda to open the garage blinds to `position` %: it opens only for an allowed face. */
function requestOpen(position, source) {
  const opened = accessLambda.onOpenRequest({ position, source });
  if (!opened) changed();            // denied: put the slider back where the blinds are
  return !!opened;
}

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

export const actions = {
  // ---- Group 1: security ----
  toggleArmed: () => {
    const armed = !state.security.armed;
    sendDeviceCommand('detector', armed, { action: 'toggleArmed' });
    return securityNode.setArmed(armed);
  },
  toggleDoor: () => securityNode.setDoor(!state.security.door),
  toggleWindow: () => securityNode.setWindow(!state.security.window),
  setAlarm: active => {
    sendDeviceCommand('alarm', active, { action: 'setAlarm' });
    return securityNode.setRemoteAlarm(active);
  },
  toggleAlarm: () => actions.setAlarm(!state.security.alarm),

  // ---- living-room light ----
  toggleLight: () => {
    const on = !state.room.light;
    sendDeviceCommand('main_light', on, { action: 'toggleLight' });
    return lightNode.setLight(on);
  },
  setLampMode: mode => {
    sendDeviceCommand('auto_light', mode === 'auto', { action: 'setLampMode' });
    return lightNode.setMode(mode);
  },
  setLampBrightness: pct => {
    sendDeviceCommand('brightness', pct, { action: 'setLampBrightness' });
    return lightNode.setBrightness(pct);
  },
  toggleCurtains: () => {
    const open = state.room.curtainsTarget === 0;
    sendDeviceCommand('curtains', open, { action: 'toggleCurtains' });
    return curtainNode.setCurtains(open);
  },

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
  // Closing is free; opening (even partly) goes through face recognition (FaceAccess Lambda).
  toggleBlinds: () => {
    const open = state.garage.target === 0;
    if (!open) {                       // closing is never gated
      sendDeviceCommand('garage', false, { action: 'toggleBlinds' });
      return garageNode.setBlinds(0);
    }
    // Check the face FIRST: publishing the HiveMQ command before the decision
    // would open the real ESP32, whose state then mirrors back into the 3D house.
    if (!requestOpen(100, 'click')) return false;
    sendDeviceCommand('garage', true, { action: 'toggleBlinds' });
    return true;
  },
  setBlindsPosition: pct => {
    const raise = pct / 100 > state.garage.target + 0.005;
    if (raise && !requestOpen(pct, 'dashboard')) return false;
    sendDeviceCommand('garage', pct > 0, { action: 'setBlindsPosition' });
    if (!raise) garageNode.setBlinds(pct / 100);
    return true;
  },
  toggleFaceAccess() { state.settings.faceAccess = !state.settings.faceAccess; changed(); },
  toggleAutoBlinds() { state.settings.autoBlinds = !state.settings.autoBlinds; changed(); },
  setBlindsAutoClose(s) { state.settings.blindsAutoCloseS = s; changed(); },

  // ---- real house: both bridges together (AWS IoT Core + HiveMQ) ----
  setRemote: on => { setRemoteEnabled(on); setHiveEnabled(on); },
  toggleRemote: () => actions.setRemote(!state.remote.enabled),

  // ---- simulation ----
  setNight(night) { state.night = night; changed(); },
  setSpeed,
  togglePause: () => setPaused(!state.paused),
};
