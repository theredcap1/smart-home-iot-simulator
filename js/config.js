// ============================================================================
// Central configuration. Tune behaviour here instead of inside the modules.
// ============================================================================

export const SIM = {
  HISTORY_POINTS: 60,        // samples kept per measure in Timestream (= chart width)
  TELEMETRY_PERIOD_S: 3,     // devices publish telemetry every N sim-seconds
  GARDEN_SCHEDULE_S: 10,     // EventBridge rule for the garden Lambda ("every hour", scaled)
  GARAGE_AUTOCLOSE_S: 10,    // shutter closes N s after the last garage motion
  MOTION_REPUBLISH_S: 3,     // a PIR re-publishes motion at most every N s
  ENERGY_TIME_SCALE: 60,     // 1 sim-second counts as 1 minute when integrating kWh
  WARMUP_TICKS: 25,          // ticks simulated at start-up so the charts are not empty
};

// Initial values of the user-adjustable settings (also the Lambda "environment variables")
export const DEFAULTS = {
  inactivityS: 15,
  tempThresholdC: 30,
  smokeThresholdPpm: 150,
  moistureThreshold: 30,     // open the valve below this %
  moistureHysteresis: 30,    // close it at threshold + hysteresis %
};

export const POWER_W = { light: 60, ac: 1150, base: 85, valve: 12, shutterMotor: 250 };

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
  // Group 2 - energy
  LIGHT_STATE:    'home/room/light/state',
  LIGHT_CMD:      'home/room/light/cmd',
  AC_STATE:       'home/room/ac/state',
  POWER:          'home/energy/power',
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
