// ============================================================================
// Simulated garden soil. The physical water content (state.garden.actual, %)
// dries out by evaporation (faster by day), rises while the sprinkler valve is
// open and while it rains. The soil probe (devices/soilNode.js) measures it and
// reports over MQTT; the rest of the system only sees those reports.
// It can also be set by hand from the 3D garden (click the soil bed).
// ============================================================================
import { state, changed } from '../core/state.js';
import { SOIL_MODEL as M } from '../config.js';
import { isRaining } from './weather.js';

const clamp = v => Math.max(0, Math.min(100, v));

/** Called every simulated second. */
export function tickSoil() {
  const g = state.garden;
  let delta = -(state.night ? M.dryNight : M.dryDay);
  if (g.valve) delta += M.valve;
  if (isRaining()) delta += M.rain;
  g.actual = clamp(g.actual + delta);
}

/** Set the soil water content directly (3D garden control). */
export function setSoil(pct) {
  state.garden.actual = clamp(pct);
  changed();
}
