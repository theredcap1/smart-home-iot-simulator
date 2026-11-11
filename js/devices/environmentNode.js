// ============================================================================
// ESP32 node — Group 3 (Environmental Monitoring)
// Sensors: DHT22 (temperature + humidity) and a smoke sensor (MQ-2 style).
// Includes a small physics model of the room. Publishes telemetry
// periodically, and immediately when the smoke alarm state changes.
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish } from '../cloud/iotCore.js';
import { TOPICS, SIM } from '../config.js';

const v = state.env;
let lastSmokeAlarm = false;

export const environmentNode = {
  setSmokeSource(on) { v.smokeSource = on; changed(); },
  setHeatWave(on) { v.heatWave = on; changed(); },

  tick(t) {
    simulateRoom();
    const smokeAlarm = v.smoke > state.settings.smokeThresholdPpm;
    if (t % SIM.TELEMETRY_PERIOD_S === 1 || smokeAlarm !== lastSmokeAlarm) {
      publish(TOPICS.ENV, {
        temperature: +v.temp.toFixed(1),
        humidity: Math.round(v.hum),
        smoke_ppm: Math.round(v.smoke),
      });
    }
    lastSmokeAlarm = smokeAlarm;
  },
};

function simulateRoom() {
  const windowOpen = state.security.window;
  const outside = v.heatWave ? 38 : (state.night ? 21 : 29);
  const target = state.energy.ac ? 21 : outside - 2 + (windowOpen ? 2 : 0);
  v.temp += (target - v.temp) * (state.energy.ac ? 0.06 : 0.025) + (Math.random() - 0.5) * 0.08;

  const humTarget = state.energy.ac ? 38 : (state.garden.rain > 0 ? 70 : 50);
  v.hum += (humTarget - v.hum) * 0.03 + (Math.random() - 0.5) * 0.6;

  if (v.smokeSource) v.smoke = Math.min(900, v.smoke + 60 + Math.random() * 30);
  else v.smoke = Math.max(0, v.smoke * (windowOpen ? 0.7 : 0.85) - 5);
}
