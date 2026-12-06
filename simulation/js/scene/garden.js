// ============================================================================
// Garden (x -17..-4.5): soil bed whose colour follows moisture, plants that
// droop when dry, tree, fence, pipe, sprinkler, solenoid valve, soil probe.
// Soil colour and plant droop follow the LAST soil reading received over MQTT;
// with no reading yet the soil keeps a neutral colour. Clicking the soil bed or
// the probe opens the soil-moisture control (the soil itself is simulated).
// ============================================================================
import * as THREE from 'three';
import { box, cyl, sphere, mat, ledMat, setLed, clickable } from './builders.js';
import { LAYOUT } from './layout.js';
import { grass, soil as soilDirt, concrete, woodDark, brushedMetal, tilePlaneUV } from './textures.js';
import { state, hasValue } from '../core/state.js';
import { actions } from '../actions.js';

const DRY = new THREE.Color(0xb48c64), WET = new THREE.Color(0x3e2a1c), NO_DATA = new THREE.Color(0x8d6e63);
const FLOWERS = [0xec407a, 0xffca28, 0xab47bc, 0xff7043, 0xffffff, 0x42a5f5];

export function createGarden(scene) {
  const garden = new THREE.Group();
  scene.add(garden);

  const groundMat = grass(0x5fa84a);
  const groundGeo = new THREE.PlaneGeometry(120, 90);
  tilePlaneUV(groundGeo, 120, 90, groundMat.userData.tileSize);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const stone = concrete(0xbdb3a3);
  for (let i = 0; i < 4; i++) box(scene, 0.7, 0.04, 0.5, stone, -4.9 - i * 0.9, 0.02, 0.9 + (i % 2) * 0.15); // path stones

  // soil bed + border
  const soil = soilDirt(0x8d6e63);
  clickable(box(garden, 8, 0.25, 6, soil, -10.5, 0.12, 0.5), 'Garden soil — set moisture', actions.openSoilControl);
  const curb = concrete(0x9e9e9e);
  box(garden, 8.3, 0.3, 0.15, curb, -10.5, 0.15, 3.55);
  box(garden, 8.3, 0.3, 0.15, curb, -10.5, 0.15, -2.55);
  box(garden, 0.15, 0.3, 6.2, curb, -14.6, 0.15, 0.5);
  box(garden, 0.15, 0.3, 6.2, curb, -6.4, 0.15, 0.5);

  // plants
  const plants = [];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
    if (i === 2 && j === 1) continue;                     // sprinkler spot
    const p = new THREE.Group();
    p.position.set(-13.5 + i * 1.5, 0.25, -1.3 + j * 1.8);
    garden.add(p);
    cyl(p, 0.03, 0.04, 0.7, 0x2e7d32, 0, 0.35, 0, 6);
    sphere(p, 0.22, 0x43a047, 0, 0.3, 0).scale.set(1.3, 0.5, 1.3);
    sphere(p, 0.14, FLOWERS[(i + j) % FLOWERS.length], 0, 0.75, 0);
    p.userData.phase = Math.random() * 6;
    plants.push(p);
  }

  // tree
  cyl(garden, 0.25, 0.35, 3, woodDark(0x6d4c41), -15, 1.5, -4.5);
  sphere(garden, 1.6, 0x388e3c, -15, 3.8, -4.5);
  sphere(garden, 1.1, 0x43a047, -14, 3.2, -3.8);
  sphere(garden, 1.1, 0x2e7d32, -16, 3.3, -3.8);

  // fence
  const wood = woodDark(0xd7b98e);
  for (let x = -17; x <= -4.5; x += 1.25) box(garden, 0.1, 1.1, 0.1, wood, x, 0.55, -6.5);
  box(garden, 12.6, 0.08, 0.06, wood, -10.75, 0.85, -6.5);
  box(garden, 12.6, 0.08, 0.06, wood, -10.75, 0.45, -6.5);
  for (let z = -6.5; z <= 7; z += 1.25) box(garden, 0.1, 1.1, 0.1, wood, -17, 0.55, z);
  box(garden, 0.06, 0.08, 13.5, wood, -17, 0.85, 0.25);
  box(garden, 0.06, 0.08, 13.5, wood, -17, 0.45, 0.25);

  // pipe: house wall → valve → sprinkler
  const pipe = brushedMetal(0x78909c, 0.5);
  cyl(garden, 0.06, 0.06, 6.0, pipe, -7.1, 0.3, -2.0).rotation.z = Math.PI / 2;
  cyl(garden, 0.06, 0.06, 2.5, pipe, -10.1, 0.3, -0.75).rotation.x = Math.PI / 2;
  const [sx, , sz] = LAYOUT.sprinkler;
  cyl(garden, 0.08, 0.1, 0.45, 0x607d8b, sx, 0.45, sz);

  // solenoid valve
  const valve = new THREE.Group();
  valve.position.set(-5.0, 0.35, -2.0);
  garden.add(valve);
  clickable(box(valve, 0.5, 0.45, 0.4, 0x455a64), 'Solenoid valve', actions.toggleValve);
  clickable(cyl(valve, 0.14, 0.14, 0.3, 0x263238, 0, 0.35, 0), 'Solenoid valve', actions.toggleValve);
  const valveLed = ledMat(0xb71c1c);
  sphere(valve, 0.06, valveLed, 0, 0.1, 0.22);

  // soil moisture probe
  clickable(box(garden, 0.08, 0.6, 0.03, 0xffb300, -8.2, 0.35, 2.6), 'Soil moisture probe', actions.openSoilControl);
  clickable(box(garden, 0.3, 0.18, 0.1, 0x263238, -8.2, 0.72, 2.6), 'Soil moisture probe', actions.openSoilControl);

  function update({ now }) {
    const m = state.garden.moisture;
    const known = hasValue(m);
    if (known) soil.color.copy(DRY).lerp(WET, m / 100); else soil.color.copy(NO_DATA);
    setLed(valveLed, state.garden.valve ? 0x00e676 : 0xb71c1c);
    const droop = known && m < 25 ? (25 - m) / 25 : 0;
    plants.forEach((p, i) => {
      p.rotation.z = droop * 0.9 * (i % 2 ? 1 : -1) + Math.sin(now / 900 + p.userData.phase) * 0.04;
      p.scale.setScalar(1 - droop * 0.25);
    });
  }

  return { group: garden, update };
}
