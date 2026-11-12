// ============================================================================
// ESP32 node — Group 4 (Smart Garden), actuator side.
// Actuator: solenoid valve (listens to home/garden/valve/cmd, reports
// home/garden/valve/state). The soil-moisture probe is a real sensor that
// publishes home/garden/soil itself: nothing here simulates moisture.
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish, subscribe } from '../cloud/iotCore.js';
import { TOPICS } from '../config.js';

const g = state.garden;

export const gardenNode = {
  init() {
    subscribe(TOPICS.VALVE_CMD, p => gardenNode.setValve(p.valve === 'open', 'cmd'), 'device:solenoid-valve');
    // report the initial valve position once (like a retained "boot" message)
    publish(TOPICS.VALVE_STATE, { valve: g.valve ? 'open' : 'closed', source: 'boot' });
  },

  /** source: 'manual' (UI) or 'cmd' (Lambda command) */
  setValve(open, source = 'manual') {
    if (g.valve === open) return;
    g.valve = open;
    publish(TOPICS.VALVE_STATE, { valve: open ? 'open' : 'closed', source });
    changed();
  },
};
