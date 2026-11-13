// ============================================================================
// ESP32 node — Group 1 (Security & Surveillance)
// Sensors: PIR in the living room, PIR in front of the garage,
//          door and window opening contacts.
// Publishes: motion, door/window state, alarm mode and {"intrusion": true}
// when the system is armed and something is detected.
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish } from '../cloud/iotCore.js';
import { createLogger } from '../core/logger.js';
import { TOPICS, SIM } from '../config.js';
import { residentInside, visitorNearGarage } from '../world/people.js';

const log = createLogger('device:security');
const s = state.security;
const lastPublished = { room: -999, garage: -999 };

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

  /** Sample the PIR sensors once per simulated second. */
  tick(t) {
    if (residentInside() && t % 2 === 0) pirDetected('room', t);
    if (visitorNearGarage()) pirDetected('garage', t);
  },
};

function pirDetected(zone, t) {
  const topic = zone === 'room' ? TOPICS.ROOM_MOTION : TOPICS.GARAGE_MOTION;
  if (zone === 'room') s.lastRoomMotion = t; else s.lastGarageMotion = t;

  if (t - lastPublished[zone] >= SIM.MOTION_REPUBLISH_S) {
    lastPublished[zone] = t;
    log(`${zone} PIR → motion`);
    publish(topic, { motion: true });
  }
  if (s.armed) raiseIntrusion(zone === 'room' ? 'motion in living room' : 'motion at garage');
}

/** Publish {"intrusion": true} once per source while the alarm is active. */
function raiseIntrusion(source) {
  if (!s.armed || s.alarmSources.includes(source)) return;
  s.alarmSources.push(source);
  s.alarm = true;
  log('INTRUSION', source);
  publish(TOPICS.INTRUSION, { intrusion: true, source });
}
