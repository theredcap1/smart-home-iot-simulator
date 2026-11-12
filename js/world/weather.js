// ============================================================================
// Weather (rain). It drives the rain particles, the sky, the LDR daylight level
// and wets the simulated garden soil (world/soil.js). It never changes
// temperature or humidity — those only come from DHT11 telemetry over MQTT.
// ============================================================================
import { state, changed } from '../core/state.js';

export function startRain(seconds = 15) {
  state.weather.rain = seconds;
  changed();
}

/** Called every simulated second. */
export function tickWeather() {
  if (state.weather.rain > 0) state.weather.rain--;
}

export const isRaining = () => state.weather.rain > 0;
