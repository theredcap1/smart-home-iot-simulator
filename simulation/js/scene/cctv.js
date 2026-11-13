// ============================================================================
// Simulated CCTV camera (ESP32-CAM on a pole in the front yard, IP CCTV.simulatedIp)
// filming the front of the house, the garden path and the garage.
// capture() renders the scene from the camera into a JPEG frame for the
// dashboard's "Check camera" view; it is only called while someone watches.
// ============================================================================
import * as THREE from 'three';
import { box, cyl, sphere, ledMat, setLed, label } from './builders.js';
import { LAYOUT } from './layout.js';
import { state } from '../core/state.js';
import { fmtTime } from '../core/format.js';
import { CCTV } from '../config.js';

export function createCctv(stage) {
  const { scene, renderer } = stage;
  const [px, , pz] = LAYOUT.cctvPole;
  const [hx, hy, hz] = LAYOUT.cctvHead;

  // ---- the device ----
  cyl(scene, 0.06, 0.08, hy, 0x546e7a, px, hy / 2, pz, 10);                    // pole
  const head = new THREE.Group();
  head.position.set(hx, hy, hz);
  head.lookAt(...LAYOUT.cctvTarget);
  scene.add(head);
  box(head, 0.2, 0.18, 0.42, 0xeceff1, 0, 0, 0);                                // housing (looks along +z)
  box(head, 0.26, 0.03, 0.5, 0xcfd8dc, 0, 0.11, 0.03);                         // sun shield
  cyl(head, 0.06, 0.06, 0.04, 0x111111, 0, 0, 0.22).rotation.x = Math.PI / 2;  // lens
  const recMat = ledMat(0x37474f);
  sphere(head, 0.02, recMat, 0.07, -0.06, 0.215).castShadow = false;
  const tag = label(scene, hx, hy + 0.45, hz);

  // ---- the virtual camera ----
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 200);
  const forward = new THREE.Vector3(...LAYOUT.cctvTarget).sub(head.position).normalize();
  cam.position.copy(head.position).addScaledVector(forward, 0.3);              // just in front of the lens
  cam.lookAt(...LAYOUT.cctvTarget);

  const out = document.createElement('canvas');
  out.width = CCTV.width; out.height = CCTV.height;
  const ctx = out.getContext('2d');
  let lastCapture = -Infinity;

  /** Render one frame from the CCTV camera and return it as a JPEG data URL. */
  function capture(mainCamera) {
    const canvas = renderer.domElement, w = canvas.width, h = canvas.height;
    if (!w || !h) return null;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    renderer.render(scene, cam);
    // centre crop to 16:9, scaled into the output frame
    let sw = w, sh = w * 9 / 16;
    if (sh > h) { sh = h; sw = h * 16 / 9; }
    ctx.drawImage(canvas, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, out.width, out.height);
    renderer.render(scene, mainCamera);                                          // put the main view back
    overlay();
    lastCapture = performance.now();
    return out.toDataURL('image/jpeg', 0.75);
  }

  function overlay() {
    const W = out.width, H = out.height;
    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.65);   // lens vignette
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    ctx.font = '600 15px ui-monospace, Consolas, monospace';
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, 0, W, 28); ctx.fillRect(0, H - 26, W, 26);
    ctx.fillStyle = '#fff';
    ctx.fillText(`CAM-01  ${CCTV.simulatedIp}  FRONT YARD`, 10, 19);
    const now = new Date();
    ctx.textAlign = 'right';
    ctx.fillText(`${now.toLocaleDateString()} ${now.toLocaleTimeString()}`, W - 10, 19);
    ctx.fillText(`sim ${fmtTime(state.t)}`, W - 10, H - 8);
    ctx.textAlign = 'left';
    if (Math.floor(performance.now() / 500) % 2) {
      ctx.fillStyle = '#ff3b30'; ctx.beginPath(); ctx.arc(16, H - 13, 6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#fff'; ctx.fillText('REC', 28, H - 8);
  }

  function update({ now }) {
    const live = now - lastCapture < 1500;
    setLed(recMat, live && Math.floor(now / 400) % 2 ? 0xff1744 : 0x37474f, live);
    const text = live ? `📹 CCTV ${CCTV.simulatedIp} · ● LIVE` : `📹 CCTV ${CCTV.simulatedIp}`;
    if (tag.textContent !== text) { tag.textContent = text; tag.className = 'lbl3d' + (live ? ' r' : ''); }
  }

  return { update, capture };
}
