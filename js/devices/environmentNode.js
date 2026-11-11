// ============================================================================
// ESP32 node — Group 3 (Environmental Monitoring)
// Sensor: DHT22 (temperature + humidity).
// Includes a small physics model of the room and publishes telemetry
// every SIM.TELEMETRY_PERIOD_S seconds.
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish } from '../cloud/iotCore.js';
import { TOPICS, SIM } from '../config.js';

const v = state.env;

export const environmentNode = {
  setHeatWave(on) { v.heatWave = on; changed(); },

  tick(t) {
    simulateRoom();
    if (t % SIM.TELEMETRY_PERIOD_S === 1) {
      publish(TOPICS.ENV, {
        temperature: +v.temp.toFixed(1),
        humidity: Math.round(v.hum),
      });
    }
  },
};

function simulateRoom() {
  const windowOpen = state.security.window;
  const outside = v.heatWave ? 38 : (state.night ? 21 : 29);
  const target = outside - 2 + (windowOpen ? 2 : 0);
  v.temp += (target - v.temp) * 0.025 + (Math.random() - 0.5) * 0.08;

  const humTarget = state.garden.rain > 0 ? 70 : 50;
  v.hum += (humTarget - v.hum) * 0.03 + (Math.random() - 0.5) * 0.6;
}
