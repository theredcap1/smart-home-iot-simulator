// ============================================================================
// Camera & face recognition — ONE camera system for the dashboard.
//
//  • No address, or CCTV.simulatedIp → the simulator's own CCTV camera
//    (frames rendered from the 3D scene, sent over the dashboard link).
//  • Your camera's IP → the local camera bridge (tools/serve.py, /api/camera)
//    finds the stream and starts FaceCam (Hardware/IP camera) on it. The
//    picture shown is FaceCam's annotated stream (face boxes + names) and the
//    side panel lists who is recognised, live.
//  • The bridge only exists when the app runs on this computer (start.bat).
//    On the hosted site, an exact stream URL (Advanced) can still be shown
//    directly, without face recognition.
// The chosen address is remembered in this browser.
// ============================================================================
import { CCTV } from '../config.js';
import { escapeHtml } from '../core/format.js';
import { $, setPill } from '../ui/dom.js';
import { link, requestCctv } from './link.js';

const STORE_KEY = 'smart-home:camera';
const POLL_MS = 2000;
const HOST_RE = /^[A-Za-z0-9.-]{1,253}(:\d{1,5})?$/;

let cfg = load();            // { ip, url }  (both empty = simulated camera)
let bridge = null;           // last GET /api/camera answer, null = no bridge
let visible = true;          // camera section on screen (updated by an IntersectionObserver)
let simTimer = null;

function load() {
  try { return { ip: '', url: '', ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') }; } catch { return { ip: '', url: '' }; }
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(cfg)); } catch { /* private mode: keep it for this visit */ }
}
const simulated = () => !cfg.ip && !cfg.url || cfg.ip === CCTV.simulatedIp;
// An https page may load an http stream from THIS computer (127.x.x.x / localhost): browsers treat
// loopback as secure. That is how the hosted site shows FaceCam (http://127.0.0.1:8090/stream.mjpg).
const isLoopbackUrl = u => { try { const { protocol, hostname: h } = new URL(u); return /^https?:$/.test(protocol) && (h === 'localhost' || /^127\./.test(h)); } catch { return false; } };
const directAllowed = u => !!u && (location.protocol !== 'https:' || isLoopbackUrl(u));
const message = html => { $('camMsg').innerHTML = html; };
const showImg = src => { const img = $('camImg'); if (src) { if (img.getAttribute('src') !== src) img.src = src; } else img.removeAttribute('src'); };

// ---------------- bridge (tools/serve.py) ----------------
async function api(path = '', body) {
  const res = await fetch('/api/camera' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!res.ok && res.status !== 403) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
async function poll() {
  try { bridge = await api(); } catch { bridge = null; }
  render();
}

// ---------------- real garage (FaceCam on this computer → MQTT → ESP32) ----------------
// FaceCam decides and publishes; this row only arms/disarms it and shows the door state it reports.
// Works from the hosted site too: FaceCam allows this page's origin (web.allowed_origins).
let fcGarage = null;         // last garage status from FaceCam's /status.json, null = no FaceCam here
let fcPresence = null;       // who is in front of the camera (FaceCam's smoothed answer)

function faceCamBase() {
  if (bridge?.running && bridge.facecamPort) return `${location.protocol}//${location.hostname}:${bridge.facecamPort}`;
  // FaceCam started by hand (run.bat), also when the page is served by start.bat without it running there
  if (isLoopbackUrl(cfg.url)) { try { return new URL(cfg.url).origin; } catch { /* bad url */ } }
  return null;
}

function renderGarage() {
  const box = $('realGarage');
  const g = fcGarage;
  box.hidden = !g;
  if (!g) return;
  let text, kind = '';
  if (!g.armed) text = 'Disarmed';
  else if (!g.connected) { text = 'Armed · connecting…'; kind = 'y'; }
  else if (g.esp32 === 'offline') { text = 'Armed · ESP32 offline'; kind = 'r'; }
  else if (g.esp32 === 'checking') { text = 'Armed · checking ESP32…'; kind = 'y'; }
  else if (g.door_state === 'open') { text = 'Armed · door OPEN'; kind = 'g'; }
  else if (g.door_state === 'closed') { text = 'Armed · door closed'; kind = 'g'; }
  else { text = 'Armed · ESP32 online'; kind = 'g'; }
  setPill('realGarageState', text, kind);
  const p = fcPresence;
  const who = p?.state === 'allowed' ? `${p.name} is in front of the camera (${Math.round(p.similarity * 100)} %). `
    : p?.state === 'looking' ? 'A face is in view but not usable: face the camera. '
    : p?.state === 'denied' ? `${p.name} is in front (not allowed). `
    : p?.state === 'unknown' ? 'An unknown person is in front. ' : '';
  let how = !g.armed
    ? 'Faces are recognised, but the garage will not open.'
    : g.auto_close ? `Opens for an allowed face, closes ${g.close_after_s} s after they leave the picture.`
      : 'Opens for an allowed face. Closing is manual.';
  if (g.armed && g.esp32 === 'offline') how = 'The ESP32 has not been heard from: commands are sent but nothing will move.';
  else if (g.armed && g.last_ack === 'none') how = 'The last command was sent, but the ESP32 did not confirm it.';
  $('realGarageSub').textContent = who + how;
  const btn = $('realGarageBtn');
  btn.textContent = g.armed ? 'Disarm' : 'Arm';
  btn.dataset.armed = String(!!g.armed);
}

async function pollGarage() {
  const base = faceCamBase();
  if (!base) { fcGarage = null; renderGarage(); return; }
  try {
    const res = await fetch(`${base}/status.json`, { cache: 'no-store' });
    const st = await res.json();
    fcGarage = st.garage || null;
    fcPresence = st.presence || null;
  } catch { fcGarage = null; fcPresence = null; }
  renderGarage();
}

async function toggleGarage() {
  const base = faceCamBase();
  if (!base || !fcGarage) return;
  const arming = !fcGarage.armed;
  if (arming && !confirm('Arm the real garage?\n\nAn allowed face in front of the camera will open it (the ESP32 gate LED turns on).')) return;
  const btn = $('realGarageBtn');
  btn.disabled = true;
  $('camErr').textContent = '';
  try {
    const res = await fetch(`${base}/garage/${arming ? 'arm' : 'disarm'}`, { method: 'POST' });
    const out = await res.json();
    if (out.ok) fcGarage = out.garage; else $('camErr').textContent = `Could not ${arming ? 'arm' : 'disarm'}: ${out.error || res.status}`;
  } catch (err) {
    $('camErr').textContent = `FaceCam did not answer (${err.message}). Is run.bat running?`;
  } finally {
    btn.disabled = false;
    renderGarage();
  }
}

// ---------------- simulated camera frames ----------------
function startSim() {
  if (simTimer) return;
  link.onFrame = m => { if (simulated()) { showImg(m.url); message(''); setPill('camStatus', '● LIVE · simulated', 'g'); } };
  requestCctv();
  simTimer = setInterval(requestCctv, 1000);
}
function stopSim() {
  clearInterval(simTimer);
  simTimer = null;
  link.onFrame = null;
}

// ---------------- rendering ----------------
function faceRing(pct, ok) {
  return `<span class="mini-ring ${ok ? 'ok' : ''}" style="--p:${Math.round(pct)}"><span>${Math.round(pct)}%</span></span>`;
}

function renderFaces(st) {
  const rec = st?.recognition, gal = st?.gallery;
  if (!st) {
    $('faceList').innerHTML = `<div class="muted small">${simulated()
      ? 'Face recognition runs on a real camera: type its IP address above.'
      : 'Starting face recognition…'}</div>`;
    $('faceStats').textContent = '';
    $('galleryList').innerHTML = '';
    $('galleryCount').textContent = '';
    return;
  }
  const faces = rec?.faces || [];
  $('faceStats').textContent = `${st.camera?.fps ?? 0} fps · ${rec?.inference_ms ?? 0} ms`;
  $('faceList').innerHTML = faces.length ? faces.map(f => `
      <div class="face ${f.known ? (f.allowed ? 'allowed' : 'denied') : 'unknown'}">
        ${faceRing(Math.max(0, f.similarity) * 100, f.known && f.allowed)}
        <div><b>${escapeHtml(f.known ? f.name : 'Unknown person')}</b>
        <div class="muted small">${f.known ? (f.allowed ? 'Known · may open the garage' : 'Known · not allowed in') : 'Not in the list of known people'}</div></div>
      </div>`).join('')
    : `<div class="muted small">${rec?.error ? escapeHtml(rec.error) : 'Nobody in view right now.'}</div>`;
  const names = gal?.names || [];
  $('galleryCount').textContent = names.length ? `${names.length}` : '';
  $('galleryList').innerHTML = names.length
    ? names.map(n => `<span class="chip ${n.allow ? 'ok' : 'no'}">${n.allow ? '✓' : '✕'} ${escapeHtml(n.name)}</span>`).join('')
    : '<span class="muted small">Nobody yet — add people with <code>enroll.bat</code> (see the README).</span>';
}

function render() {
  $('camStop').hidden = simulated();
  const st = bridge?.status || null;
  $('camLog').textContent = bridge?.log?.join('\n') || (bridge ? '(no output yet)' : 'Camera service not available here.');

  if (simulated()) {
    $('camFoot').textContent = `Simulated camera in the front yard (${CCTV.simulatedIp}).`;
    renderFaces(null);
    if (!link.online) {
      stopSim(); showImg('');
      setPill('camStatus', 'offline', 'r');
      message('The simulated camera lives in the 3D view: <a href="index.html" target="smart-home-sim">open it</a> in another tab.');
    } else if (visible) startSim(); else stopSim();
    return;
  }
  stopSim();

  // real camera without the local bridge (hosted site / other server): direct stream only
  if (!bridge) {
    renderFaces(null);
    $('faceList').innerHTML = '<div class="muted small">Face recognition needs the app running on your computer (start.bat).</div>';
    if (directAllowed(cfg.url)) {
      const local = isLoopbackUrl(cfg.url);
      showImg(cfg.url); setPill('camStatus', local ? '● LIVE · this computer' : '● direct stream', local ? 'g' : 'y'); message('');
      $('camFoot').innerHTML = local
        ? `Stream from this computer <code>${escapeHtml(cfg.url)}</code> — keep FaceCam running (<code>run.bat</code>); recognition is drawn on the picture.`
        : `Direct stream <code>${escapeHtml(cfg.url)}</code> — no face recognition.`;
    } else {
      showImg(''); setPill('camStatus', 'needs start.bat', 'y');
      message('To use your own camera <b>with face recognition</b>, start the app on your computer with <b>start.bat</b>, '
        + 'open <code>http://localhost:8080/dashboard.html</code> and connect the camera there.');
      $('camFoot').textContent = '';
    }
    return;
  }

  const facecam = `${location.protocol}//${location.hostname}:${bridge.facecamPort}/stream.mjpg`;
  $('camFoot').innerHTML = bridge.url ? `Camera stream <code>${escapeHtml(bridge.url)}</code> · face recognition on this computer` : '';
  if (!bridge.installed) {
    showImg(''); setPill('camStatus', 'setup needed', 'r');
    message('Face recognition is not installed yet. Run <code>Hardware/IP camera/setup.bat</code> once, then press Connect again.');
  } else if (bridge.busy) {
    showImg(''); setPill('camStatus', 'looking for the camera…', 'y'); message('Looking for the camera on your network…');
  } else if (!bridge.running) {
    showImg(''); setPill('camStatus', bridge.error ? 'stopped' : 'not connected', bridge.error ? 'r' : '');
    message(bridge.error ? `${escapeHtml(bridge.error)}. Press Connect to try again.` : 'Press Connect to start the camera.');
  } else if (!st) {
    showImg(''); setPill('camStatus', 'starting face recognition…', 'y'); message('Starting face recognition (the first start can take ~20 s)…');
  } else if (!st.camera?.connected) {
    showImg(''); setPill('camStatus', 'connecting to the camera…', 'y');
    message(`Waiting for the camera…${st.camera?.error ? `<br><span class="small">${escapeHtml(st.camera.error)}</span>` : ''}`);
  } else {
    showImg(facecam); setPill('camStatus', '● LIVE · face recognition', 'g'); message('');
  }
  renderFaces(st);
}

// ---------------- actions ----------------
async function connect(e) {
  e.preventDefault();
  const ip = $('camIp').value.trim(), url = $('camUrl').value.trim();
  $('camErr').textContent = '';
  if (!ip && !url) { $('camErr').textContent = 'Type the IP address shown by your camera app, e.g. 192.168.1.3'; return; }
  if (url && !/^(https?|rtsp):\/\//.test(url)) { $('camErr').textContent = 'The stream URL must start with http://, https:// or rtsp://'; return; }
  if (!url && !HOST_RE.test(ip)) { $('camErr').textContent = 'That doesn’t look like an IP address (example: 192.168.1.3 or 192.168.1.3:8080).'; return; }
  cfg = { ip: url ? '' : ip, url };
  save();
  if (simulated()) { render(); return; }
  if (!bridge) { render(); return; }
  $('camConnect').disabled = true;
  bridge = { ...bridge, busy: true }; render();
  try {
    const r = await api('', url ? { url } : { ip });
    if (!r.ok) $('camErr').textContent = r.error || 'Could not connect';
  } catch (err) {
    $('camErr').textContent = `The camera helper did not answer (${err.message}).`;
  } finally {
    $('camConnect').disabled = false;
    poll();
    pollGarage();
  }
}

async function useSimulated() {
  cfg = { ip: '', url: '' };
  save();
  $('camIp').value = ''; $('camUrl').value = ''; $('camErr').textContent = '';
  showImg('');                               // close FaceCam's stream before stopping it
  if (bridge?.running) { try { await api('/stop', {}); } catch { /* ignore */ } }
  poll();
}

export function initCctv() {
  $('camIp').value = cfg.ip || '';
  $('camUrl').value = cfg.url || '';
  $('camForm').addEventListener('submit', connect);
  $('camUseSim').addEventListener('click', useSimulated);
  $('camStop').addEventListener('click', useSimulated);
  $('realGarageBtn').addEventListener('click', toggleGarage);
  setInterval(pollGarage, POLL_MS);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; render(); }).observe($('camera'));
  setInterval(poll, POLL_MS);
  poll().then(() => {
    // the server remembered a camera (it reconnects it at start): show it here too
    if (bridge?.running && simulated()) { cfg = { ip: bridge.ip || '', url: bridge.ip ? '' : bridge.url || '' }; save(); $('camIp').value = cfg.ip; render(); }
  });
}
