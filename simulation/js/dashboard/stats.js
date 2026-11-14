// ============================================================================
// Statistics computed from the mirrored Timestream / DynamoDB over a time
// window [t0, t1] (simulated seconds). Pure functions, no DOM.
// ============================================================================
import { timestream } from '../cloud/storage.js';

/** Readings of a measure inside the window. */
export const inWindow = (measure, t0) => timestream.series(measure).filter(r => r.t >= t0);

/** last / min / avg / max / count of the readings in the window (last = latest ever). */
export function summary(measure, t0) {
  const all = timestream.series(measure);
  const rows = all.filter(r => r.t >= t0);
  const last = all.length ? all[all.length - 1] : null;
  if (!rows.length) return { n: 0, last, min: null, max: null, avg: null };
  let min = Infinity, max = -Infinity, sum = 0;
  for (const { v } of rows) { if (v < min) min = v; if (v > max) max = v; sum += v; }
  return { n: rows.length, last, min, max, avg: sum / rows.length };
}

/** First time any data exists (for the "All" window). */
export function firstTime() {
  let first = Infinity;
  for (const m of Object.keys(timestream.measures())) {
    const rows = timestream.series(m);
    if (rows.length && rows[0].t < first) first = rows[0].t;
  }
  return Number.isFinite(first) ? first : 0;
}
