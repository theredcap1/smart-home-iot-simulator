// ============================================================================
// ESP32 node — Group 4 soil-moisture probe (capacitive v1.2 on GPIO 35, ADC1).
// Reads the simulated soil (world/soil.js) and publishes
//   home/garden/soil  {"moisture": 42, "raw": 2660}
// every SIM.SOIL_PERIOD_S seconds, and at once when the value moved by
// SIM.SOIL_CHANGE_PTS points or more. raw = ADC value (dry ≈ 3500, wet ≈ 1500).
// ============================================================================
import { state } from '../core/state.js';
import { publish } from '../cloud/iotCore.js';
import { TOPICS, SIM } from '../config.js';

const ADC_DRY = 3500, ADC_WET = 1500;
let lastValue = null, lastT = -999;

export const moistureToRaw = m => Math.round(ADC_DRY - (ADC_DRY - ADC_WET) * m / 100);

export const soilNode = {
  /** Sample the probe; `force` publishes now (after a manual change in 3D). */
  tick(t, force = false) {
    const noise = (Math.random() - 0.5) * 0.6;
    const moisture = Math.round(Math.max(0, Math.min(100, state.garden.actual + noise)));
    const moved = lastValue === null || Math.abs(moisture - lastValue) >= SIM.SOIL_CHANGE_PTS;
    if (force || moved || t - lastT >= SIM.SOIL_PERIOD_S) {
      lastValue = moisture;
      lastT = t;
      publish(TOPICS.SOIL, { moisture, raw: moistureToRaw(moisture) });
    }
  },
};
