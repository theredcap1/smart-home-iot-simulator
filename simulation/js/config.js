// ============================================================================
// Central configuration. Tune behaviour here instead of inside the modules.
// ============================================================================

export const AWS_API = {
  // Default only — change it from the dashboard's Connection links at runtime.
  baseUrl: 'https://34-224-11-214.sslip.io',
  latestPath: '/latest',
  historyPath: '/history',
  commandPath: '/command',
  pollMs: 3000,
  timeoutMs: 6000,
  historyMinutes: 60,
  enabled: true,
};

export const API_URL = AWS_API.baseUrl;

export const SIM = {
  HISTORY_POINTS: 3000,      // rows kept per measure in Timestream (dashboard statistics)
  CHART_WINDOW_S: 180,       // time span shown by the Grafana-like charts
  GARDEN_SCHEDULE_S: 10,     // EventBridge rule for the garden Lambda ("every hour", scaled)
  LDR_PERIOD_S: 5,           // LDR publishes at least every N s…
  LDR_CHANGE_PCT: 20,        // …and immediately when the level changes by more than this
  HVAC_OVERRIDE_S: 120,      // a "too hot" / "too cold" request overrides the thermostat this long
  SOIL_PERIOD_S: 3,          // soil probe publishes at least every N s…
  SOIL_CHANGE_PTS: 2,        // …and immediately when moisture moved by this many points
  FACE_POLL_S: 1,            // garage camera: read FaceCam's recognition every N s (real seconds)
  FACE_BRIDGE_URL: 'http://127.0.0.1:8080',   // camera bridge on this computer (start.bat), used when the site is not served by it
  FACE_FRESH_S: 5,          // a face counts as "in front of the camera" N real s after it was last reported
};

// Simulated garden soil (world/soil.js), in moisture points per simulated second
export const SOIL_MODEL = {
  start: 45,                 // % at start-up
  dryDay: 0.3,               // evaporation by day
  dryNight: 0.1,             // …and at night
  valve: 3,                  // sprinkler running
  rain: 1.2,                 // rain shower
};

// ESP32 pin map (DevKit V1). Documented in README → "Hardware & MQTT reference".
// ADC readings use ADC1 pins only (ADC2 is unavailable while Wi-Fi is on).
export const PINS = {
  PIR_ROOM: 27, PIR_GARAGE: 26, DOOR_REED: 25, WINDOW_REED: 33,
  DHT11: 4, SOIL_ADC: 35, LDR_ADC: 34,
  LIGHT_RELAY: 23, HEAT_RELAY: 22, AC_RELAY: 21, VALVE_RELAY: 18, BLINDS_MOTOR_IN1: 16, BLINDS_MOTOR_IN2: 17,
  ALARM_BUZZER: 19, STATUS_LED: 2,
};

// CCTV camera (ESP32-CAM). The simulator has one at simulatedIp, filming the
// front of the house; any other IP entered on the dashboard is opened as a real
// MJPEG stream: http://<ip>:<port><path> (ESP32-CAM CameraWebServer defaults).
export const CCTV = {
  simulatedIp: '192.168.1.60',
  defaultPort: 81,
  defaultPath: '/stream',
  fps: 4,                    // simulated stream frame rate
  width: 640, height: 360,   // simulated frame size
};

// Real house on a public MQTT broker (HiveMQ), reached over a WebSocket.
// Defaults only: the dashboard's Security → Real house → Connection links can
// override these URLs at runtime (saved in localStorage).
// When connected (🌐 button, opt-in), the 3D house mirrors the retained states
// published under `prefix/…` and user actions publish to `prefix/<topic>/set`.
// Remote topics (payloads are plain strings unless noted):
//   light/power ON|OFF   light/mode AUTO|MANUAL   light/brightness 0–100   light/pwm 0–255
//   garage ON|OFF (blinds open)   curtains ON|OFF (open)   alarm TRIGGERED|STOPPED
//   detector ON|OFF (armed)       telemetry {"temp","hum","brightness_pct","led_pwm"} (JSON)
export const REMOTE = {
  url: 'wss://broker.hivemq.com:8884/mqtt',
  prefix: 'houssem/smarthome',
  reconnectS: 5,
};

// Initial values of the user-adjustable settings (also the Lambda "environment variables")
export const DEFAULTS = {
  tempHighC: 30,             // "too hot" alert above
  tempLowC: 15,              // "too cold" alert below
  humidityHighPct: 70,       // "too humid" alert above
  // thermostat (central heating radiators + air conditioning), on the DHT11 reading
  heatOnBelowC: 18,          // radiators ON below…
  heatOffAtC: 21,            // …and OFF again once the room reaches this
  acOnAboveC: 27,            // air conditioning ON above…
  acOffAtC: 24,              // …and OFF again once the room is back down to this
  moistureThreshold: 30,     // open the valve below this %
  moistureHysteresis: 30,    // close it at threshold + hysteresis %
  blindsAutoCloseS: 10,      // garage blinds close N s after the last garage motion
};

// Every MQTT topic used by the system. Devices publish "state"/telemetry topics,
// Lambdas publish "cmd" topics. Full reference (payloads, producers, consumers)
// in README.md → "Hardware & MQTT reference".
export const TOPICS = {
  // Group 1 - security
  ROOM_MOTION:    'home/room/motion',
  GARAGE_MOTION:  'home/garage/motion',
  DOOR:           'home/security/door',
  WINDOW:         'home/security/window',
  SECURITY_MODE:  'home/security/mode',
  INTRUSION:      'home/security/intrusion',
  // Living-room light (manual switch) + ceiling LDR light sensor
  LIGHT_STATE:    'home/room/light/state',
  LIGHT_CMD:      'home/room/light/cmd',
  LUX:            'home/room/light/lux',
  // Group 3 - environment (DHT11 telemetry comes from the real sensor)
  ENV:            'home/env/telemetry',
  ENV_ALERT:      'home/env/alert',
  // Climate control: radiators + air conditioning (thermostat Lambda), user comfort requests
  HVAC_STATE:     'home/room/hvac/state',
  HVAC_CMD:       'home/room/hvac/cmd',
  COMFORT:        'home/room/comfort',
  // Group 4 - garden (soil probe on the simulated soil, world/soil.js)
  SOIL:           'home/garden/soil',
  VALVE_STATE:    'home/garden/valve/state',
  VALVE_CMD:      'home/garden/valve/cmd',
  // Living-room window curtains (motorised)
  CURTAINS_STATE: 'home/room/curtains/state',
  CURTAINS_CMD:   'home/room/curtains/cmd',
  // Garage electric blinds (replace the former roller shutter topics home/garage/shutter/*)
  BLINDS_STATE:   'home/garage/blinds/state',
  BLINDS_CMD:     'home/garage/blinds/cmd',
  // Garage camera: the face FaceCam recognises (every SIM.FACE_POLL_S s)
  FACE:           'home/garage/face',
};
