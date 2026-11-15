// ============================================================================
// ESP32 node — living-room lamp (relay + PWM dimmer). No automation here:
//   power        on / off
//   mode         'manual' = fixed brightness %, 'auto' = LED PWM set by the
//                real house's LDR controller (light/pwm, telemetry.led_pwm)
// Every change is reported on home/room/light/state
//   {"light": "on"|"off", "mode": "manual"|"auto", "brightness": 0–100}
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish, subscribe } from '../cloud/iotCore.js';
import { TOPICS } from '../config.js';

const r = state.room;
const report = () => publish(TOPICS.LIGHT_STATE, { light: r.light ? 'on' : 'off', mode: r.lampMode, brightness: r.brightness });

export const lightNode = {
  init() {
    // {"light": "on" | "off"} — e.g. the FaceAccess Lambda turns the LED lamp on for an allowed person
    subscribe(TOPICS.LIGHT_CMD, p => { if (p.light === 'on' || p.light === 'off') lightNode.setLight(p.light === 'on'); }, 'device:light-relay');
  },

  setLight(on) {
    if (r.light === on) return;
    r.light = on;
    report();
    changed();
  },

  setMode(mode) {
    if (!['manual', 'auto'].includes(mode) || r.lampMode === mode) return;
    r.lampMode = mode;
    report();
    changed();
  },

  setBrightness(pct) {
    pct = Math.round(Math.max(0, Math.min(100, pct)));
    if (!Number.isFinite(pct) || r.brightness === pct) return;
    r.brightness = pct;
    report();
    changed();
  },

  /** LED PWM chosen by the real controller in auto mode (not re-published: it is an input). */
  setPwm(pwm) {
    if (!Number.isFinite(pwm)) return;
    r.ledPwm = Math.max(0, Math.min(255, Math.round(pwm)));
    changed();
  },
};
