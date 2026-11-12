// ============================================================================
// Garage (x 6.3..12.3, z -3..4): walls, car, a two-panel fabric curtain on a
// rod across the opening (motorised), PIR facing the driveway.
// ============================================================================
import * as THREE from 'three';
import { box, cyl, sphere, mat, ledMat, canvasTexture, pirCone, clickable } from './builders.js';
import { LAYOUT } from './layout.js';
import { state } from '../core/state.js';
import { actions } from '../actions.js';

const OPENING = { width: 4.6, height: 2.3, x: 9.3, z: 4.14 };
const CURTAIN = {
  segments: 40,       // vertical strips per panel (smooth folds)
  folds: 7,           // pleats across one panel
  flatDepth: 0.035,   // fold depth when closed (fabric hangs almost flat)
  gatheredDepth: 0.16,
  gathered: 0.18,     // fraction of the panel width left when fully open
};

/**
 * One curtain panel: a plane hanging from the rod, anchored at one side of the
 * opening. Opening = the panel slides to its anchor and bunches into deeper folds.
 */
function createPanel(parent, material, anchorX, dir) {
  const halfW = OPENING.width / 2;
  const geo = new THREE.PlaneGeometry(halfW, OPENING.height, CURTAIN.segments, 1);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  parent.add(mesh);
  const pos = geo.attributes.position;
  const base = Float32Array.from(pos.array);   // undeformed vertices (x in [-halfW/2, halfW/2])

  function layout(open, now) {
    const width = halfW * (1 - (1 - CURTAIN.gathered) * open);
    const depth = CURTAIN.flatDepth + (CURTAIN.gatheredDepth - CURTAIN.flatDepth) * open;
    const sway = Math.abs(state.garage.target - open) > 0.01 ? Math.sin(now / 180) * 0.02 : 0;
    for (let i = 0; i < pos.count; i++) {
      const u = (base[i * 3] + halfW / 2) / halfW;            // 0 at the anchor side … 1 at the free edge
      const uu = dir > 0 ? u : 1 - u;
      const y = base[i * 3 + 1];
      const lower = (OPENING.height / 2 - y) / OPENING.height;  // 0 at the rod, 1 at the hem
      pos.setXYZ(i,
        anchorX + dir * uu * width,
        OPENING.height / 2 + y,
        OPENING.z + depth * Math.sin(uu * CURTAIN.folds * Math.PI * 2) + sway * lower * uu);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();                               // keep click picking accurate
  }
  return { mesh, layout };
}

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

  // curtain: woven fabric texture, two panels meeting in the middle
  const fabric = canvasTexture(128, 128, (c, w, h) => {
    c.fillStyle = '#7b1f2b'; c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 4) { c.fillStyle = x % 8 ? '#86283a' : '#6d1a25'; c.fillRect(x, 0, 2, h); }
    c.fillStyle = 'rgba(255,215,140,0.55)'; c.fillRect(0, h - 10, w, 4);   // hem stripe
  });
  fabric.wrapS = THREE.RepeatWrapping;
  fabric.repeat.set(3, 1);
  const cloth = new THREE.MeshStandardMaterial({ map: fabric, roughness: 0.95, side: THREE.DoubleSide });
  const left = OPENING.x - OPENING.width / 2, right = OPENING.x + OPENING.width / 2;
  const panels = [createPanel(garage, cloth, left, 1), createPanel(garage, cloth, right, -1)];
  panels.forEach(p => clickable(p.mesh, 'Garage curtain', actions.toggleCurtain));

  // rod + finials + motor box
  cyl(garage, 0.03, 0.03, OPENING.width + 0.5, 0x3e2723, OPENING.x, OPENING.height + 0.05, OPENING.z).rotation.z = Math.PI / 2;
  for (const x of [left - 0.25, right + 0.25]) sphere(garage, 0.06, 0x8d6e63, x, OPENING.height + 0.05, OPENING.z);
  box(garage, 0.3, 0.18, 0.16, 0x37474f, right + 0.05, OPENING.height + 0.2, OPENING.z);

  // PIR
  sphere(garage, 0.1, 0xffffff, ...LAYOUT.garagePir);
  const cone = pirCone(scene, LAYOUT.garagePir, LAYOUT.garagePirTarget, 3.2);

  function update({ now }) {
    panels.forEach(p => p.layout(state.garage.curtain, now));
    cone.material.opacity = state.t - state.security.lastGarageMotion < 2 ? 0.18 + 0.08 * Math.sin(now / 120) : 0;
  }

  return { group: garage, roof, update };
}
