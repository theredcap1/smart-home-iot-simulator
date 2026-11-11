// 3D figures that follow the positions computed in world/people.js.
import * as THREE from 'three';
import { box, sphere, mat } from './builders.js';
import { LAYOUT } from './layout.js';
import { resident, visitor, isInsideHouse } from '../world/people.js';

function makeFigure(scene, shirt, pants, skin) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 6, 12), mat(shirt));
  body.position.y = 1.2;
  body.castShadow = true;
  g.add(body);
  sphere(g, 0.17, skin, 0, 1.75, 0);
  sphere(g, 0.18, 0x3e2723, 0, 1.82, -0.03).scale.set(1, 0.6, 1);   // hair
  const limbs = [];
  for (const x of [-0.11, 0.11]) {                                    // legs
    const hip = new THREE.Group(); hip.position.set(x, 0.85, 0); g.add(hip);
    box(hip, 0.13, 0.82, 0.15, pants, 0, -0.41, 0);
    limbs.push(hip);
  }
  for (const x of [-0.3, 0.3]) {                                      // arms
    const shoulder = new THREE.Group(); shoulder.position.set(x, 1.45, 0); g.add(shoulder);
    box(shoulder, 0.1, 0.6, 0.1, shirt, 0, -0.3, 0);
    limbs.push(shoulder);
  }
  scene.add(g);
  return { g, limbs };
}

export function createPeople(scene) {
  const figures = [
    [resident, makeFigure(scene, 0x26a69a, 0x37474f, 0xffcc80)],
    [visitor, makeFigure(scene, 0x5c6bc0, 0x212121, 0xa1887f)],
  ];

  function update() {
    for (const [person, fig] of figures) {
      fig.g.position.set(person.x, isInsideHouse(person) ? LAYOUT.floorY : 0, person.z);
      fig.g.rotation.y = person.heading;
      const swing = person.moving ? Math.sin(person.phase) * 0.6 : 0;
      const [l1, l2, a1, a2] = fig.limbs;
      l1.rotation.x = swing; l2.rotation.x = -swing;
      a1.rotation.x = -swing * 0.8; a2.rotation.x = swing * 0.8;
    }
  }
  return { update };
}
