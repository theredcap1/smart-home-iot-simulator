// Group 3 — comfort alerts (SNS) on each DHT11 reading received over MQTT
// (a message may carry only temperature or only humidity):
//   too hot      temperature > tempHighC        (summer)
//   too cold     temperature < tempLowC         (winter)
//   too humid    humidity    > humidityHighPct  (summer)
// Each alert is sent once, then re-armed when the value is back to normal
// (with a small margin so a value hovering around the limit does not spam).
import { defineLambda } from './runtime.js';
import { sns } from '../storage.js';
import { state, hasValue } from '../../core/state.js';
import { TOPICS } from '../../config.js';

const ALERTS = [
  { key: 'hot', title: 'High temperature', icon: 'temp-up', unit: '°C', margin: 0.5,
    value: e => e.temperature, limit: s => s.tempHighC, breached: (v, l) => v > l, normal: (v, l, m) => v < l - m },
  { key: 'cold', title: 'Low temperature', icon: 'temp-down', unit: '°C', margin: 0.5,
    value: e => e.temperature, limit: s => s.tempLowC, breached: (v, l) => v < l, normal: (v, l, m) => v > l + m },
  { key: 'humid', title: 'High humidity', icon: 'droplet', unit: '%', margin: 2,
    value: e => e.humidity, limit: s => s.humidityHighPct, breached: (v, l) => v > l, normal: (v, l, m) => v < l - m },
];

export const environmentLambda = defineLambda('EnvironmentAlerts', {
  onTelemetry(event, ctx) {
    const alerted = (ctx.mem.alerted ||= { hot: false, cold: false, humid: false });

    for (const a of ALERTS) {
      const value = a.value(event), limit = a.limit(state.settings);
      if (!hasValue(value)) continue;                 // field missing from this message
      if (a.breached(value, limit) && !alerted[a.key]) {
        alerted[a.key] = true;
        const text = `${value} ${a.unit} (limit ${limit} ${a.unit})`;
        ctx.log(`${a.key}: ${text} → SNS`);
        sns.notify(a.title, text, a.icon);
        ctx.command(TOPICS.ENV_ALERT, { alert: a.key, value, limit });
      } else if (alerted[a.key] && a.normal(value, limit, a.margin)) {
        alerted[a.key] = false;
        ctx.log(`${a.key}: back to normal (${value} ${a.unit})`);
      }
    }
  },

  /** Called when the user changes a limit so the alert can fire again. */
  resetAlerts(event, ctx) {
    ctx.mem.alerted = { hot: false, cold: false, humid: false };
  },
});
