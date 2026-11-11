// ============================================================================
// The house and the living room (x -4..6, z -4..4): walls, glass front,
// roof, door + sensor, window + sensor, furniture, ceiling light (relay),
// AC, smoke detector, DHT22, PIR, Wi-Fi AP + ESP32.
// ============================================================================
import * as THREE from 'three';
import { box, cyl, sphere, mat, ledMat, setLed, pirCone, clickable } from './builders.js';
import { LAYOUT } from './layout.js';
import { state } from '../core/state.js';
import { actions } from '../actions.js';

export function createHouse(scene) {
  const house = new THREE.Group();
  scene.add(house);
  const WH = 3, T = 0.18;
  const wallOut = mat(0xe8d5b5);

  // ---- floor & walls ----
  box(house, 10.3, 0.2, 8.3, 0x8b6b4a, 1, 0.1, 0);
  box(house, 4, 0.02, 2.6, 0x7e57c2, 0.5, 0.21, 0.6);                    // rug
  // back wall (z = -4) with a window hole x 2..3.6, y 1..2.2
  box(house, 6, WH, T, wallOut, -1, WH / 2, -4);
  box(house, 2.4, WH, T, wallOut, 4.8, WH / 2, -4);
  box(house, 1.6, 1, T, wallOut, 2.8, 0.5, -4);
  box(house, 1.6, 0.8, T, wallOut, 2.8, 2.6, -4);
  // left wall (x = -4) with a door hole z 0.4..1.4
  box(house, T, WH, 4.4, wallOut, -4, WH / 2, -1.8);
  box(house, T, WH, 2.6, wallOut, -4, WH / 2, 2.7);
  box(house, T, 0.9, 1, wallOut, -4, 2.55, 0.9);
  // right wall
  box(house, T, WH, 8.2, wallOut, 6, WH / 2, 0);
  // front: low wall + glass so the room is visible
  box(house, 10.2, 0.6, T, wallOut, 1, 0.3, 4);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(10.2, 2.4, 0.04),
    new THREE.MeshPhysicalMaterial({ color: 0xbfe3ff, transparent: true, opacity: 0.12, roughness: 0.05, depthWrite: false }));
  glass.position.set(1, 1.8, 4);
  glass.raycast = () => {};
  house.add(glass);
  for (const x of [-4, -1.5, 1, 3.5, 6]) box(house, 0.08, 2.4, 0.08, 0x5d4037, x, 1.8, 4);
  box(house, 10.2, 0.08, 0.08, 0x5d4037, 1, 3, 4);
  box(house, 10, 0.18, 0.25, 0x6d4c41, 1, 3.0, 0);                        // ceiling beam

  // ---- roof (toggleable) ----
  const roof = new THREE.Group();
  house.add(roof);
  const roofMat = mat(0xb5483b);
  const slope = Math.atan2(1.8, 4.5), len = Math.hypot(4.5, 1.8) + 0.1;
  box(roof, 10.8, 0.15, len, roofMat, 1, 3.95, 2.2).rotation.x = slope;
  box(roof, 10.8, 0.15, len, roofMat, 1, 3.95, -2.2).rotation.x = -slope;
  const gable = new THREE.Shape([new THREE.Vector2(-4.1, 0), new THREE.Vector2(4.1, 0), new THREE.Vector2(0, 1.75)]);
  for (const x of [-4, 6]) {
    const g = new THREE.Mesh(new THREE.ExtrudeGeometry(gable, { depth: T, bevelEnabled: false }), wallOut);
    g.rotation.y = Math.PI / 2;
    g.position.set(x - T / 2, 3, 0);
    g.castShadow = true;
    roof.add(g);
  }
  box(roof, 0.6, 1.4, 0.6, 0x8d6e63, 4.2, 4.6, -1.5);                     // chimney

  // ---- door (hinge at x=-4, z=0.4) + opening sensor ----
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-4, LAYOUT.floorY, 0.4);
  house.add(doorPivot);
  clickable(box(doorPivot, 0.07, 2.05, 1, 0x6d4c41, 0, 1.03, 0.5), 'Front door + opening sensor', actions.toggleDoor);
  sphere(doorPivot, 0.05, 0xd4af37, 0.08, 1.0, 0.85);
  const doorLed = ledMat(0x3fb950);
  sphere(house, 0.06, doorLed, -3.85, 2.35, 0.9);

  // ---- window: two casement sashes + opening sensor ----
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x9fd3ff, transparent: true, opacity: 0.35, roughness: 0.1 });
  const sashes = [];
  for (const [hingeX, dir] of [[2, 1], [3.6, -1]]) {
    const pivot = new THREE.Group();
    pivot.position.set(hingeX, 1, -4);
    pivot.userData.dir = dir;
    house.add(pivot);
    const parts = [
      box(pivot, 0.8, 0.06, 0.06, 0xffffff, dir * 0.4, 0.03, 0),
      box(pivot, 0.8, 0.06, 0.06, 0xffffff, dir * 0.4, 1.17, 0),
      box(pivot, 0.06, 1.2, 0.06, 0xffffff, dir * 0.03, 0.6, 0),
      box(pivot, 0.06, 1.2, 0.06, 0xffffff, dir * 0.77, 0.6, 0),
      box(pivot, 0.72, 1.1, 0.02, glassMat, dir * 0.4, 0.6, 0),
    ];
    parts.forEach(p => clickable(p, 'Window + opening sensor', actions.toggleWindow));
    sashes.push(pivot);
  }
  const winLed = ledMat(0x3fb950);
  sphere(house, 0.06, winLed, 3.75, 2.3, -3.88);
  box(house, 1.6, 1.2, 0.02, new THREE.MeshBasicMaterial({ color: 0x9fd3ff }), 2.8, 1.6, -4.12); // outdoor view

  // ---- furniture ----
  const sofa = mat(0x3f51b5);
  box(house, 2.6, 0.45, 0.95, sofa, 0.5, 0.45, 2.2);
  box(house, 2.6, 0.75, 0.25, sofa, 0.5, 0.75, 2.6);
  box(house, 0.25, 0.65, 0.95, sofa, -0.85, 0.55, 2.2);
  box(house, 0.25, 0.65, 0.95, sofa, 1.85, 0.55, 2.2);
  box(house, 1.4, 0.08, 0.7, 0x8d6e63, 0.5, 0.6, 0.6);                     // coffee table
  for (const [x, z] of [[-0.1, 0.35], [1.1, 0.35], [-0.1, 0.85], [1.1, 0.85]]) box(house, 0.06, 0.4, 0.06, 0x5d4037, x, 0.4, z);
  box(house, 2.4, 0.5, 0.45, 0x5d4037, -1.6, 0.45, -3.6);                 // TV cabinet
  box(house, 1.9, 1.05, 0.06, new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 }), -1.6, 1.5, -3.85);
  box(house, 0.7, 1.9, 0.5, 0x8d6e63, 5.4, 1.15, 2.8);                    // shelf
  for (let i = 0; i < 3; i++) box(house, 0.6, 0.05, 0.45, 0x6d4c41, 5.4, 0.6 + i * 0.6, 2.8);
  cyl(house, 0.22, 0.18, 0.4, 0xe0e0e0, -3.4, 0.4, 3.4);
  sphere(house, 0.4, 0x2e7d32, -3.4, 0.95, 3.4);

  // ---- ceiling light on the relay ----
  cyl(house, 0.015, 0.015, 0.6, 0x333333, 0.5, 2.62, 0);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.3, 24, 1, true), mat(0x37474f, { side: THREE.DoubleSide }));
  shade.position.set(0.5, 2.25, 0);
  house.add(shade);
  clickable(shade, 'Ceiling light (relay)', actions.toggleLight);
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xdddddd, emissive: 0xfff3b0, emissiveIntensity: 0 });
  sphere(house, 0.11, bulbMat, 0.5, 2.1, 0).castShadow = false;
  const lamp = new THREE.PointLight(0xffe2a8, 0, 14, 1.6);
  lamp.position.set(0.5, 1.95, 0);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(512, 512);
  house.add(lamp);

  // ---- air conditioner ----
  const ac = new THREE.Group();
  ac.position.set(4.5, 2.45, -3.75);
  house.add(ac);
  clickable(box(ac, 1.2, 0.38, 0.3, 0xfafafa), 'Air conditioner (power sensor)', actions.toggleAc);
  box(ac, 1.05, 0.04, 0.02, 0xcfd8dc, 0, -0.12, 0.16);
  const acLed = ledMat(0x9e9e9e);
  sphere(ac, 0.025, acLed, 0.5, 0.1, 0.16);

  // ---- smoke detector, DHT22, PIR ----
  cyl(house, 0.16, 0.16, 0.06, 0xeceff1, -3.2, 2.75, -3.87).rotation.x = Math.PI / 2;
  const smokeLed = ledMat(0x3fb950);
  sphere(house, 0.03, smokeLed, -3.2, 2.75, -3.82);
  box(house, 0.04, 0.22, 0.16, 0xffffff, 5.88, 1.6, -1);                  // DHT22
  sphere(house, 0.09, 0xffffff, ...LAYOUT.roomPir);
  const roomCone = pirCone(scene, LAYOUT.roomPir, LAYOUT.roomPirTarget, 3.4);

  // ---- Wi-Fi access point + ESP32 board ----
  const [rx, , rz] = LAYOUT.router;
  box(house, 0.45, 0.07, 0.3, 0x263238, rx, 0.74, rz);
  cyl(house, 0.012, 0.012, 0.3, 0x263238, rx - 0.15, 0.9, rz - 0.08);
  cyl(house, 0.012, 0.012, 0.3, 0x263238, rx + 0.15, 0.9, rz - 0.08);
  box(house, 0.25, 0.03, 0.15, 0x1b5e20, -1.0, 0.72, -3.6);

  // ---- per-frame update from the state ----
  let doorAngle = 0, windowAngle = 0;
  function update({ realDt, now }) {
    const k = Math.min(1, realDt * 4);
    lamp.intensity += ((state.energy.light ? 9 : 0) - lamp.intensity) * Math.min(1, realDt * 10);
    bulbMat.emissiveIntensity = lamp.intensity / 3;

    doorAngle += ((state.security.door ? 1.35 : 0) - doorAngle) * k;
    doorPivot.rotation.y = doorAngle;
    windowAngle += ((state.security.window ? 1.1 : 0) - windowAngle) * k;
    sashes.forEach(p => { p.rotation.y = -p.userData.dir * windowAngle; });

    setLed(acLed, state.energy.ac ? 0x00e676 : 0x9e9e9e, state.energy.ac);
    const smokeAlarm = state.env.smoke > state.settings.smokeThresholdPpm;
    setLed(smokeLed, smokeAlarm ? 0xff1744 : 0x3fb950, !smokeAlarm || now % 500 < 250);
    setLed(doorLed, state.security.door ? 0xff1744 : 0x3fb950);
    setLed(winLed, state.security.window ? 0xff1744 : 0x3fb950);

    roomCone.material.opacity = state.t - state.security.lastRoomMotion < 2 ? 0.18 + 0.08 * Math.sin(now / 120) : 0;
  }

  return { group: house, roof, update };
}
