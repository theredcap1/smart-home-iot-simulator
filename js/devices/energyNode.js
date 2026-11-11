// ============================================================================
// ESP32 node — Group 2 (Energy Management)
// Actuator: relay of the ceiling light (listens to home/room/light/cmd)
// Sensors : power meters on the light, the air conditioner and the house
// Publishes power (W) every SIM.TELEMETRY_PERIOD_S seconds.
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish, subscribe } from '../cloud/iotCore.js';
import { TOPICS, SIM, POWER_W } from '../config.js';

const e = state.energy;

export const energyNode = {
  init() {
    subscribe(TOPICS.LIGHT_CMD, p => energyNode.setLight(p.light === 'on', 'cmd'), 'device:light-relay');
  },

  /** source: 'local' (wall switch / UI) or 'cmd' (command from the cloud) */
  setLight(on, source = 'local') {
    if (e.light === on) return;
    e.light = on;
    publish(TOPICS.LIGHT_STATE, { relay: on ? 'on' : 'off', source });
    changed();
  },

  setAc(on) {
    if (e.ac === on) return;
    e.ac = on;
    publish(TOPICS.AC_STATE, { ac: on ? 'on' : 'off' });
    changed();
  },

  tick(t) {
    const g = state.garage;
    const motorRunning = Math.abs(g.shutter - g.target) > 0.01;
    e.pLight = e.light ? POWER_W.light : 0;
    e.pAc = e.ac ? POWER_W.ac + Math.random() * 80 : 0;
    e.pTotal = e.pLight + e.pAc + POWER_W.base + Math.random() * 15
      + (state.garden.valve ? POWER_W.valve : 0)
      + (motorRunning ? POWER_W.shutterMotor : 0);
    e.kwh += e.pTotal / 1000 / 3600 * SIM.ENERGY_TIME_SCALE;

    if (t % SIM.TELEMETRY_PERIOD_S === 0) {
      publish(TOPICS.POWER, { light_w: e.pLight, ac_w: Math.round(e.pAc), total_w: Math.round(e.pTotal) });
    }
  },
};
