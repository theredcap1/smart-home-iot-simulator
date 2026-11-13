// ============================================================================
// ESP32 node — LDR light sensor on the living-room ceiling.
// Wiring: LDR + 10 kΩ divider on GPIO 34 (ADC1_CH6, input only), see PINS.
//
// It watches the 3D scene like a real photoresistor would: daylight through
// the window and the glass front (none at night, dimmer when it rains, a bit
// more with the window open) plus the ceiling lamp. It publishes
//   home/room/light/lux  {"lux": 412, "raw": 3051}
// every SIM.LDR_PERIOD_S seconds, and at once when the level changes by more
// than SIM.LDR_CHANGE_PCT % (lamp switched, night falls…). Like every sensor,
// the value reaches the shadow / Timestream / UI only through MQTT.
// ============================================================================
import { state, lampLevel } from '../core/state.js';
import { publish } from '../cloud/iotCore.js';
import { TOPICS, SIM } from '../config.js';
import { isRaining } from '../world/weather.js';

const LUX = {
  daylight: 320,      // diffuse daylight reaching the ceiling sensor
  night: 1.5,         // street light / moon
  rainFactor: 0.45,
  windowOpenFactor: 1.15,
  lamp: 260,          // ceiling lamp contribution at full brightness
  curtainsClosed: 0.35, // daylight left with the curtains drawn
  noise: 0.03,        // ±3 %
};
const ADC_MAX = 4095, DIVIDER_K = 150;   // 12-bit ADC, divider "knee" in lux

let lastPublished = null, lastPublishT = -999;

/** Light level the sensor sees right now (lux). */
export function sceneLux() {
  let daylight = state.night ? LUX.night : LUX.daylight;
  if (isRaining()) daylight *= LUX.rainFactor;
  if (state.security.window) daylight *= LUX.windowOpenFactor;
  daylight *= LUX.curtainsClosed + (1 - LUX.curtainsClosed) * state.room.curtains;
  const lamp = LUX.lamp * lampLevel(state);
  const noise = 1 + (Math.random() * 2 - 1) * LUX.noise;
  return Math.max(0, Math.round((daylight + lamp) * noise));
}

/** Raw 12-bit ADC value of the voltage divider for a given illuminance. */
export const luxToRaw = lux => Math.round(ADC_MAX * lux / (lux + DIVIDER_K));

export const ldrNode = {
  tick(t) {
    const lux = sceneLux();
    const changedMuch = lastPublished === null
      || Math.abs(lux - lastPublished) / Math.max(lastPublished, 10) * 100 > SIM.LDR_CHANGE_PCT;
    if (changedMuch || t - lastPublishT >= SIM.LDR_PERIOD_S) {
      lastPublished = lux;
      lastPublishT = t;
      publish(TOPICS.LUX, { lux, raw: luxToRaw(lux) });
    }
  },
};
