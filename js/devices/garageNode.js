// ============================================================================
// ESP32 node — Garage roller shutter motor (listens to home/garage/shutter/cmd).
// The motion detector of the garage lives in securityNode (Group 1 PIR).
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish, subscribe } from '../cloud/iotCore.js';
import { TOPICS } from '../config.js';

const g = state.garage;
const MOTOR_SPEED = 0.3; // fraction of full travel per simulated second

export const garageNode = {
  init() {
    subscribe(TOPICS.SHUTTER_CMD, p => garageNode.setShutter(p.shutter === 'open', 'cmd'), 'device:shutter-motor');
  },

  /** source: 'manual' (UI / click) or 'cmd' (Lambda command) */
  setShutter(open, source = 'manual') {
    const target = open ? 1 : 0;
    if (g.target === target) return;
    g.target = target;
    publish(TOPICS.SHUTTER_STATE, { shutter: open ? 'opening' : 'closing', source });
    changed();
  },

  /** Motor movement, called every physics step. */
  update(dt) {
    const d = g.target - g.shutter;
    if (Math.abs(d) > 0.001) g.shutter += Math.sign(d) * Math.min(Math.abs(d), MOTOR_SPEED * dt);
  },

  isMoving: () => Math.abs(g.shutter - g.target) > 0.01,
};
