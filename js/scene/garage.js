// ============================================================================
// Garage (x 6.3..12.3, z -3..4): walls, car, roller shutter ("store") with
// motor housing, PIR facing the driveway.
// ============================================================================
import * as THREE from 'three';
import { box, cyl, sphere, mat, ledMat, canvasTexture, pirCone, clickable } from './builders.js';
import { LAYOUT } from './layout.js';
import { state } from '../core/state.js';
import { actions } from '../actions.js';

const OPENING = { width: 4.6, height: 2.3, x: 9.3, z: 4.05 };

export function createGarage(scene) {
  const garage = new THREE.Group();
  scene.add(garage);
  const T = 0.18, wall = mat(0xcfd8dc);

  // ground, driveway, sidewalk
  box(scene, 5.2, 0.02, 9, 0x9aa0a6, 9.3, 0.01, 8.5);
  box(scene, 40, 0.03, 2, 0xb0b0b0, 0, 0.015, 14);

  // walls
  box(garage, 5.8, 0.12, 6.8, 0x8f969c, 9.3, 0.06, 0.5);
  box(garage, 6, 2.8, T, wall, 9.3, 1.4, -3);
  box(garage, T, 2.8, 7, wall, 12.3, 1.4, 0.5);
  box(garage, T, 2.8, 7, wall, 6.3, 1.4, 0.5);
  box(garage, 0.7, 2.8, T, wall, 6.65, 1.4, 4);
  box(garage, 0.7, 2.8, T, wall, 11.95, 1.4, 4);
  box(garage, 4.6, 0.5, T, wall, 9.3, 2.55, 4);
  const roof = box(garage, 6.5, 0.15, 7.6, 0x78909c, 9.3, 2.95, 0.5);
  roof.rotation.x = 0.06;

  // car
  const car = new THREE.Group();
  car.position.set(9.3, 0.12, 0.6);
  garage.add(car);
  const paint = mat(0xd32f2f, { roughness: 0.35, metalness: 0.3 });
  box(car, 1.8, 0.6, 4, paint, 0, 0.55, 0);
  box(car, 1.55, 0.55, 2.1, paint, 0, 1.1, -0.2);
  box(car, 1.5, 0.45, 0.04, new THREE.MeshStandardMaterial({ color: 0x90caf9, roughness: 0.1 }), 0, 1.1, 0.86).rotation.x = -0.4;
  for (const [x, z] of [[-0.9, 1.3], [0.9, 1.3], [-0.9, -1.3], [0.9, -1.3]]) cyl(car, 0.36, 0.36, 0.25, 0x212121, x, 0.36, z).rotation.z = Math.PI / 2;
  for (const x of [-0.6, 0.6]) sphere(car, 0.1, ledMat(0xfff59d), x, 0.6, 2.0);

  // roller shutter: a slatted panel scaled from the top
  const slats = canvasTexture(64, 64, (c, w, h) => {
    c.fillStyle = '#a7b1bb'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#6f7a85';
    for (let y = 0; y < h; y += 16) c.fillRect(0, y + 13, w, 3);
  });
  slats.wrapS = slats.wrapT = THREE.RepeatWrapping;
  const shutter = box(garage, OPENING.width, OPENING.height, 0.06,
    new THREE.MeshStandardMaterial({ map: slats, roughness: 0.6, metalness: 0.3 }), OPENING.x, OPENING.height / 2, OPENING.z);
  clickable(shutter, 'Garage roller shutter', actions.toggleShutter);
  box(garage, 4.8, 0.35, 0.35, 0x546e7a, OPENING.x, 2.45, 4.15);          // motor housing

  // PIR
  sphere(garage, 0.1, 0xffffff, ...LAYOUT.garagePir);
  const cone = pirCone(scene, LAYOUT.garagePir, LAYOUT.garagePirTarget, 3.2);

  function update({ now }) {
    const visible = Math.max(0.02, 1 - state.garage.shutter);
    shutter.scale.y = visible;
    shutter.position.y = OPENING.height - OPENING.height * visible / 2;
    slats.repeat.set(1, visible * OPENING.height / 1);
    cone.material.opacity = state.t - state.security.lastGarageMotion < 2 ? 0.18 + 0.08 * Math.sin(now / 120) : 0;
  }

  return { group: garage, roof, update };
}
