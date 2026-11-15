// Garage access by face — triggered by each home/garage/face message (the
// camera reports the face it sees, every SIM.FACE_POLL_S seconds).
//   allowed person  → {"blinds":"open"} to the garage + {"light":"on"} (LED lamp),
//                     SNS "welcome", AccessEvents GRANTED
//   denied / unknown → nothing opens, SNS "access denied", AccessEvents DENIED
//   checkClose       every second: lowers the blinds SIM.FACE_CLOSE_S after the
//                    allowed person was last seen (only if a face opened them)
// The same decision for the same person is not repeated within SIM.FACE_REPEAT_S
// (they are still standing in front of the camera). Turned off with settings.faceAccess.
import { defineLambda } from './runtime.js';
import { sns, dynamodb } from '../storage.js';
import { state, changed } from '../../core/state.js';
import { TOPICS, SIM } from '../../config.js';

const pct = s => `${Math.round(Math.max(0, s) * 100)} %`;

export const accessLambda = defineLambda('FaceAccess', {
  onFace(event, ctx) {
    const name = event.known ? event.name : 'Unknown person';
    const allowed = !!(event.known && event.allowed);
    if (allowed) ctx.mem.lastAllowedAt = state.t;

    const last = ctx.mem.last;
    if (last && last.name === name && last.allowed === allowed && state.t - last.at < SIM.FACE_REPEAT_S) return;
    ctx.mem.last = { name, allowed, at: state.t };

    if (!state.settings.faceAccess) {
      ctx.log(`${name} seen, face access is off → nothing done`);
      state.access.last = { name, allowed, similarity: event.similarity, at: state.t, action: 'face access off' };
      changed();
      return;
    }

    if (allowed) {
      ctx.log(`${name} recognised (${pct(event.similarity)}) → {"blinds":"open"} + {"light":"on"}`);
      if (state.garage.target < 1) ctx.command(TOPICS.BLINDS_CMD, { blinds: 'open', source: 'face' });
      if (!state.room.light) ctx.command(TOPICS.LIGHT_CMD, { light: 'on', source: 'face' });
      ctx.mem.openedByFace = true;
      sns.notify('🙂 Welcome home', `${name} recognised (${pct(event.similarity)}) — garage opening, light on`);
      dynamodb.putItem('AccessEvents', { type: 'GRANTED', detail: name });
      state.access.last = { name, allowed, similarity: event.similarity, at: state.t, action: 'garage opened, light on' };
    } else {
      const why = event.known ? 'not allowed in' : 'not a known person';
      ctx.log(`${name} (${why}) → access denied, garage stays closed`);
      sns.notify('⛔ Access denied', `${name} at the garage — ${why}. Garage stays closed.`);
      dynamodb.putItem('AccessEvents', { type: 'DENIED', detail: name });
      state.access.last = { name, allowed, similarity: event.similarity, at: state.t, action: 'garage kept closed' };
    }
    changed();
  },

  checkClose(event, ctx) {
    if (!ctx.mem.openedByFace || state.garage.target !== 1) return;
    if (state.t - (ctx.mem.lastAllowedAt ?? -999) < SIM.FACE_CLOSE_S) return;
    ctx.mem.openedByFace = false;
    ctx.log(`nobody allowed seen for ${SIM.FACE_CLOSE_S}s → {"blinds":"close"}`);
    ctx.command(TOPICS.BLINDS_CMD, { blinds: 'close', source: 'face' });
  },
});
