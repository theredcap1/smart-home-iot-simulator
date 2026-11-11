// Group 3 — alert (SNS) when the temperature exceeds the threshold or smoke is detected.
// Each alert is sent once, then re-armed when the value goes back to normal.
import { defineLambda } from './runtime.js';
import { sns, dynamodb } from '../storage.js';
import { state } from '../../core/state.js';
import { TOPICS } from '../../config.js';

export const environmentLambda = defineLambda('EnvironmentAlerts', {
  onTelemetry(event, ctx) {
    const s = state.settings;
    const alerted = (ctx.mem.alerted ||= { temp: false, smoke: false });

    if (event.temperature > s.tempThresholdC && !alerted.temp) {
      alerted.temp = true;
      ctx.log(`temperature ${event.temperature} °C > ${s.tempThresholdC} °C → SNS`);
      sns.notify('🌡 High temperature', `${event.temperature} °C > ${s.tempThresholdC} °C`);
      ctx.command(TOPICS.ENV_ALERT, { alert: 'temperature', value: event.temperature, threshold: s.tempThresholdC });
    } else if (event.temperature < s.tempThresholdC - 0.5) {
      alerted.temp = false;
    }

    if (event.smoke_ppm > s.smokeThresholdPpm && !alerted.smoke) {
      alerted.smoke = true;
      ctx.log(`smoke ${event.smoke_ppm} ppm → SNS`);
      sns.notify('🔥 Smoke detected!', `${event.smoke_ppm} ppm in the living room`);
      dynamodb.putItem('SecurityEvents', { type: 'SMOKE', detail: `${event.smoke_ppm} ppm` });
      ctx.command(TOPICS.ENV_ALERT, { alert: 'smoke', ppm: event.smoke_ppm });
    } else if (event.smoke_ppm < 50) {
      alerted.smoke = false;
    }
  },

  /** Called when the user changes the threshold so a new alert can fire. */
  resetTemperatureAlert(event, ctx) {
    if (ctx.mem.alerted) ctx.mem.alerted.temp = false;
  },
});
