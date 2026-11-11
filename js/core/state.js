// ============================================================================
// Single source of truth for the physical world and the devices.
// It plays the role of the AWS IoT "device shadow": devices write their slice,
// Lambdas and the UI read it. Inspect it live with `app.state` in the console
// or in the 🐞 Debug panel.
// ============================================================================
import { DEFAULTS } from '../config.js';
import { bus } from './bus.js';

export const state = {
  t: 0,               // simulated seconds since start
  speed: 1,
  paused: false,
  night: false,

  security: {         // Group 1 (written by devices/securityNode.js)
    armed: false,
    alarm: false,
    alarmSources: [],
    door: false,
    window: false,
    lastRoomMotion: -999,
    lastGarageMotion: -999,
  },
  energy: {           // Group 2 (devices/energyNode.js)
    light: false,
    ac: false,
    pLight: 0, pAc: 0, pTotal: 0,
    kwh: 0,
  },
  env: {              // Group 3 (devices/environmentNode.js)
    temp: 24, hum: 45, smoke: 0,
    smokeSource: false,
    heatWave: false,
  },
  garden: {           // Group 4 (devices/gardenNode.js)
    moisture: 55,
    valve: false,
    rain: 0,          // seconds of rain left
  },
  garage: {           // devices/garageNode.js
    shutter: 0,       // 0 = closed, 1 = open (animated)
    target: 0,
  },

  settings: {         // user settings / Lambda environment variables
    ...DEFAULTS,
    autoLightOn: true,
    gardenAuto: true,
    autoShutter: true,
  },
};

/** Tell the UI that something changed outside the regular tick. */
export const changed = () => bus.emit('state:changed');
