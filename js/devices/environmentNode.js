// ============================================================================
// ESP32 node — Group 3 (Environmental Monitoring)
// Sensor: DHT22 (temperature + humidity).
// Includes a small physics model of the room: it is not heated or cooled, so
// it slowly follows the outdoor climate of the current season (config.js).
// Publishes telemetry every SIM.TELEMETRY_PERIOD_S seconds.
// ============================================================================
import { state } from '../core/state.js';
import { publish } from '../cloud/iotCore.js';
import { TOPICS, SIM, SEASONS, CLIMATE } from '../config.js';

const v = state.env;

export const environmentNode = {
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

/** Current outdoor temperature for the season and time of day. */
export const outsideTemp = () => SEASONS[state.season].outsideC[state.night ? 'night' : 'day'];

function simulateRoom() {
  const season = SEASONS[state.season];
  const windowOpen = state.security.window;

  const coupling = windowOpen ? CLIMATE.COUPLING_OPEN : CLIMATE.COUPLING_CLOSED;
  const tempTarget = CLIMATE.INDOOR_BASE_C + coupling * (outsideTemp() - CLIMATE.INDOOR_BASE_C);
  v.temp += (tempTarget - v.temp) * CLIMATE.TEMP_RATE + (Math.random() - 0.5) * 0.08;

  let humTarget = season.indoorHumidityPct;
  if (windowOpen) humTarget += (season.outsideHumidityPct - humTarget) * 0.4;
  if (state.garden.rain > 0) humTarget += 8;
  v.hum += (Math.min(98, humTarget) - v.hum) * 0.03 + (Math.random() - 0.5) * 0.6;
}
