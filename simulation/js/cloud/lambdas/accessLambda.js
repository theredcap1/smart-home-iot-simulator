// Garage access by face. Face recognition runs all the time (net/faceWatch.js
// publishes home/garage/face every SIM.FACE_POLL_S s while someone is in view);
// the blinds only OPEN for an allowed face: when one appears, or when someone asks while it is in view.
//   onFace         each home/garage/face message: remember who is in front of the camera;
//                  an allowed face that just appeared asks onOpenRequest({source:'face'})
//   onOpenRequest  a request to open the blinds (face, dashboard, 3D click, garage motion):
//                    allowed person   → {"blinds":"open"} (or the asked position), SNS "welcome",
//                                       AccessEvents GRANTED
//                    denied / unknown → blinds stay closed, SNS "access denied", AccessEvents DENIED
//                    nobody in view   → blinds stay closed (no face to check)
// A face counts as "in view" for SIM.FACE_FRESH_S real seconds after it was last reported.
// Closing is never checked. settings.faceAccess = false turns the check off (anyone can open).
import { defineLambda } from './runtime.js';
import { sns, dynamodb } from '../storage.js';
import { state, changed, currentFace } from '../../core/state.js';
import { TOPICS } from '../../config.js';

const pct = s => `${Math.round(Math.max(0, s) * 100)} %`;

export const accessLambda = defineLambda('FaceAccess', {
  onFace(event, ctx) {
    const prev = state.access.seen;
    const before = currentFace();                    // read BEFORE overwriting: was someone already in view?
    const seen = state.access.seen = {
      name: event.known ? event.name : 'Unknown person',
      known: !!event.known,
      allowed: !!(event.known && event.allowed),
      similarity: event.similarity,
      seenAt: Date.now(),
    };
    if (!prev || prev.name !== seen.name || prev.allowed !== seen.allowed) changed();

    // An allowed face that just APPEARED opens the blinds by itself (once per appearance,
    // not on every 1 s report, so closing them while you stand there keeps them closed).
    const appeared = !before || before.name !== seen.name || !before.allowed;
    if (seen.allowed && appeared && state.settings.faceAccess && state.garage.target < 1) {
      ctx.log(`${seen.name} appeared at the garage → asks to open the blinds`);
      accessLambda.onOpenRequest({ source: 'face' });
    }
  },

  /** event: { position: 0–100, source: 'face' | 'dashboard' | 'click' | 'motion' }. Returns true if it opens. */
  onOpenRequest(event, ctx) {
    const position = event.position ?? 100;
    const cmd = position >= 100 ? { blinds: 'open', source: 'face' } : { position, source: 'face' };
    const quietDeny = event.source === 'motion';     // a passer-by must not spam "access denied"

    if (!state.settings.faceAccess) {
      ctx.log(`open requested (${event.source}), face check is off → ${JSON.stringify(cmd)}`);
      ctx.command(TOPICS.BLINDS_CMD, cmd);
      return true;
    }

    const face = currentFace();
    const decide = (allowed, name, action, similarity = 0) => {
      state.access.last = { name, allowed, similarity, at: state.t, action };
      changed();
    };

    if (!face) {
      ctx.log(`open requested (${event.source}), nobody in front of the camera → blinds stay closed`);
      if (!quietDeny) {
        sns.notify('Access denied', 'Nobody in front of the garage camera. Garage stays closed.', 'block');
        dynamodb.putItem('AccessEvents', { type: 'DENIED', detail: 'No face' });
        decide(false, 'No face', 'garage kept closed');
      }
      return false;
    }

    if (face.allowed) {
      ctx.log(`open requested (${event.source}), ${face.name} recognised (${pct(face.similarity)}) → ${JSON.stringify(cmd)}`);
      ctx.command(TOPICS.BLINDS_CMD, cmd);
      sns.notify('Welcome home', `${face.name} recognised (${pct(face.similarity)}) — garage opening`, 'smile');
      dynamodb.putItem('AccessEvents', { type: 'GRANTED', detail: face.name });
      decide(true, face.name, 'garage opened', face.similarity);
      return true;
    }

    const why = face.known ? 'not allowed in' : 'not a known person';
    ctx.log(`open requested (${event.source}), ${face.name} (${why}) → access denied, garage stays closed`);
    if (!quietDeny) {
      sns.notify('Access denied', `${face.name} at the garage — ${why}. Garage stays closed.`, 'block');
      dynamodb.putItem('AccessEvents', { type: 'DENIED', detail: face.name });
      decide(false, face.name, 'garage kept closed', face.similarity);
    }
    return false;
  },
});
