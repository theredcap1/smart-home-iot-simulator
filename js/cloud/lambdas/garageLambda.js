// Garage — the PIR in front of the garage opens the curtain.
//   onMotion         motion → open (unless the alarm is armed)
//   onCurtainState   a manual open/close cancels the automatic close
//   checkAutoClose   every second: close N s after the last motion, only if motion opened it
import { defineLambda } from './runtime.js';
import { state } from '../../core/state.js';
import { TOPICS, SIM } from '../../config.js';

export const garageLambda = defineLambda('GarageCurtain', {
  onMotion(event, ctx) {
    ctx.mem.lastMotion = state.t;
    if (state.security.armed) { ctx.log('system armed → curtain stays closed'); return; }
    if (state.settings.autoCurtain && state.garage.target === 0) {
      ctx.mem.openedByMotion = true;
      ctx.log('motion → {"curtain":"open"}');
      ctx.command(TOPICS.CURTAIN_CMD, { curtain: 'open' });
    }
  },

  onCurtainState(event, ctx) {
    if (event.source === 'manual') ctx.mem.openedByMotion = false;
  },

  checkAutoClose(event, ctx) {
    const idle = state.t - (ctx.mem.lastMotion ?? -999);
    if (ctx.mem.openedByMotion && state.garage.target === 1 && idle >= SIM.GARAGE_AUTOCLOSE_S) {
      ctx.mem.openedByMotion = false;
      ctx.log(`no motion for ${SIM.GARAGE_AUTOCLOSE_S}s → {"curtain":"close"}`);
      ctx.command(TOPICS.CURTAIN_CMD, { curtain: 'close' });
    }
  },
});
