// ============================================================================
// Climate control in the living room: two central-heating radiators (under the
// window and on the left wall) and a wall-mounted air-conditioning unit.
// Radiators glow and send warm air up while heating; the AC opens its flap and
// blows cold air into the room while cooling. Clicking a radiator / the AC
// asks for that appliance (actions.toggleHeating / toggleCooling → MQTT).
// ============================================================================
import * as THREE from 'three';
import { box, cyl, mat, ledMat, setLed, canvasTexture, clickable } from './builders.js';
import { LAYOUT } from './layout.js';
import { state } from '../core/state.js';
import { actions } from '../actions.js';

const FINS = 10, PITCH = 0.13;

const softDot = canvasTexture(32, 32, c => {
  const g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 32, 32);
});

/** Invisible box that receives the clicks for a group of small meshes. */
function hitbox(parent, w, h, d, x, y, z, name, action) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  m.position.set(x, y, z);
  parent.add(m);
  return clickable(m, name, action);
}

function radiator(parent, material, { x, z, rotY }) {
  const g = new THREE.Group();
  g.position.set(x, LAYOUT.floorY, z);
  g.rotation.y = rotY;
  parent.add(g);
  const width = FINS * PITCH;
  for (let i = 0; i < FINS; i++) box(g, 0.09, 0.6, 0.08, material, -width / 2 + PITCH / 2 + i * PITCH, 0.5, 0);
  for (const y of [0.22, 0.78]) cyl(g, 0.025, 0.025, width, material, 0, y, 0).rotation.z = Math.PI / 2;
  cyl(g, 0.035, 0.035, 0.12, 0xb0bec5, width / 2 + 0.05, 0.22, 0);              // thermostatic valve
  hitbox(g, width + 0.15, 0.75, 0.2, 0, 0.5, 0, 'Radiator (central heating)', actions.toggleHeating);
  const glow = new THREE.PointLight(0xff8a3d, 0, 2.2, 2);
  glow.position.set(0, 0.6, 0.35);
  g.add(glow);
  return { group: g, glow, width };
}

/** Small particle stream (warm air / cold air). */
function airflow(parent, n, color, size) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3).fill(-999);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const material = new THREE.PointsMaterial({ color, size, map: softDot, transparent: true, opacity: 0.55, depthWrite: false });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  parent.add(points);
  const vel = new Float32Array(n * 3), life = new Float32Array(n);
  return {
    step(dt, active, spawn) {
      for (let i = 0; i < n; i++) {
        const k = i * 3;
        if (life[i] <= 0) {
          if (active && Math.random() < 0.08) life[i] = spawn(pos, vel, k);
          else { pos[k + 1] = -999; continue; }
        }
        life[i] -= dt;
        pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

export function createClimate(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // ---- radiators (shared material so they glow together) ----
  const heaterMat = mat(0xeceff1, { roughness: 0.4, metalness: 0.2, emissive: 0xff6d00, emissiveIntensity: 0 });
  const radiators = LAYOUT.radiators.map(r => radiator(group, heaterMat, r));

  // ---- air-conditioning split unit on the right wall ----
  const [ax, ay, az] = LAYOUT.ac;
  const ac = new THREE.Group();
  ac.position.set(ax, ay, az);
  group.add(ac);
  clickable(box(ac, 0.24, 0.32, 1.1, mat(0xf5f5f5, { roughness: 0.5 }), 0, 0, 0), 'Air conditioning', actions.toggleCooling);
  box(ac, 0.02, 0.04, 0.9, 0xb0bec5, -0.125, -0.06, 0);                        // air outlet
  const flapPivot = new THREE.Group();
  flapPivot.position.set(-0.12, -0.15, 0);
  ac.add(flapPivot);
  box(flapPivot, 0.12, 0.015, 0.95, 0xe0e0e0, -0.06, 0, 0);
  const acLed = ledMat(0x37474f);
  const led = box(ac, 0.01, 0.03, 0.03, acLed, -0.125, 0.08, 0.42);
  led.castShadow = false;

  // ---- moving air ----
  const warm = airflow(group, 220, 0xffab70, 0.16);
  const cold = airflow(group, 260, 0xb3e5fc, 0.14);
  const spawnWarm = (pos, vel, k) => {
    const r = radiators[Math.floor(Math.random() * radiators.length)];
    const local = new THREE.Vector3((Math.random() - 0.5) * r.width, 0.85, (Math.random() - 0.5) * 0.1);
    const world = r.group.localToWorld(local);
    pos[k] = world.x; pos[k + 1] = world.y; pos[k + 2] = world.z;
    vel[k] = (Math.random() - 0.5) * 0.08; vel[k + 1] = 0.45 + Math.random() * 0.25; vel[k + 2] = (Math.random() - 0.5) * 0.08;
    return 1.6 + Math.random();
  };
  const spawnCold = (pos, vel, k) => {
    pos[k] = ax - 0.2; pos[k + 1] = ay - 0.16; pos[k + 2] = az + (Math.random() - 0.5) * 0.85;
    vel[k] = -(1.1 + Math.random() * 0.5); vel[k + 1] = -(0.25 + Math.random() * 0.3); vel[k + 2] = (Math.random() - 0.5) * 0.3;
    return 1.4 + Math.random() * 0.8;
  };

  let heatK = 0, coolK = 0;
  function update({ dt, realDt }) {
    const heating = state.hvac.mode === 'heat', cooling = state.hvac.mode === 'cool';
    const k = Math.min(1, realDt * 1.5);
    heatK += ((heating ? 1 : 0) - heatK) * k;
    coolK += ((cooling ? 1 : 0) - coolK) * k;

    heaterMat.emissiveIntensity = heatK * 0.55;
    radiators.forEach(r => { r.glow.intensity = heatK * 1.6; });
    flapPivot.rotation.z = -coolK * 0.8;
    setLed(acLed, cooling ? 0x4fc3f7 : 0x37474f, cooling);

    warm.step(dt, heating, spawnWarm);
    cold.step(dt, cooling, spawnCold);
  }

  return { group, update };
}
