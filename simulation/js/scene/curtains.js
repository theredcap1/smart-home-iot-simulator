// ============================================================================
// Motorised curtains on the living-room window (back wall, x 2..3.6): two
// fabric panels on a rod that slide to the sides and bunch into folds when
// opening. Click → actions.toggleCurtains. Follows state.room.curtains.
// ============================================================================
import * as THREE from 'three';
import { cyl, sphere, box, canvasTexture, clickable } from './builders.js';
import { state } from '../core/state.js';
import { actions } from '../actions.js';

const WIN = { x: 2.8, width: 2.2, bottom: 0.95, top: 2.45, z: -3.7 };
const FOLDS = 6, SEGMENTS = 32, FLAT = 0.03, GATHERED_DEPTH = 0.12, GATHERED = 0.2;

function panel(parent, material, anchorX, dir) {
  const halfW = WIN.width / 2, height = WIN.top - WIN.bottom;
  const geo = new THREE.PlaneGeometry(halfW, height, SEGMENTS, 1);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  parent.add(mesh);
  const pos = geo.attributes.position;
  const base = Float32Array.from(pos.array);

  function layout(open, moving, now) {
    const width = halfW * (1 - (1 - GATHERED) * open);
    const depth = FLAT + (GATHERED_DEPTH - FLAT) * open;
    const sway = moving ? Math.sin(now / 160) * 0.015 : 0;
    for (let i = 0; i < pos.count; i++) {
      const u = (base[i * 3] + halfW / 2) / halfW;        // 0 at the anchor … 1 at the free edge
      const uu = dir > 0 ? u : 1 - u;
      const y = base[i * 3 + 1];
      const lower = (height / 2 - y) / height;
      pos.setXYZ(i, anchorX + dir * uu * width, WIN.bottom + height / 2 + y,
        WIN.z + depth * Math.sin(uu * FOLDS * Math.PI * 2) + sway * lower * uu);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }
  return { mesh, layout };
}

export function createCurtains(scene) {
  const group = new THREE.Group();
  scene.add(group);
  const fabric = canvasTexture(128, 128, (c, w, h) => {
    c.fillStyle = '#2e5e4e'; c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 4) { c.fillStyle = x % 8 ? '#356b59' : '#284f42'; c.fillRect(x, 0, 2, h); }
    c.fillStyle = 'rgba(240,220,160,0.5)'; c.fillRect(0, h - 10, w, 4);
  });
  fabric.wrapS = THREE.RepeatWrapping;
  fabric.repeat.set(2, 1);
  const cloth = new THREE.MeshStandardMaterial({ map: fabric, roughness: 0.95, side: THREE.DoubleSide });
  const left = WIN.x - WIN.width / 2, right = WIN.x + WIN.width / 2;
  const panels = [panel(group, cloth, left, 1), panel(group, cloth, right, -1)];
  panels.forEach(p => clickable(p.mesh, 'Window curtains (motorised)', actions.toggleCurtains));

  cyl(group, 0.02, 0.02, WIN.width + 0.3, 0x5d4037, WIN.x, WIN.top + 0.04, WIN.z).rotation.z = Math.PI / 2;
  for (const x of [left - 0.15, right + 0.15]) sphere(group, 0.04, 0x8d6e63, x, WIN.top + 0.04, WIN.z);
  box(group, 0.16, 0.1, 0.1, 0x37474f, right + 0.05, WIN.top + 0.14, WIN.z);           // motor

  function update({ now }) {
    const r = state.room, moving = Math.abs(r.curtains - r.curtainsTarget) > 0.01;
    panels.forEach(p => p.layout(r.curtains, moving, now));
  }
  return { group, update };
}
