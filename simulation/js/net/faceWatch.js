// ============================================================================
// Garage camera → MQTT, every SIM.FACE_POLL_S seconds.
// Reads FaceCam's live recognition and publishes who is in front of the garage
// camera as the camera's telemetry:
//   home/garage/face  {"name", "known", "allowed", "similarity"}
// The FaceAccess Lambda decides what happens (cloud/lambdas/accessLambda.js).
//
// Where FaceCam is read from, in this order:
//   1. the local camera bridge (GET /api/camera, tools/facecam_bridge.py), when the app runs
//      with start.bat and the bridge started FaceCam;
//   2. FaceCam directly on this computer: http://127.0.0.1:8090/status.json (the port of the
//      loopback camera URL saved by the dashboard, if any). A page served over https may read
//      loopback (browsers treat it as secure) and FaceCam allows this site's origin, so this
//      also works on the hosted site. Chrome may ask once to allow local-network access.
//
// What is published is FaceCam's smoothed `presence` (allowed / denied / unknown), not one raw
// frame: a single frame flickers (0.46-0.74 for the same person, 0.05 when they look away).
// Nobody in view, or a face that is not usable (turned away, blurred) = no message.
// ============================================================================
import { state, changed } from '../core/state.js';
import { every } from '../core/timers.js';
import { publish } from '../cloud/iotCore.js';
import { createLogger } from '../core/logger.js';
import { TOPICS, SIM } from '../config.js';

const log = createLogger('net:face');

const CAMERA_STORE = 'smart-home:camera';      // written by dashboard/cctv.js
const DEFAULT_FACECAM = 'http://127.0.0.1:8090';
const RETRY_TICKS = 5;                         // while FaceCam is unreachable, try only every Nth tick

const isLoopbackHost = h => h === 'localhost' || /^127\./.test(h);

/** The face that matters most: an allowed one first, then known, then the most similar. */
export function pickFace(faces) {
  const rank = f => (f.known && f.allowed ? 2 : f.known ? 1 : 0);
  return [...faces].sort((a, b) => rank(b) - rank(a) || b.similarity - a.similarity)[0] || null;
}

/** What to publish for one FaceCam status, or null (nobody / not usable / not sure yet). */
export function faceFromStatus(st) {
  const p = st?.presence;
  if (p) {                                     // current FaceCam: the smoothed answer
    if (p.state === 'allowed') return { name: p.name, known: true, allowed: true, similarity: p.similarity };
    if (p.state === 'denied') return { name: p.name, known: true, allowed: false, similarity: p.similarity };
    if (p.state === 'unknown') return { name: null, known: false, allowed: false, similarity: p.similarity };
    return null;                               // none | looking
  }
  // older FaceCam without presence: fall back to the raw frame (usable faces only when it says so)
  const face = pickFace((st?.recognition?.faces || []).filter(f => f.usable !== false));
  return face ? { name: face.name, known: !!face.known, allowed: !!face.allowed, similarity: face.similarity } : null;
}

function directBase() {
  try {
    const saved = JSON.parse(localStorage.getItem(CAMERA_STORE) || '{}');
    if (saved.url) {
      const u = new URL(saved.url);
      if (/^https?:$/.test(u.protocol) && isLoopbackHost(u.hostname)) return u.origin;
    }
  } catch { /* storage blocked or bad url: use the default */ }
  return DEFAULT_FACECAM;
}

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** → { status, via } or { off: true } (bridge there but FaceCam not started) or null (unreachable). */
async function readFaceCam() {
  let bridgeOff = false;
  if (location.protocol === 'http:') {
    try {
      const b = await getJson('/api/camera');
      if (b.running) return { status: b.status, via: 'bridge' };
      bridgeOff = true;
    } catch { /* no bridge on this server */ }
  }
  try {
    return { status: await getJson(`${directBase()}/status.json`), via: 'direct' };
  } catch {
    return bridgeOff ? { off: true } : null;
  }
}

function setWatching(value) {
  if (state.access.watching !== value) { state.access.watching = value; changed(); }
}

let skip = 0;

async function poll() {
  if (skip > 0) { skip--; return; }
  const r = await readFaceCam();
  if (!r) { setWatching('unavailable'); skip = RETRY_TICKS; return; }
  if (r.off) { setWatching('off'); skip = RETRY_TICKS; return; }

  const st = r.status;
  const cam = st?.camera;
  const watching = cam?.connected ? 'watching' : 'starting';
  setWatching(watching);
  if (watching !== 'watching') return;

  const face = faceFromStatus(st);
  if (!face) return;
  log(`${face.known ? face.name : 'unknown'} ${face.similarity} (${r.via})`);
  publish(TOPICS.FACE, face);
}

export function startFaceWatch() {
  const tick = () => poll().catch(err => log.warn?.('poll failed', err));
  every(SIM.FACE_POLL_S * 1000, tick);
  tick();
}
