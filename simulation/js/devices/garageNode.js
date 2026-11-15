// ============================================================================
// ESP32 node — garage electric blinds (motorised venetian blinds across the
// garage opening). DC gear motor through a DRV8833 / L298N (GPIO 16 / 17).
//   listens  home/garage/blinds/cmd    {"blinds": "open" | "close"}  or  {"position": 0–100}
//   reports  home/garage/blinds/state  {"blinds": "opening" | "closing", "position", "target", "source"}
//            when the motor starts, and {"blinds": "open" | "closed" | "partial", "position", "source"}
//            when it stops. position = % open (0 = closed, slats shut).
// The motion detector of the garage lives in securityNode (Group 1 PIR).
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish, subscribe } from '../cloud/iotCore.js';
import { createLogger } from '../core/logger.js';
import { TOPICS } from '../config.js';

const log = createLogger('device:blinds');
const g = state.garage;
const MOTOR_SPEED = 0.3;   // fraction of full travel per simulated second
let moving = false, lastSource = 'boot';

const pct = v => Math.round(v * 100);
const clamp01 = v => Math.max(0, Math.min(1, v));

export const garageNode = {
  init() {
    subscribe(TOPICS.BLINDS_CMD, p => {
      const source = p.source === 'face' ? 'face' : 'cmd';
      if (typeof p.position === 'number' && Number.isFinite(p.position)) garageNode.setBlinds(p.position / 100, source);
      else if (p.blinds === 'open' || p.blinds === 'close') garageNode.setBlinds(p.blinds === 'open' ? 1 : 0, source);
      else log.warn('ignored blinds command', p);
    }, 'device:blinds-motor');
  },

  /** target: 0 = closed … 1 = fully open. source: 'manual' (UI / click), 'cmd' (Lambda / MQTT), 'face' (face access). */
  setBlinds(target, source = 'manual') {
    target = clamp01(target);
    if (Math.abs(g.target - target) < 0.005) return;
    g.target = target;
    lastSource = source;
    moving = true;
    publish(TOPICS.BLINDS_STATE, {
      blinds: target > g.blinds ? 'opening' : 'closing', position: pct(g.blinds), target: pct(target), source,
    });
    changed();
  },

  /** Motor movement, called every physics step. Reports once when it stops. */
  update(dt) {
    const d = g.target - g.blinds;
    if (Math.abs(d) > 0.001) {
      g.blinds += Math.sign(d) * Math.min(Math.abs(d), MOTOR_SPEED * dt);
      return;
    }
    if (!moving) return;
    moving = false;
    g.blinds = g.target;
    const position = pct(g.blinds);
    publish(TOPICS.BLINDS_STATE, {
      blinds: position >= 100 ? 'open' : position <= 0 ? 'closed' : 'partial', position, source: lastSource,
    });
    changed();
  },

  isMoving: () => Math.abs(g.blinds - g.target) > 0.01,
};
