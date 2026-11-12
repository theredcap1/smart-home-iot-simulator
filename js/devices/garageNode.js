// ============================================================================
// ESP32 node — Garage curtain motor (listens to home/garage/curtain/cmd,
// reports home/garage/curtain/state). The motion detector of the garage
// lives in securityNode (Group 1 PIR).
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish, subscribe } from '../cloud/iotCore.js';
import { TOPICS } from '../config.js';

const g = state.garage;
const MOTOR_SPEED = 0.35; // fraction of full travel per simulated second

export const garageNode = {
  init() {
    subscribe(TOPICS.CURTAIN_CMD, p => garageNode.setCurtain(p.curtain === 'open', 'cmd'), 'device:curtain-motor');
  },

  /** source: 'manual' (UI / click) or 'cmd' (Lambda command) */
  setCurtain(open, source = 'manual') {
    const target = open ? 1 : 0;
    if (g.target === target) return;
    g.target = target;
    publish(TOPICS.CURTAIN_STATE, { curtain: open ? 'opening' : 'closing', source });
    changed();
  },

  /** Motor movement, called every physics step. */
  update(dt) {
    const d = g.target - g.curtain;
    if (Math.abs(d) > 0.001) g.curtain += Math.sign(d) * Math.min(Math.abs(d), MOTOR_SPEED * dt);
  },

  isMoving: () => Math.abs(g.curtain - g.target) > 0.01,
};
