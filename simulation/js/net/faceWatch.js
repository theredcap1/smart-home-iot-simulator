// ============================================================================
// Garage camera → MQTT, every SIM.FACE_POLL_S seconds (recognition runs all the time).
// Reads FaceCam's live recognition (through the local camera bridge,
// GET /api/camera, see tools/facecam_bridge.py) and publishes the face it sees
// as the garage camera's telemetry:
//   home/garage/face  {"name", "known", "allowed", "similarity"}
// An allowed face wins over others in the frame. Nobody in view = no message.
// The FaceAccess Lambda remembers it and checks it when someone asks to open the blinds.
//
// Only active when the simulator is served by start.bat (http): the camera
// bridge does not exist on the hosted site.
// ============================================================================
import { state, changed } from '../core/state.js';
import { every, clearEvery } from '../core/timers.js';
import { publish } from '../cloud/iotCore.js';
import { createLogger } from '../core/logger.js';
import { TOPICS, SIM } from '../config.js';

const log = createLogger('net:face');

/** The face that matters most: an allowed one first, then known, then the most similar. */
export function pickFace(faces) {
  const rank = f => (f.known && f.allowed ? 2 : f.known ? 1 : 0);
  return [...faces].sort((a, b) => rank(b) - rank(a) || b.similarity - a.similarity)[0] || null;
}

async function poll() {
  let res;
  try {
    res = await fetch('/api/camera', { cache: 'no-store' });
  } catch {
    return;                                    // server stopped: try again next time
  }
  if (!res.ok) {                               // no camera bridge on this server: stop polling
    state.access.watching = 'unavailable';
    changed();
    return 'stop';
  }
  const b = await res.json();
  const cam = b.status?.camera;
  const watching = b.running && cam?.connected ? 'watching' : b.running ? 'starting' : 'off';
  if (state.access.watching !== watching) { state.access.watching = watching; changed(); }
  if (watching !== 'watching') return;
  const face = pickFace(b.status.recognition?.faces || []);
  if (!face) return;
  log(`${face.known ? face.name : 'unknown'} ${face.similarity}`);
  publish(TOPICS.FACE, { name: face.name, known: !!face.known, allowed: !!face.allowed, similarity: face.similarity });
}

export function startFaceWatch() {
  if (location.protocol !== 'http:') { state.access.watching = 'unavailable'; return; }
  const tick = async () => { if (await poll() === 'stop') clearEvery(id); };
  const id = every(SIM.FACE_POLL_S * 1000, tick);
  tick();
}
