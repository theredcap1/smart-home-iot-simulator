// Garage — the PIR in front of the garage opens the roller shutter.
//   onMotion         motion → open (unless the alarm is armed)
//   onShutterState   a manual open/close cancels the automatic close
//   checkAutoClose   every second: close N s after the last motion, only if motion opened it
import { defineLambda } from './runtime.js';
import { state } from '../../core/state.js';
import { TOPICS, SIM } from '../../config.js';

export const garageLambda = defineLambda('GarageShutter', {
  onMotion(event, ctx) {
    ctx.mem.lastMotion = state.t;
    if (state.security.armed) { ctx.log('system armed → shutter stays closed'); return; }
    if (state.settings.autoShutter && state.garage.target === 0) {
      ctx.mem.openedByMotion = true;
      ctx.log('motion → {"shutter":"open"}');
      ctx.command(TOPICS.SHUTTER_CMD, { shutter: 'open' });
    }
  },

  onShutterState(event, ctx) {
    if (event.source === 'manual') ctx.mem.openedByMotion = false;
  },

  checkAutoClose(event, ctx) {
    const idle = state.t - (ctx.mem.lastMotion ?? -999);
    if (ctx.mem.openedByMotion && state.garage.target === 1 && idle >= SIM.GARAGE_AUTOCLOSE_S) {
      ctx.mem.openedByMotion = false;
      ctx.log(`no motion for ${SIM.GARAGE_AUTOCLOSE_S}s → {"shutter":"close"}`);
      ctx.command(TOPICS.SHUTTER_CMD, { shutter: 'close' });
    }
  },
});
