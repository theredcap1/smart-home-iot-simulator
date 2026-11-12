// ============================================================================
// Keyboard camera navigation: arrow keys / WASD glide the camera across the
// floor (forward/back along the view direction, left/right strafe). Shift moves
// faster. The camera and the orbit target move together, so mouse orbit/zoom
// keep working around the new spot.
//
// - Ignored while typing in an input / textarea / select / contenteditable
//   (range sliders keep their own arrow-key behaviour).
// - Arrow keys never scroll the page while navigating.
// - The first key press cancels a running camera-preset flight.
// ============================================================================
import * as THREE from 'three';

const KEYS = {
  ArrowUp: 'fwd', KeyW: 'fwd',
  ArrowDown: 'back', KeyS: 'back',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};
const SPEED = 7;           // m/s
const FAST = 2.5;          // Shift multiplier
const BOUNDS = { x: [-30, 30], z: [-20, 30] };

function isTyping(target) {
  if (!target || !(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

export function createKeyboardNav(stage, { onStart } = {}) {
  const { camera, controls } = stage;
  const held = new Set();
  let fast = false;

  window.addEventListener('keydown', e => {
    const dir = KEYS[e.code];
    if (!dir || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    e.preventDefault();                     // no page scroll
    if (!held.size) onStart?.();            // take over from a preset flight
    held.add(dir);
    fast = e.shiftKey;
  });
  window.addEventListener('keyup', e => {
    const dir = KEYS[e.code];
    if (dir) held.delete(dir);
    fast = e.shiftKey;
  });
  window.addEventListener('blur', () => held.clear());   // no stuck keys after alt-tab

  const forward = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  /** Called every frame with the real (unscaled) frame time. */
  function update(realDt) {
    if (!held.size) return;
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) return;  // looking straight down
    forward.normalize();
    right.crossVectors(forward, UP).normalize();

    move.set(0, 0, 0);
    if (held.has('fwd')) move.add(forward);
    if (held.has('back')) move.sub(forward);
    if (held.has('right')) move.add(right);
    if (held.has('left')) move.sub(right);
    if (move.lengthSq() === 0) return;
    move.normalize().multiplyScalar(SPEED * (fast ? FAST : 1) * realDt);

    // keep the target inside the world, move the camera by the same amount
    const t = controls.target;
    const nx = THREE.MathUtils.clamp(t.x + move.x, ...BOUNDS.x);
    const nz = THREE.MathUtils.clamp(t.z + move.z, ...BOUNDS.z);
    move.set(nx - t.x, 0, nz - t.z);
    t.add(move);
    camera.position.add(move);
  }

  return { update, isMoving: () => held.size > 0 };
}
