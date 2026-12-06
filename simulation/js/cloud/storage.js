// ============================================================================
// AWS storage & notification services (simulated):
//   timestream  time-series DB read by the Grafana charts
//   s3          long-term archive of raw messages
//   dynamodb    event log (security events, automatic actions)
//   sns         notifications (shown as toasts)
// ============================================================================
import { bus } from '../core/bus.js';
import { state } from '../core/state.js';
import { SIM } from '../config.js';

// ---------------- Amazon Timestream ----------------
const tables = {};   // measure -> [{t, v}]

export const timestream = {
  write(measure, value, t = state.t) {
    const rows = (tables[measure] ||= []);
    rows.push({ t, v: value });
    if (rows.length > SIM.HISTORY_POINTS) rows.shift();
    bus.emit('timestream:write', { measure, t, v: value });
  },
  /** All tables (the dashboard downloads them when it connects). */
  dump: () => Object.fromEntries(Object.entries(tables).map(([k, rows]) => [k, rows.slice()])),
  /** Replace every table (dashboard mirror). */
  load(dump) {
    for (const k of Object.keys(tables)) delete tables[k];
    for (const [k, rows] of Object.entries(dump || {})) tables[k] = rows.slice(-SIM.HISTORY_POINTS);
  },
  series: measure => tables[measure] || [],
  latest(measure) {
    const rows = tables[measure];
    return rows && rows.length ? rows[rows.length - 1].v : undefined;
  },
  measures: () => Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])),
};

// ---------------- Amazon S3 ----------------
let objectCount = 0;
let lastKey = '';
export const s3 = {
  putObject(key /*, body */) { objectCount++; lastKey = key; },
  stats: () => ({ objects: objectCount, lastKey }),
};

// ---------------- Amazon DynamoDB ----------------
const items = [];
export const dynamodb = {
  putItem(table, item) {
    const row = { t: state.t, ...item };
    items.push({ table, ...row });
    if (items.length > 200) items.shift();
    bus.emit('dynamodb:put', { table, item: row });
  },
  scan: table => items.filter(i => i.table === table),
  all: () => items.slice(),
  clear: () => { items.length = 0; },
};

// ---------------- Amazon SNS ----------------
export const sns = {
  notify(subject, message, icon = '') {
    bus.emit('flow', { nodes: ['sns'], alert: true, delay: 800 });
    bus.emit('sns', { subject, message, t: state.t, icon });
  },
};
