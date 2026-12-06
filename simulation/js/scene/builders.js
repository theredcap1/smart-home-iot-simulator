// Small helpers to build meshes, plus the registry of clickable objects.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { tileBoxUV } from './textures.js';

export const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...opts });
const asMat = m => (typeof m === 'number' ? mat(m) : m);

function place(mesh, x, y, z, parent) {
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export const box = (parent, w, h, d, m, x = 0, y = 0, z = 0) => {
  const geo = new THREE.BoxGeometry(w, h, d);
  const material = asMat(m);
  // textured materials (textures.js) tile in metres, so rescale the face UVs
  if (material.userData.tileSize) tileBoxUV(geo, w, h, d, material.userData.tileSize);
  return place(new THREE.Mesh(geo, material), x, y, z, parent);
};

export const cyl = (parent, rTop, rBottom, h, m, x = 0, y = 0, z = 0, seg = 20) =>
  place(new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), asMat(m)), x, y, z, parent);

export const sphere = (parent, r, m, x = 0, y = 0, z = 0) =>
  place(new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), asMat(m)), x, y, z, parent);

/** Emissive material for status LEDs. */
export const ledMat = color => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.5 });
export function setLed(m, color, on = true) {
  m.color.set(color);
  m.emissive.set(color);
  m.emissiveIntensity = on ? 1.8 : 0.2;
}

export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Transparent red cone showing a PIR detection zone (from → to). */
export function pirCone(parent, from, to, radius) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
  const h = a.distanceTo(b);
  const geo = new THREE.ConeGeometry(radius, h, 28, 1, true);
  geo.translate(0, -h / 2, 0);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color: 0xff3b30, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
  }));
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), b.sub(a).normalize());
  mesh.raycast = () => {};   // never blocks clicks
  parent.add(mesh);
  return mesh;
}

/** Floating HTML label attached to a 3D position. */
export function label(parent, x, y, z) {
  const div = document.createElement('div');
  div.className = 'lbl3d';
  const obj = new CSS2DObject(div);
  obj.position.set(x, y, z);
  parent.add(obj);
  return div;
}

// ---------------- clickable registry ----------------
export const clickables = [];

/** Make a mesh clickable: hover shows `name`, click calls `action`. */
export function clickable(mesh, name, action) {
  mesh.userData.name = name;
  mesh.userData.action = action;
  clickables.push(mesh);
  return mesh;
}
