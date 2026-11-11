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
import { outsideTemp } from './devices/environmentNode.js';
import { SEASONS } from './config.js';
import {
  residentInside, residentBusy, visitorBusy, sendResidentIn, sendResidentOut, sendVisitor,
} from './world/people.js';

const { securityNode, lightNode, gardenNode, garageNode } = devices;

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

  // ---- Group 3: environment ----
  setSeason(season) {
    if (!SEASONS[season] || state.season === season) return;
    state.season = season;
    bus.emit('toast', { title: `Season: ${SEASONS[season].label}`, sub: `Outside ${outsideTemp()} °C — the room will follow slowly`, kind: 'info' });
    changed();
  },
  setTempHigh(c) { state.settings.tempHighC = c; environmentLambda.resetAlerts({}, { quiet: true }); changed(); },
  setTempLow(c) { state.settings.tempLowC = c; environmentLambda.resetAlerts({}, { quiet: true }); changed(); },
  setHumidityHigh(pct) { state.settings.humidityHighPct = pct; environmentLambda.resetAlerts({}, { quiet: true }); changed(); },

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
