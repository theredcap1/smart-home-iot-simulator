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
import { bus } from '../core/bus.js';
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
let lastFaces = [];          // faces from the last status (for "name this face")
let enrollState = null;      // { name, allow, image } while the enroll form is open
let galleryEditing = false;  // don't replace the gallery rows while someone edits them
const galleryDrafts = {};    // name -> in-progress name/allow edits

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
const FACE_API = {
  '/enroll': '/api/enroll',
  '/faces/remove': '/api/gallery/remove',
  '/faces/allow': '/api/gallery/allow',
  '/faces/rename': '/api/gallery/rename',
  '/faces/sync': '/api/gallery/sync',
};
async function cameraApi(path, body) {
  // Prefer the local bridge. If it is running older code (404) or the page is
  // hosted elsewhere (403), talk to FaceCam's own HTTP API on this computer.
  let lastError = null;
  try {
    const r = await api(path, body);
    if (r.ok) return r;
    lastError = new Error(r.error || 'Request failed');
  } catch (err) { lastError = err; }

  const facePath = FACE_API[path];
  if (facePath && bridge?.facecamPort) {
    const url = `http://127.0.0.1:${bridge.facecamPort}${facePath}`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      });
      if (res.ok) {
        const r = await res.json();
        if (r.ok) return r;
        lastError = new Error(r.error || 'Request failed');
      } else if (res.status !== 404) {
        lastError = new Error(`HTTP ${res.status}`);
      }
    } catch { /* keep the bridge error */ }
  }
  const detail = lastError?.message || 'Request failed';
  throw new Error(/404|not found/i.test(detail)
    ? `${detail} — restart start.bat AND FaceCam (run.bat), then reconnect the camera`
    : detail);
}
/** Freeze the current FaceCam frame so an unknown face can be enrolled later. */
async function snapshotBase64() {
  if (!bridge?.facecamPort) return null;
  const url = `http://127.0.0.1:${bridge.facecamPort}/snapshot.jpg`;
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch { return null; }
}
function fileBase64(file) {
  if (!file) return Promise.resolve('');
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}
async function poll() {
  try { bridge = await api(); } catch { bridge = null; }
  render();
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
  const faces = rec?.faces || [];
  lastFaces = faces;
  if (!st) {
    galleryEditing = false;
    $('faceList').innerHTML = `<div class="muted small">${simulated()
      ? 'Face recognition runs on a real camera: type its IP address above.'
      : 'Starting face recognition…'}</div>`;
    $('faceStats').textContent = '';
    $('galleryList').innerHTML = '';
    $('galleryCount').textContent = '';
    return;
  }
  $('faceStats').textContent = `${st.camera?.fps ?? 0} fps · ${rec?.inference_ms ?? 0} ms`;
  $('faceList').innerHTML = faces.length ? faces.map((f, i) => `
      <div class="face ${f.known ? (f.allowed ? 'allowed' : 'denied') : 'unknown'}">
        ${faceRing(Math.max(0, f.similarity) * 100, f.known && f.allowed)}
        <div><b>${escapeHtml(f.known ? f.name : 'Unknown person')}</b>
        <div class="muted small">${f.known ? (f.allowed ? 'Known · may open the garage' : 'Known · not allowed in') : 'Not in the list of known people'}</div></div>
        ${f.known ? '' : `<button type="button" class="linkish name-face" data-index="${i}">Name this face →</button>`}
      </div>`).join('')
    : `<div class="muted small">${rec?.error ? escapeHtml(rec.error) : 'Nobody in view right now.'}</div>`;

  const names = gal?.names || [];
  $('galleryCount').textContent = names.length ? `${names.length}` : '';
  if (galleryEditing) return;                      // keep in-progress edits intact
  $('galleryList').innerHTML = names.length
    ? names.map(n => {
      const draft = galleryDrafts[n.name] || { name: n.name, allow: n.allow };
      return `<div class="face-row" data-name="${escapeHtml(n.name)}">
        <div class="face-edit">
          <input class="face-name" value="${escapeHtml(draft.name)}" aria-label="Name for ${escapeHtml(n.name)}">
          <input class="face-image" type="file" accept="image/*" aria-label="Photo for ${escapeHtml(n.name)}">
        </div>
        <button type="button" class="state-btn ${draft.allow ? 'on' : ''}" data-act="allow">${draft.allow ? 'Allowed' : 'Denied'}</button>
        <button type="button" class="linkish" data-act="rename">Save name</button>
        <button type="button" class="linkish danger" data-act="delete">Delete</button>
      </div>`;
    }).join('')
    : '<div class="muted small">Nobody yet — let the camera scan a face, then click “Name this face →”.</div>';
}

// ---------------- face enrollment / gallery editing ----------------
function setEnrollAllow(on) {
  if (enrollState) enrollState.allow = on;
  $('enrollAllow').querySelectorAll('button').forEach(b => b.classList.toggle('on', (b.dataset.v === '1') === on));
}

function closeEnroll() {
  enrollState = null;
  $('enrollForm').hidden = true;
  $('enrollErr').textContent = '';
  $('enrollImage').value = '';
}

function openEnroll(index) {
  const face = index === undefined ? null : lastFaces[index];
  enrollState = { name: '', allow: true, image: null };
  $('enrollName').value = '';
  $('enrollImage').value = '';
  $('enrollErr').textContent = '';
  setEnrollAllow(true);
  $('enrollForm').hidden = false;
  $('enrollName').focus();
  if (face && !face.known) snapshotBase64().then(b64 => { if (enrollState) enrollState.image = b64; });
}

async function submitEnroll(e) {
  e.preventDefault();
  if (!bridge || !enrollState) { $('enrollErr').textContent = 'The camera service is not connected.'; return; }
  const name = $('enrollName').value.trim();
  if (!name) { $('enrollErr').textContent = 'Give this person a name first.'; return; }
  const payload = { name, allow: enrollState.allow };
  const chosen = $('enrollImage').files?.[0];
  const image = chosen ? await fileBase64(chosen) : enrollState.image;
  if (image) payload.image_base64 = image;
  const button = $('enrollSave');
  button.disabled = true;
  try {
    const r = await cameraApi('/enroll', payload);
    bus.emit('toast', {
      title: `Enrolled ${r.name || name}`,
      sub: `AWS Rekognition · garage ${r.allow ? 'allowed' : 'denied'}`,
      kind: 'ok',
    });
    closeEnroll();
    poll();
  } catch (err) {
    $('enrollErr').textContent = err.message;
  } finally {
    button.disabled = false;
  }
}

function rowOf(el) { return el.closest('.face-row'); }

async function galleryAction(e) {
  const button = e.target.closest('button[data-act]');
  if (!button) return;
  const row = rowOf(button);
  if (!row) return;
  const name = row.dataset.name;
  const act = button.dataset.act;
  try {
    if (act === 'allow') {
      const allow = !row.querySelector('.state-btn').classList.contains('on');
      await cameraApi('/faces/allow', { name, allow });
      bus.emit('toast', { title: `${name}: ${allow ? 'allowed' : 'denied'}`, sub: 'Garage access updated in the camera service', kind: 'ok' });
    } else if (act === 'rename') {
      const draft = galleryDrafts[name];
      const newName = (draft?.name ?? row.querySelector('.face-name').value).trim();
      if (!newName) throw new Error('A name is required');
      const payload = { name, new_name: newName };
      if (draft?.image) payload.image_base64 = draft.image;
      const r = await cameraApi('/faces/rename', payload);
      bus.emit('toast', {
        title: `Renamed to ${newName}`,
        sub: r.aws_relabelled ? 'AWS Rekognition label updated' : 'Name updated — choose a photo to also change the AWS label',
        kind: 'ok',
      });
    } else if (act === 'delete') {
      if (!confirm(`Delete ${name} from AWS Rekognition?`)) return;
      await cameraApi('/faces/remove', { name });
      bus.emit('toast', { title: `Deleted ${name}`, sub: 'Removed from AWS Rekognition', kind: 'ok' });
    }
    delete galleryDrafts[name];
    galleryEditing = false;
    poll();
  } catch (err) {
    bus.emit('toast', { title: 'Face update failed', sub: err.message, kind: 'error' });
  }
}

function bindFaceManagement() {
  $('faceList').addEventListener('click', e => {
    const button = e.target.closest('.name-face');
    if (button) openEnroll(+button.dataset.index);
  });
  $('enrollOpen').addEventListener('click', () => openEnroll());
  $('gallerySync').addEventListener('click', async () => {
    if (!bridge) return;
    try {
      const r = await cameraApi('/faces/sync', {});
      bus.emit('toast', { title: 'Rekognition gallery refreshed', sub: `${r.aws_faces ?? 0} face(s) in AWS`, kind: 'ok' });
      poll();
    } catch (err) {
      bus.emit('toast', { title: 'Refresh failed', sub: err.message, kind: 'error' });
    }
  });
  $('enrollCancel').addEventListener('click', closeEnroll);
  $('enrollForm').addEventListener('submit', submitEnroll);
  $('enrollAllow').addEventListener('click', e => {
    const b = e.target.closest('button[data-v]');
    if (b) setEnrollAllow(b.dataset.v === '1');
  });
  const gallery = $('galleryList');
  gallery.addEventListener('focusin', () => { galleryEditing = true; });
  gallery.addEventListener('focusout', e => {
    if (gallery.contains(e.relatedTarget)) return;
    galleryEditing = false;
    renderFaces(bridge?.status || null);
  });
  gallery.addEventListener('input', e => {
    if (!e.target.classList.contains('face-name')) return;
    const row = rowOf(e.target);
    if (!row) return;
    const old = row.dataset.name;
    galleryDrafts[old] = {
      ...(galleryDrafts[old] || { image: '' }),
      name: e.target.value,
      allow: row.querySelector('.state-btn').classList.contains('on'),
    };
  });
  gallery.addEventListener('change', async e => {
    if (!e.target.classList.contains('face-image')) return;
    const row = rowOf(e.target);
    if (!row) return;
    const old = row.dataset.name;
    const draft = galleryDrafts[old] || {
      name: row.querySelector('.face-name').value,
      allow: row.querySelector('.state-btn').classList.contains('on'),
    };
    draft.image = await fileBase64(e.target.files?.[0]);
    galleryDrafts[old] = draft;
  });
  gallery.addEventListener('click', galleryAction);
}

function render() {
  $('camStop').hidden = simulated();
  const st = bridge?.status || null;
  $('camLog').textContent = bridge?.log?.join('\n') || (bridge ? '(no output yet)' : 'Camera service not available here.');

  if (simulated()) {
    $('camFoot').textContent = `Simulated camera in the front yard (${CCTV.simulatedIp}).`;
    closeEnroll();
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

  const facecam = `http://127.0.0.1:${bridge.facecamPort}/stream.mjpg`;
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
  bindFaceManagement();
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; render(); }).observe($('camera'));
  setInterval(poll, POLL_MS);
  poll().then(() => {
    // the server remembered a camera (it reconnects it at start): show it here too
    if (bridge?.running && simulated()) { cfg = { ip: bridge.ip || '', url: bridge.ip ? '' : bridge.url || '' }; save(); $('camIp').value = cfg.ip; render(); }
  });
}
