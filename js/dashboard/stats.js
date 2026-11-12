// ============================================================================
// Statistics computed from the mirrored Timestream / DynamoDB over a time
// window [t0, t1] (simulated seconds). Pure functions, no DOM.
// ============================================================================
import { timestream, dynamodb } from '../cloud/storage.js';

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

/**
 * Seconds an on/off measure (0/1 step function, or a % like the blinds) spent
 * "on" (value > 0) inside [t0, t1], plus the number of off→on switches.
 */
export function onTime(measure, t0, t1) {
  const rows = timestream.series(measure);
  let on = 0, switches = 0;
  let prev = null;                                   // value in force at t0
  for (const r of rows) { if (r.t <= t0) prev = r.v; else break; }
  let cursor = t0, value = prev ?? 0;
  for (const r of rows) {
    if (r.t <= t0) continue;
    if (r.t > t1) break;
    if (value > 0) on += r.t - cursor;
    if (!(value > 0) && r.v > 0) switches++;
    cursor = r.t; value = r.v;
  }
  if (value > 0) on += t1 - cursor;
  return { on, switches, ratio: t1 > t0 ? on / (t1 - t0) : 0 };
}

/** Number of events (rows) of a measure in the window. */
export const countRows = (measure, t0) => timestream.series(measure).filter(r => r.t >= t0).length;

/** DynamoDB items of a table (optionally of a type) in the window. */
export const countItems = (table, t0, type) =>
  dynamodb.scan(table).filter(i => i.t >= t0 && (!type || i.type === type)).length;

/** First time any data exists (for the "All" window). */
export function firstTime() {
  let first = Infinity;
  for (const m of Object.keys(timestream.measures())) {
    const rows = timestream.series(m);
    if (rows.length && rows[0].t < first) first = rows[0].t;
  }
  return Number.isFinite(first) ? first : 0;
}

/** "1 h 02 min", "3 min 05 s", "42 s" */
export function duration(s) {
  s = Math.round(s);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min`;
}
