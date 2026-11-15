// ============================================================================
// Garage camera → MQTT, every SIM.FACE_POLL_S seconds (recognition runs all the time).
// Reads what FaceCam sees through the local camera bridge (tools/serve.py, start.bat):
//   GET /api/camera/face  → {facecam, connected, faces:[{name, known, allowed, similarity}]}
// and publishes the face that matters as the garage camera's telemetry:
//   home/garage/face  {"name", "known", "allowed", "similarity"}
// An allowed face wins over others in the frame. Nobody in view = no message.
// The FaceAccess Lambda remembers it and checks it when someone asks to open the blinds.
//
// Works on the hosted https site too: it reads the bridge on this computer
// (http://127.0.0.1:8080, loopback is allowed from https). The bridge also
// finds a FaceCam started by hand (run.bat), so start.bat just has to be running.
// Never gives up: if the bridge or FaceCam is down it keeps retrying.
// ============================================================================
import { state, changed } from '../core/state.js';
import { every } from '../core/timers.js';
import { publish } from '../cloud/iotCore.js';
import { createLogger } from '../core/logger.js';
import { TOPICS, SIM } from '../config.js';

const log = createLogger('net:face');

/** The face that matters most: an allowed one first, then known, then the most similar. */
export function pickFace(faces) {
  const rank = f => (f.known && f.allowed ? 2 : f.known ? 1 : 0);
  return [...faces].sort((a, b) => rank(b) - rank(a) || b.similarity - a.similarity)[0] || null;
}

/** Where the camera bridge lives: this server on http (start.bat), else this computer's bridge. */
function bridgeUrl() {
  const override = new URLSearchParams(location.search).get('bridge');
  const base = override || (location.protocol === 'http:' ? '' : SIM.FACE_BRIDGE_URL);
  return `${base.replace(/\/$/, '')}/api/camera/face`;
}

const setWatching = w => { if (state.access.watching !== w) { state.access.watching = w; changed(); } };

let busy = false;
async function poll() {
  if (busy) return;                              // a slow answer must not pile up requests
  busy = true;
  try {
    let b;
    try {
      const res = await fetch(bridgeUrl(), { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      b = await res.json();
    } catch {
      setWatching('unavailable');                // start.bat is not running (yet): keep trying
      return;
    }
    if (!b.facecam) return setWatching('off');   // bridge is up, FaceCam is not
    if (!b.connected) return setWatching('starting');
    setWatching('watching');
    const face = pickFace(b.faces || []);
    if (!face) return;
    log(`${face.known ? face.name : 'unknown'} ${face.similarity}`);
    publish(TOPICS.FACE, { name: face.name ?? '', known: !!face.known, allowed: !!face.allowed, similarity: face.similarity });
  } finally {
    busy = false;
  }
}

export function startFaceWatch() {
  every(SIM.FACE_POLL_S * 1000, poll);
  poll();
}
