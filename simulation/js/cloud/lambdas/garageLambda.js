// Garage — the PIR in front of the garage opens the electric blinds.
//   onMotion         motion → open, unless the alarm is armed, auto is off, or Face access is on
//                    (with Face access on, only an allowed face opens the blinds: accessLambda.js)
//   onBlindsState    a manual move cancels the automatic close
//   checkAutoClose   every second: close blindsAutoCloseS after the last motion, only if motion opened them
import { defineLambda } from './runtime.js';
import { state } from '../../core/state.js';
import { TOPICS } from '../../config.js';

export const garageLambda = defineLambda('GarageBlinds', {
  onMotion(event, ctx) {
    ctx.mem.lastMotion = state.t;
    if (state.security.armed) { ctx.log('system armed → blinds stay closed'); return; }
    if (state.settings.faceAccess) { ctx.log('motion ignored: face access is on, only an allowed face opens the blinds'); return; }
    if (state.settings.autoBlinds && state.garage.target < 1) {
      ctx.mem.openedByMotion = true;
      ctx.log('motion → {"blinds":"open"}');
      ctx.command(TOPICS.BLINDS_CMD, { blinds: 'open' });
    }
  },

  onBlindsState(event, ctx) {
    if (event.source === 'manual') ctx.mem.openedByMotion = false;
  },

  checkAutoClose(event, ctx) {
    const idle = state.t - (ctx.mem.lastMotion ?? -999);
    const delay = state.settings.blindsAutoCloseS;
    if (ctx.mem.openedByMotion && state.garage.target === 1 && idle >= delay) {
      ctx.mem.openedByMotion = false;
      ctx.log(`no motion for ${delay}s → {"blinds":"close"}`);
      ctx.command(TOPICS.BLINDS_CMD, { blinds: 'close' });
    }
  },
});
