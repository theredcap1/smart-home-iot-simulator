// ============================================================================
// ESP32 node — motorised curtains on the living-room window.
//   listens  home/room/curtains/cmd    {"curtains": "open" | "close"}
//   reports  home/room/curtains/state  {"curtains": "opening" | "closing", "source"}
// source: 'manual' (click / button), 'cmd' (MQTT), 'remote' (real house on HiveMQ).
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish, subscribe } from '../cloud/iotCore.js';
import { TOPICS } from '../config.js';

const r = state.room;
const MOTOR_SPEED = 0.5;   // fraction of full travel per simulated second

export const curtainNode = {
  init() {
    subscribe(TOPICS.CURTAINS_CMD, p => {
      if (p.curtains === 'open' || p.curtains === 'close') curtainNode.setCurtains(p.curtains === 'open', 'cmd');
    }, 'device:curtain-motor');
  },

  setCurtains(open, source = 'manual') {
    const target = open ? 1 : 0;
    if (r.curtainsTarget === target) return;
    r.curtainsTarget = target;
    publish(TOPICS.CURTAINS_STATE, { curtains: open ? 'opening' : 'closing', source });
    changed();
  },

  update(dt) {
    const d = r.curtainsTarget - r.curtains;
    if (Math.abs(d) > 0.001) r.curtains += Math.sign(d) * Math.min(Math.abs(d), MOTOR_SPEED * dt);
  },
};
