// Camera presets with a smooth fly-to animation.
import * as THREE from 'three';

export const CAMERA_PRESETS = {
  overview: { position: [4, 11, 20],   target: [-1.5, 1, 0] },
  garden:   { position: [-9, 7, 13],   target: [-10.5, 0.5, 0] },
  room:     { position: [1, 6.5, 11],  target: [1, 1.2, -0.8], hideRoof: true },
  garage:   { position: [10, 4.5, 15], target: [9.3, 1.3, 3] },
};

export function createCameraRig(stage) {
  const { camera, controls } = stage;
  let flight = null;

  function goTo(name) {
    const p = CAMERA_PRESETS[name];
    if (!p) throw new Error(`Unknown camera preset "${name}"`);
    flight = {
      fromPos: camera.position.clone(), fromTarget: controls.target.clone(),
      toPos: new THREE.Vector3(...p.position), toTarget: new THREE.Vector3(...p.target), k: 0,
    };
    return p;
  }

  function update(realDt) {
    if (!flight) return;
    flight.k = Math.min(1, flight.k + realDt / 1.1);
    const k = flight.k, e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;   // ease in-out
    camera.position.lerpVectors(flight.fromPos, flight.toPos, e);
    controls.target.lerpVectors(flight.fromTarget, flight.toTarget, e);
    if (flight.k >= 1) flight = null;
  }

  /** Stop a running flight where it is (e.g. the user starts driving with the keyboard). */
  function cancel() { flight = null; }

  return { goTo, update, cancel, isFlying: () => flight !== null };
}
