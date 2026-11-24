// ============================================================================
// Single source of truth for the physical world and the devices.
// It plays the role of the AWS IoT "device shadow": devices write their slice,
// IoT rules write the telemetry they receive (cloud/iotRules.js → Shadow*),
// Lambdas and the UI read it. Inspect it live with `app.state` in the console
// or in the 🐞 Debug panel.
//
// Temperature, humidity and light are NOT simulated: they are `null` until a
// telemetry message arrives, and only change when one does. The garden soil IS
// simulated (garden.actual, world/soil.js) and read by the soil probe, which
// reports it over MQTT like any sensor (garden.moisture = last report).
// ============================================================================
import { DEFAULTS, SOIL_MODEL, SIM, HIVE } from '../config.js';
import { bus } from './bus.js';

export const state = {
  t: 0,               // simulated seconds since start
  speed: 1,
  paused: false,
  night: false,       // visual only

  weather: {          // visual only (world/weather.js), never changes sensor values
    rain: 0,          // seconds of rain left
  },

  security: {         // Group 1 (written by devices/securityNode.js)
    armed: false,
    alarm: false,
    alarmSources: [],
    door: false,
    window: false,
    lastRoomMotion: -999,
    lastGarageMotion: -999,
    motion: false,
  },
  room: {
    light: false,     // living-room lamp (devices/lightNode.js)
    lampMode: 'manual', // 'manual' = brightness %, 'auto' = LED PWM from the real LDR controller
    brightness: 100,  // % in manual mode
    ledPwm: 0,        // 0–255 in auto mode (real house: light/pwm, telemetry.led_pwm)
    ldrPct: null,     // real house LDR level % (telemetry.brightness_pct)
    lightRaw: null,
    curtains: 0,      // window curtains: 0 = closed … 1 = open (devices/curtainNode.js)
    curtainsTarget: 0,
    lux: null,        // last LDR reading received on home/room/light/lux
    luxUpdatedAt: null,
  },
  env: {              // Group 3 — last DHT11 reading (home/env/telemetry)
    temp: null,
    hum: null,
    updatedAt: null,  // sim time of the last reading
  },
  hvac: {             // devices/hvacNode.js (relays) + cloud/lambdas/thermostatLambda.js
    mode: 'off',      // 'off' | 'heat' (radiators) | 'cool' (air conditioning)
    source: 'boot',   // who set the current mode: thermostat, too_hot, too_cold, manual…
    since: 0,         // sim time of the last mode change
    override: null,   // { mode, until, reason } while a user request overrides the thermostat
  },
  garden: {           // Group 4
    actual: SOIL_MODEL.start, // physical soil water % (world/soil.js) — what the probe measures
    moisture: null,   // last soil reading received (home/garden/soil)
    updatedAt: null,
    valve: false,     // devices/gardenNode.js
  },
  garage: {           // devices/garageNode.js — electric blinds
    blinds: 0,        // position: 0 = closed (slats shut) … 1 = fully raised (animated)
    target: 0,
  },

  access: {           // garage access by face (net/faceWatch.js + cloud/lambdas/accessLambda.js)
    watching: 'off',  // off | starting | watching | unavailable (no camera bridge here)
    seen: null,       // { name, known, allowed, similarity, seenAt } — last face reported by the camera
    last: null,       // { name, allowed, similarity, at, action } — last open-request decision
  },

  remote: {           // link to the real house on HiveMQ (net/hivemq.js)
    enabled: false,
    status: 'off',    // off | connecting | connected | error
    url: '',
    prefix: '',
    messages: 0,      // messages received from the real house
    lastAt: null,     // sim time of the last one
    lastTelemetryAt: null,
    error: null,
  },

  hive: {             // second link: HiveMQ (Sinric / Google Home side), runs alongside AWS
    enabled: false,
    status: 'off',    // off | connecting | connected | error
    url: HIVE.url,
    prefix: HIVE.prefix,
    messages: 0,
    error: null,
  },

  settings: {         // user settings / Lambda environment variables
    ...DEFAULTS,
    thermostatAuto: true,   // false = radiators / AC only change on user request
    gardenAuto: true,
    autoBlinds: true,       // garage PIR opens the blinds
    faceAccess: true,       // opening the garage blinds needs an allowed face at the camera
  },
};

/** Tell the UI that something changed outside the regular tick. */
export const changed = () => bus.emit('state:changed');

/** Lamp output 0…1: off, manual brightness, or the LED PWM chosen by the LDR controller. */
export const lampLevel = s => (!s.room.light ? 0
  : s.room.lampMode === 'auto' ? Math.max(0, Math.min(1, s.room.ledPwm / 255))
  : Math.max(0, Math.min(1, s.room.brightness / 100)));

/** True when a value has been received at least once. */
export const hasValue = v => typeof v === 'number' && Number.isFinite(v);

/** The face the garage camera sees right now, or null (nobody reported for SIM.FACE_FRESH_S real seconds). */
export function currentFace() {
  const s = state.access.seen;
  return s && Date.now() - s.seenAt < SIM.FACE_FRESH_S * 1000 ? s : null;
}
