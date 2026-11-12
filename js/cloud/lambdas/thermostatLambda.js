// Thermostat — central-heating radiators and air conditioning, driven by the
// DHT11 temperature received over MQTT (home/env/telemetry).
//
//   onTelemetry  each reading, in Auto mode:
//                  temp < heatOnBelowC          → radiators ON  {"mode":"heat"}
//                  heating and temp ≥ heatOffAtC → OFF
//                  temp > acOnAboveC            → AC ON         {"mode":"cool"}
//                  cooling and temp ≤ acOffAtC   → OFF
//                between the ON and OFF thresholds nothing changes (hysteresis).
//   onComfort    a user request on home/room/comfort:
//                  too_hot  → AC on            too_cold → radiators on
//                  mode     → the given mode   auto     → back to the thresholds
//                In Auto mode a request lasts SIM.HVAC_OVERRIDE_S, then the
//                thresholds take over again. In Manual mode it stays until changed.
//   tick         every second (EventBridge): ends an expired request.
//   reevaluate   after a threshold / mode change, on the last known temperature.
// No temperature received yet → the thermostat never guesses and leaves things as they are.
import { defineLambda } from './runtime.js';
import { dynamodb } from '../storage.js';
import { state, hasValue, changed } from '../../core/state.js';
import { TOPICS, SIM } from '../../config.js';

const REQUESTS = { too_hot: 'cool', too_cold: 'heat' };
const MODES = ['off', 'heat', 'cool'];
const NAMES = { off: 'off', heat: 'radiators ON', cool: 'AC ON' };

/** Thermostat decision with hysteresis. */
export function decideMode(temp, current, s) {
  if (temp < s.heatOnBelowC) return 'heat';
  if (temp > s.acOnAboveC) return 'cool';
  if (current === 'heat' && temp >= s.heatOffAtC) return 'off';
  if (current === 'cool' && temp <= s.acOffAtC) return 'off';
  return current;
}

function apply(mode, source, why, ctx) {
  if (state.hvac.mode === mode) return;
  ctx.log(`${why} → {"mode":"${mode}"} (${NAMES[mode]})`);
  ctx.command(TOPICS.HVAC_CMD, { mode, source });
}

const overrideActive = () => state.hvac.override && state.t < state.hvac.override.until;

function evaluate(temp, ctx, why) {
  const s = state.settings;
  apply(decideMode(temp, state.hvac.mode, s), 'thermostat', `${why} ${temp} °C`, ctx);
}

export const thermostatLambda = defineLambda('Thermostat', {
  onTelemetry(event, ctx) {
    if (!state.settings.thermostatAuto || overrideActive() || !hasValue(event.temperature)) return;
    evaluate(event.temperature, ctx, 'reading');
  },

  onComfort(event, ctx) {
    const s = state.settings;
    if (event.request === 'auto') {
      state.hvac.override = null;
      ctx.log('request "auto" → back to the thresholds');
      changed();
      thermostatLambda.reevaluate({}, { quiet: true });
      return;
    }
    const mode = REQUESTS[event.request] ?? (event.request === 'mode' ? event.mode : undefined);
    if (!MODES.includes(mode)) { ctx.log(`ignored request ${JSON.stringify(event)}`); return; }

    state.hvac.override = s.thermostatAuto
      ? { mode, until: state.t + SIM.HVAC_OVERRIDE_S, reason: event.request }
      : null;                                   // manual mode: the request simply stays
    dynamodb.putItem('ComfortRequests', { type: event.request.toUpperCase(), detail: `→ ${NAMES[mode]}` });
    changed();
    if (state.hvac.mode === mode) { ctx.log(`${event.request}: already ${NAMES[mode]}`); return; }
    apply(mode, event.request === 'mode' ? 'manual' : event.request,
      `${event.request}${s.thermostatAuto ? ` (for ${SIM.HVAC_OVERRIDE_S}s)` : ''}`, ctx);
  },

  tick(event, ctx) {
    const o = state.hvac.override;
    if (!o || state.t < o.until) return;
    state.hvac.override = null;
    changed();
    const temp = state.env.temp;
    if (!state.settings.thermostatAuto) return;
    if (hasValue(temp)) evaluate(temp, ctx, `"${o.reason}" request ended, room at`);
    else apply('off', 'thermostat', `"${o.reason}" request ended, no temperature yet`, ctx);
  },

  reevaluate(event, ctx) {
    if (!state.settings.thermostatAuto || overrideActive()) return;
    if (hasValue(state.env.temp)) evaluate(state.env.temp, ctx, 'settings changed, room at');
  },
});
