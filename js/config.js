// ============================================================================
// Central configuration. Tune behaviour here instead of inside the modules.
// ============================================================================

export const SIM = {
  HISTORY_POINTS: 60,        // samples kept per measure in Timestream (= chart width)
  TELEMETRY_PERIOD_S: 3,     // devices publish telemetry every N sim-seconds
  GARDEN_SCHEDULE_S: 10,     // EventBridge rule for the garden Lambda ("every hour", scaled)
  GARAGE_AUTOCLOSE_S: 10,    // shutter closes N s after the last garage motion
  MOTION_REPUBLISH_S: 3,     // a PIR re-publishes motion at most every N s
  WARMUP_TICKS: 25,          // ticks simulated at start-up so the charts are not empty
};

// Initial values of the user-adjustable settings (also the Lambda "environment variables")
export const DEFAULTS = {
  tempHighC: 30,             // alert above (summer)
  tempLowC: 15,              // alert below (winter)
  humidityHighPct: 70,       // alert above (summer)
  moistureThreshold: 30,     // open the valve below this %
  moistureHysteresis: 30,    // close it at threshold + hysteresis %
};

// Seasons: outdoor climate (drives the room and the soil) + 3D look.
// The house is not heated or cooled, so indoors follows outdoors:
//   indoor target = INDOOR_BASE_C + coupling × (outside − INDOOR_BASE_C)
export const CLIMATE = {
  INDOOR_BASE_C: 22,
  COUPLING_CLOSED: 0.55,     // windows closed
  COUPLING_OPEN: 0.8,        // window open
  TEMP_RATE: 0.025,          // fraction of the gap closed per simulated second
};

export const SEASONS = {
  winter: {
    label: '❄ Winter',
    outsideC: { day: 3, night: -4 },
    indoorHumidityPct: 35,
    outsideHumidityPct: 80,
    soilDrying: { day: 0.15, night: 0.05 },       // % moisture lost per second
    look: { sky: 0xb7c9d9, ground: 0xdfe7ec, foliage: 0x5f7360, sun: 0xe8f0ff, sunIntensity: 1.6, snow: true, flowers: false },
  },
  summer: {
    label: '☀ Summer',
    outsideC: { day: 38, night: 27 },
    indoorHumidityPct: 75,
    outsideHumidityPct: 70,
    soilDrying: { day: 1.0, night: 0.45 },
    look: { sky: 0x6fbaf7, ground: 0x8fae45, foliage: 0x2e7d32, sun: 0xfff0c8, sunIntensity: 3.0, snow: false, flowers: true },
  },
};

// Every MQTT topic used by the system. Devices publish "state"/telemetry topics,
// Lambdas publish "cmd" topics.
export const TOPICS = {
  // Group 1 - security
  ROOM_MOTION:    'home/room/motion',
  GARAGE_MOTION:  'home/garage/motion',
  DOOR:           'home/security/door',
  WINDOW:         'home/security/window',
  SECURITY_MODE:  'home/security/mode',
  INTRUSION:      'home/security/intrusion',
  // Living-room light (manual switch)
  LIGHT_STATE:    'home/room/light/state',
  // Group 3 - environment
  ENV:            'home/env/telemetry',
  ENV_ALERT:      'home/env/alert',
  // Group 4 - garden
  SOIL:           'home/garden/soil',
  VALVE_STATE:    'home/garden/valve/state',
  VALVE_CMD:      'home/garden/valve/cmd',
  // Garage
  SHUTTER_STATE:  'home/garage/shutter/state',
  SHUTTER_CMD:    'home/garage/shutter/cmd',
};
