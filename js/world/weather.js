// ============================================================================
// Visual weather (rain). Purely cosmetic: it drives the rain particles, the
// sky and the LDR daylight level, but never changes temperature, humidity or
// soil moisture — those only come from sensor telemetry over MQTT.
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
