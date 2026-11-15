// Garage — the PIR in front of the garage opens the electric blinds.
//   onMotion         motion → open, only for an allowed face (FaceAccess decides;
//                    nothing happens if the alarm is armed or auto is off)
//   onBlindsState    a manual move cancels the automatic close
//   checkAutoClose   every second: close blindsAutoCloseS after the last motion, only if motion opened them
import { defineLambda } from './runtime.js';
import { accessLambda } from './accessLambda.js';
import { state } from '../../core/state.js';
import { TOPICS } from '../../config.js';

export const garageLambda = defineLambda('GarageBlinds', {
  onMotion(event, ctx) {
    ctx.mem.lastMotion = state.t;
    if (state.security.armed) { ctx.log('system armed → blinds stay closed'); return; }
    if (state.settings.autoBlinds && state.garage.target < 1) {
      ctx.log('motion → asks FaceAccess to open the blinds');
      if (accessLambda.onOpenRequest({ source: 'motion' }, { quiet: true })) ctx.mem.openedByMotion = true;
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
