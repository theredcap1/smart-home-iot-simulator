// Group 2 — light automation using the Group 1 motion sensor.
//   onMotion          motion message → remember the time, optionally switch the light on
//   onLightState      light reported ON → restart the inactivity timer
//   checkInactivity   every second (EventBridge) → light OFF after N s without motion
import { defineLambda } from './runtime.js';
import { dynamodb } from '../storage.js';
import { state } from '../../core/state.js';
import { TOPICS } from '../../config.js';

export const energyLambda = defineLambda('EnergyManager', {
  onMotion(event, ctx) {
    ctx.mem.lastMotion = state.t;
    if (state.security.armed) { ctx.log('system armed → no automatic light'); return; }
    if (state.settings.autoLightOn && !state.energy.light) {
      ctx.log('motion → light ON');
      ctx.command(TOPICS.LIGHT_CMD, { light: 'on', reason: 'motion' });
    }
  },

  onLightState(event, ctx) {
    if (event.relay === 'on') ctx.mem.lastMotion = state.t;
  },

  checkInactivity(event, ctx) {
    const idle = state.t - (ctx.mem.lastMotion ?? -999);
    if (state.energy.light && idle >= state.settings.inactivityS) {
      ctx.log(`no motion for ${state.settings.inactivityS}s → light OFF`);
      ctx.command(TOPICS.LIGHT_CMD, { light: 'off', reason: 'inactivity' });
      dynamodb.putItem('SecurityEvents', { type: 'LIGHT_AUTO_OFF', detail: `no motion for ${state.settings.inactivityS}s` });
    }
  },
});
