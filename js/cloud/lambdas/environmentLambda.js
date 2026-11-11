// Group 3 — alert (SNS) when the temperature exceeds the threshold.
// The alert is sent once, then re-armed when the value goes back to normal.
import { defineLambda } from './runtime.js';
import { sns } from '../storage.js';
import { state } from '../../core/state.js';
import { TOPICS } from '../../config.js';

export const environmentLambda = defineLambda('EnvironmentAlerts', {
  onTelemetry(event, ctx) {
    const s = state.settings;
    const alerted = (ctx.mem.alerted ||= { temp: false });

    if (event.temperature > s.tempThresholdC && !alerted.temp) {
      alerted.temp = true;
      ctx.log(`temperature ${event.temperature} °C > ${s.tempThresholdC} °C → SNS`);
      sns.notify('🌡 High temperature', `${event.temperature} °C > ${s.tempThresholdC} °C`);
      ctx.command(TOPICS.ENV_ALERT, { alert: 'temperature', value: event.temperature, threshold: s.tempThresholdC });
    } else if (event.temperature < s.tempThresholdC - 0.5) {
      alerted.temp = false;
    }
  },

  /** Called when the user changes the threshold so a new alert can fire. */
  resetTemperatureAlert(event, ctx) {
    if (ctx.mem.alerted) ctx.mem.alerted.temp = false;
  },
});
