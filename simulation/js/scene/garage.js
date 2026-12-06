// ============================================================================
// Garage (x 6.3..12.3, z -3..4): walls, car, motorised venetian blinds across
// the opening (headrail with motor, aluminium slats, ladder cords, bottom rail),
// PIR facing the driveway. Opening = the slats tilt open, then the stack is
// raised into the headrail; closing does the reverse.
// ============================================================================
import * as THREE from 'three';
import { box, cyl, sphere, mat, ledMat, setLed, pirCone, clickable } from './builders.js';
import { LAYOUT } from './layout.js';
import { plaster, concrete, brushedMetal, carPaint } from './textures.js';
import { state } from '../core/state.js';
import { actions } from '../actions.js';

const OPENING = { width: 4.6, height: 2.3, x: 9.3, z: 4.14 };
const BLINDS = {
  slats: 26,
  slatDepth: 0.1,     // slat width front-to-back (when horizontal)
  stack: 0.016,       // slat spacing once raised into the stack
  tiltClosed: 1.35,   // rad: slats nearly vertical and overlapping = closed
  tiltPhase: 0.15,    // first 15 % of the travel only tilts the slats
};
const TOP = OPENING.height - 0.02;                        // underside of the headrail
const PITCH = (TOP - 0.06) / BLINDS.slats;                // slat spacing when lowered
const smooth = k => k * k * (3 - 2 * k);

/** Slat tilt and lift for a blinds position p (0 closed … 1 open). */
function blindsPose(p) {
  const tilt = BLINDS.tiltClosed * (1 - smooth(Math.min(1, p / BLINDS.tiltPhase)));
  const lift = smooth(Math.max(0, (p - BLINDS.tiltPhase) / (1 - BLINDS.tiltPhase)));
  return { tilt, spacing: PITCH * (1 - lift) + BLINDS.stack * lift };
}

export function createGarage(scene) {
  const garage = new THREE.Group();
  scene.add(garage);
  const T = 0.18, wall = plaster(0xcfd8dc);

  // ground, driveway, sidewalk
  box(scene, 5.2, 0.02, 9, concrete(0x9aa0a6), 9.3, 0.01, 8.5);
  box(scene, 40, 0.03, 2, concrete(0xb0b0b0), 0, 0.015, 14);

  // walls
  box(garage, 5.8, 0.12, 6.8, concrete(0x8f969c), 9.3, 0.06, 0.5);
  box(garage, 6, 2.8, T, wall, 9.3, 1.4, -3);
  box(garage, T, 2.8, 7, wall, 12.3, 1.4, 0.5);
  box(garage, T, 2.8, 7, wall, 6.3, 1.4, 0.5);
  box(garage, 0.7, 2.8, T, wall, 6.65, 1.4, 4);
  box(garage, 0.7, 2.8, T, wall, 11.95, 1.4, 4);
  box(garage, 4.6, 0.5, T, wall, 9.3, 2.55, 4);
  const roof = box(garage, 6.5, 0.15, 7.6, brushedMetal(0x78909c, 0.6), 9.3, 2.95, 0.5);
  roof.rotation.x = 0.06;

  // car
  const car = new THREE.Group();
  car.position.set(9.3, 0.12, 0.6);
  garage.add(car);
  const paint = carPaint(0xd32f2f);
  box(car, 1.8, 0.6, 4, paint, 0, 0.55, 0);
  box(car, 1.55, 0.55, 2.1, paint, 0, 1.1, -0.2);
  box(car, 1.5, 0.45, 0.04, new THREE.MeshStandardMaterial({ color: 0x90caf9, roughness: 0.1 }), 0, 1.1, 0.86).rotation.x = -0.4;
  for (const [x, z] of [[-0.9, 1.3], [0.9, 1.3], [-0.9, -1.3], [0.9, -1.3]]) cyl(car, 0.36, 0.36, 0.25, 0x212121, x, 0.36, z).rotation.z = Math.PI / 2;
  for (const x of [-0.6, 0.6]) sphere(car, 0.1, ledMat(0xfff59d), x, 0.6, 2.0);

  // electric venetian blinds: headrail (motor inside), slats, ladder cords, bottom rail
  const slatW = OPENING.width - 0.1, z = OPENING.z + 0.05;
  box(garage, OPENING.width + 0.1, 0.1, 0.14, 0xeceff1, OPENING.x, TOP + 0.05, z);                  // headrail
  const motorLed = ledMat(0x37474f);
  box(garage, 0.04, 0.03, 0.01, motorLed, OPENING.x + OPENING.width / 2 - 0.15, TOP + 0.05, z + 0.075).castShadow = false;
  const slatMat = brushedMetal(0xcfd8dc, 0.6);
  const slats = [];
  for (let i = 0; i < BLINDS.slats; i++) {
    const s = box(garage, slatW, 0.01, BLINDS.slatDepth, slatMat, OPENING.x, TOP - PITCH * (i + 1), z);
    clickable(s, 'Garage electric blinds', actions.toggleBlinds);
    slats.push(s);
  }
  const bottomRail = clickable(box(garage, slatW, 0.035, 0.11, 0xb0bec5, OPENING.x, 0.1, z), 'Garage electric blinds', actions.toggleBlinds);
  const cords = [-1.4, 0, 1.4].map(dx => {
    const c = cyl(garage, 0.006, 0.006, 1, 0xf5f5f5, OPENING.x + dx, TOP / 2, z, 6);
    c.castShadow = false;
    return c;
  });

  // PIR
  sphere(garage, 0.1, 0xffffff, ...LAYOUT.garagePir);
  const cone = pirCone(scene, LAYOUT.garagePir, LAYOUT.garagePirTarget, 3.2);

  function update({ now }) {
    const { tilt, spacing } = blindsPose(state.garage.blinds);
    slats.forEach((s, i) => { s.position.y = TOP - spacing * (i + 1); s.rotation.x = tilt; });
    const bottomY = TOP - spacing * (BLINDS.slats + 0.6);
    bottomRail.position.y = bottomY;
    cords.forEach(c => { c.scale.y = TOP - bottomY; c.position.y = (TOP + bottomY) / 2; });
    const moving = Math.abs(state.garage.blinds - state.garage.target) > 0.01;
    setLed(motorLed, moving && Math.floor(now / 250) % 2 ? 0x76ff03 : 0x37474f, moving);
    cone.material.opacity = state.t - state.security.lastGarageMotion < 2 ? 0.18 + 0.08 * Math.sin(now / 120) : 0;
  }

  return { group: garage, roof, update };
}
