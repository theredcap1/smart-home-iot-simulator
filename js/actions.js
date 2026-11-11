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
import {
  residentInside, residentBusy, visitorBusy, sendResidentIn, sendResidentOut, sendVisitor,
} from './world/people.js';

const { securityNode, energyNode, environmentNode, gardenNode, garageNode } = devices;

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

  // ---- Group 2: energy ----
  toggleLight: () => energyNode.setLight(!state.energy.light),
  toggleAc: () => energyNode.setAc(!state.energy.ac),
  setInactivity(seconds) { state.settings.inactivityS = seconds; changed(); },
  toggleAutoLightOn() { state.settings.autoLightOn = !state.settings.autoLightOn; changed(); },

  // ---- Group 3: environment ----
  toggleSmoke: () => environmentNode.setSmokeSource(!state.env.smokeSource),
  clearAir() { environmentNode.setSmokeSource(false); securityNode.setWindow(true); },
  toggleHeatWave: () => environmentNode.setHeatWave(!state.env.heatWave),
  setTempThreshold(c) {
    state.settings.tempThresholdC = c;
    environmentLambda.resetTemperatureAlert({}, { quiet: true });
    changed();
  },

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
  rain: () => gardenNode.startRain(15),

  // ---- Garage ----
  toggleShutter: () => garageNode.setShutter(state.garage.target === 0),
  toggleAutoShutter() { state.settings.autoShutter = !state.settings.autoShutter; changed(); },
  visitorArrives() { if (!visitorBusy()) sendVisitor(6); },

  // ---- simulation ----
  setNight(night) { state.night = night; changed(); },
  setSpeed,
  togglePause: () => setPaused(!state.paused),
};
