// ============================================================================
// ESP32 node — Group 1 (Security & Surveillance)
// Door and window opening contacts and the alarm mode. Publishes door/window
// state, alarm mode and {"intrusion": true} when the system is armed and a
// contact opens. The PIR motion sensors (living room, garage) are real devices:
// their home/+/motion messages reach the shadow through the ShadowMotion rule.
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish } from '../cloud/iotCore.js';
import { createLogger } from '../core/logger.js';
import { TOPICS } from '../config.js';

const log = createLogger('device:security');
const s = state.security;

export const securityNode = {
  setArmed(armed) {
    s.armed = armed;
    s.alarmSources = [];
    if (!armed) s.alarm = false;
    publish(TOPICS.SECURITY_MODE, { armed });
    changed();
  },

  setDoor(open) {
    if (s.door === open) return;
    s.door = open;
    publish(TOPICS.DOOR, { door: open ? 'open' : 'closed' });
    if (open) raiseIntrusion('front door opened');
    changed();
  },

  setWindow(open) {
    if (s.window === open) return;
    s.window = open;
    publish(TOPICS.WINDOW, { window: open ? 'open' : 'closed' });
    if (open) raiseIntrusion('window opened');
    changed();
  },

  /** The real house's alarm (HiveMQ "alarm" topic): TRIGGERED / STOPPED. */
  setRemoteAlarm(active) {
    const source = 'real house alarm (HiveMQ)';
    if (active && !s.alarmSources.includes(source)) {
      s.alarmSources.push(source);
      s.alarm = true;
      publish(TOPICS.INTRUSION, { intrusion: true, source });
    } else if (!active && s.alarm) {
      s.alarm = false;
      s.alarmSources = [];
    }
    changed();
  },
};

/** Publish {"intrusion": true} once per source while the alarm is active. */
function raiseIntrusion(source) {
  if (!s.armed || s.alarmSources.includes(source)) return;
  s.alarmSources.push(source);
  s.alarm = true;
  log('INTRUSION', source);
  publish(TOPICS.INTRUSION, { intrusion: true, source });
}
