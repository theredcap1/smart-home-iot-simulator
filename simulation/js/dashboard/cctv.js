// ============================================================================
// CCTV: camera address settings + the "Check camera" viewer.
//
// • IP = CCTV.simulatedIp (192.168.1.60) → the simulator's own camera: frames
//   rendered from the 3D scene, streamed over the dashboard link while the
//   viewer is open.
// • Any other IP → a real ESP32-CAM: its MJPEG stream http://<ip>:<port><path>
//   is shown in an <img> (CameraWebServer defaults: port 81, /stream). The
//   camera must be reachable from this computer (same Wi-Fi / LAN), and an
//   https page cannot show an http stream (mixed content).
// The address is saved in this browser (localStorage).
// ============================================================================
import { CCTV } from '../config.js';
import { escapeHtml } from '../core/format.js';
import { $, setPill } from '../ui/dom.js';
import { bus } from '../core/bus.js';
import { link, requestCctv } from './link.js';

const STORE_KEY = 'smart-home:cctv';
const CONNECT_TIMEOUT_MS = 8000;
const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

const DEFAULT = { ip: CCTV.simulatedIp, port: CCTV.defaultPort, path: CCTV.defaultPath };

function load() {
  try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') }; } catch { return { ...DEFAULT }; }
}
function save(cfg) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(cfg)); } catch { /* storage blocked: keep it for this visit */ }
}

/** Validate the form; returns {cfg} or {error}. */
export function parseCamera({ ip, port, path }) {
  ip = String(ip).trim();
  if (!IPV4.test(ip)) return { error: 'Enter an IPv4 address such as 192.168.1.60 (four numbers 0–255).' };
  const p = port === '' || port === undefined ? CCTV.defaultPort : Number(port);
  if (!Number.isInteger(p) || p < 1 || p > 65535) return { error: 'The port must be a whole number between 1 and 65535.' };
  path = String(path || CCTV.defaultPath).trim();
  if (!path.startsWith('/')) path = '/' + path;
  if (/[\s"'<>\\]/.test(path)) return { error: 'The stream path cannot contain spaces, quotes or < >.' };
  return { cfg: { ip, port: p, path } };
}

const isSimulated = cfg => cfg.ip === CCTV.simulatedIp;
const streamUrl = cfg => `http://${cfg.ip}:${cfg.port}${cfg.path}`;

let cfg = load();
let session = null;   // { timers: [], ... } while the viewer is open

function fillForm() {
  $('camIp').value = cfg.ip;
  $('camPort').value = String(cfg.port);
  $('camPath').value = cfg.path;
  const https = location.protocol === 'https:';
  $('camInfo').innerHTML = isSimulated(cfg)
    ? `Showing the <b>simulated camera</b> in the front yard (${CCTV.simulatedIp}). To watch a real ESP32-CAM, type its IP address and save.`
    : `Real camera at <code>${escapeHtml(streamUrl(cfg))}</code>. It must be on the same Wi-Fi as this computer.`
      + (https ? ' <b>Note:</b> from this secure (https) site the browser blocks camera streams that use http — run the app on your computer (start.bat) to watch it.' : '');
}

function readForm() {
  return parseCamera({ ip: $('camIp').value, port: $('camPort').value, path: $('camPath').value });
}

function message(html) { $('camMsg').innerHTML = html; }

function stop() {
  if (!session) return;
  session.timers.forEach(clearInterval);
  session.timers.forEach(clearTimeout);
  link.onFrame = null;
  const img = $('camImg');
  img.onload = img.onerror = null;
  img.removeAttribute('src');                // closes the MJPEG connection
  session = null;
}

function close() {
  stop();
  $('camModal').hidden = true;
}

function openSimulated() {
  $('camFoot').textContent = 'Frames rendered by the 3D simulator from the CCTV camera in the front yard (4 fps).';
  let gotFrame = false;
  const start = performance.now();
  const tick = () => {
    if (!link.online) {
      setPill('camStatus', 'offline', 'r');
      message('The simulated camera lives in the 3D simulator.<br><a href="index.html" target="smart-home-sim">Open the 3D simulator</a> in another tab, then try again.');
      return;
    }
    requestCctv();
    if (!gotFrame && performance.now() - start > 5000) {
      setPill('camStatus', 'no signal', 'r');
      message('The simulator is connected but sends no frames (its 3D view may have failed to load).');
    }
  };
  link.onFrame = m => {
    if (!session) return;
    gotFrame = true;
    $('camImg').src = m.url;
    message('');
    setPill('camStatus', '● LIVE · simulated', 'g');
  };
  tick();
  session.timers.push(setInterval(tick, 1000));
}

function openReal() {
  const url = streamUrl(cfg);
  $('camFoot').innerHTML = `Stream <code>${escapeHtml(url)}</code> · <a href="${escapeHtml(url)}" target="_blank" rel="noopener">open in a new tab</a>`;
  if (location.protocol === 'https:') {
    setPill('camStatus', 'blocked', 'r');
    message(`This dashboard is served over <b>https</b>, so the browser blocks the camera's <b>http</b> stream (mixed content).<br>`
      + 'Run the app locally (start.bat → http://localhost:8080) to watch a camera on your network.');
    return;
  }
  const img = $('camImg');
  const fail = why => {
    if (!session) return;
    stop(); session = { timers: [] };
    setPill('camStatus', 'no connection', 'r');
    message(`${why}<br>Check that the camera is powered, on the same network as this computer, and that `
      + `<code>${escapeHtml(url)}</code> opens in a browser tab.`);
  };
  img.onerror = () => fail(`Could not load the stream from <code>${escapeHtml(cfg.ip)}:${cfg.port}</code>.`);
  img.src = url;
  // MJPEG streams never "finish" loading: detect the first frame by its size
  session.timers.push(setInterval(() => {
    if (img.naturalWidth > 0) { setPill('camStatus', '● LIVE', 'g'); message(''); }
  }, 300));
  session.timers.push(setTimeout(() => {
    if (img.naturalWidth === 0) fail(`No picture from <code>${escapeHtml(cfg.ip)}:${cfg.port}</code> after ${CONNECT_TIMEOUT_MS / 1000} s.`);
  }, CONNECT_TIMEOUT_MS));
}

export function openCamera() {
  stop();
  session = { timers: [] };
  $('camModal').hidden = false;
  $('camTitle').textContent = `📹 CAM-01 · ${cfg.ip}:${cfg.port}${isSimulated(cfg) ? ' (simulated)' : ''}`;
  setPill('camStatus', 'connecting…', 'y');
  message('Connecting…');
  if (isSimulated(cfg)) openSimulated(); else openReal();
  $('camClose').focus();
}

export function initCctv() {
  fillForm();
  $('camForm').addEventListener('submit', e => {
    e.preventDefault();
    const r = readForm();
    $('camErr').textContent = r.error || '';
    if (r.error) return;
    cfg = r.cfg; save(cfg); fillForm();
    bus.emit('toast', { title: 'Camera saved', sub: `${cfg.ip}:${cfg.port}${cfg.path}`, kind: 'info' });
  });
  $('camOpen').addEventListener('click', () => {
    const r = readForm();
    $('camErr').textContent = r.error || '';
    if (r.error) return;
    cfg = r.cfg; save(cfg); fillForm();
    openCamera();
  });
  $('camUseSim').addEventListener('click', () => {
    cfg = { ...DEFAULT }; save(cfg); fillForm(); $('camErr').textContent = '';
  });
  $('camOpenTop').addEventListener('click', openCamera);
  $('camClose').addEventListener('click', close);
  $('camModal').addEventListener('click', e => { if (e.target.id === 'camModal') close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('camModal').hidden) close(); });
}
