// ============================================================================
// Visual effects: day/night sky, stars, moon, clouds, particles (sprinkler
// water, smoke, AC airflow, rain), Wi-Fi rings on each MQTT message, alarm beacon.
// ============================================================================
import * as THREE from 'three';
import { cyl, sphere, canvasTexture } from './builders.js';
import { LAYOUT } from './layout.js';
import { state } from '../core/state.js';
import { bus } from '../core/bus.js';

const SKY_DAY = new THREE.Color(0x87c5f5), SKY_NIGHT = new THREE.Color(0x070d1f), SKY_RAIN = new THREE.Color(0x6b7b8c);

const softDot = canvasTexture(64, 64, c => {
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
});

function particles(scene, n, color, size, opacity = 1) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3).fill(-999);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const material = new THREE.PointsMaterial({ color, size, map: softDot, transparent: true, opacity, depthWrite: false });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  scene.add(points);
  return { n, pos, vel: new Float32Array(n * 3), life: new Float32Array(n), geo, material };
}

export function createEffects(stage) {
  const { scene, sun, hemi } = stage;

  // ---- sky objects ----
  const starPositions = [];
  for (let i = 0; i < 700; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI * 0.45;
    starPositions.push(Math.cos(th) * Math.sin(ph) * 140, Math.cos(ph) * 140, Math.sin(th) * Math.sin(ph) * 140);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.6, transparent: true, opacity: 0 }));
  scene.add(stars);
  const moon = sphere(scene, 2.2, new THREE.MeshBasicMaterial({ color: 0xeceff1 }), -40, 45, -60);

  const clouds = new THREE.Group();
  scene.add(clouds);
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
  for (let c = 0; c < 5; c++) {
    const cg = new THREE.Group();
    cg.position.set(-30 + c * 15, 14 + Math.random() * 4, -20 - Math.random() * 10);
    for (let j = 0; j < 4; j++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(1.5 + Math.random(), 12, 10), cloudMat);
      puff.position.set(j * 1.6, Math.random() * 0.8, Math.random());
      cg.add(puff);
    }
    clouds.add(cg);
  }

  // ---- particles ----
  const water = particles(scene, 500, 0x81d4fa, 0.13, 0.9);
  const smoke = particles(scene, 160, 0x8f969c, 0.9, 0);
  const air = particles(scene, 80, 0xe1f5fe, 0.12, 0.7);
  const rain = particles(scene, 600, 0xb3e5fc, 0.08, 0.8);

  // ---- Wi-Fi rings (pulse on every MQTT message) ----
  const rings = [];
  for (let i = 0; i < 3; i++) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.02, 8, 40), new THREE.MeshBasicMaterial({ color: 0x7ee787, transparent: true, opacity: 0 }));
    r.rotation.x = Math.PI / 2;
    r.position.set(...LAYOUT.router);
    r.raycast = () => {};
    scene.add(r);
    rings.push(r);
  }
  let wifiPhase = 99;
  bus.on('mqtt:message', () => { wifiPhase = 0; });

  // ---- alarm beacon ----
  const [bx, by, bz] = LAYOUT.beacon;
  cyl(scene, 0.12, 0.14, 0.08, 0x333333, bx, by - 0.12, bz);
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0x5a0010, emissive: 0xff1744, emissiveIntensity: 0 });
  sphere(scene, 0.16, beaconMat, bx, by, bz);
  const beaconLight = new THREE.PointLight(0xff1744, 0, 4, 2);
  beaconLight.position.set(bx, by + 0.3, bz + 0.55);
  scene.add(beaconLight);

  let nightK = 0, beaconT = 0;

  function updateSky(dt, realDt) {
    nightK += ((state.night ? 1 : 0) - nightK) * Math.min(1, realDt * 2);
    const sky = SKY_DAY.clone().lerp(SKY_NIGHT, nightK);
    if (state.garden.rain > 0) sky.lerp(SKY_RAIN, 0.5 * (1 - nightK));
    scene.background = sky;
    scene.fog.color.copy(sky);
    sun.intensity = 2.6 * (1 - nightK) * (state.garden.rain > 0 ? 0.5 : 1) + 0.15;
    sun.color.set(nightK > 0.5 ? 0x9fb4ff : 0xfff1d6);
    hemi.intensity = 1.0 - nightK * 0.85;
    stars.material.opacity = nightK;
    moon.visible = nightK > 0.3;
    cloudMat.opacity = 0.9 * (1 - nightK * 0.8);
    clouds.children.forEach((c, i) => { c.position.x += dt * 0.3 * (1 + i * 0.1); if (c.position.x > 40) c.position.x = -40; });
  }

  function updateWater(dt) {
    const { pos, vel, n } = water;
    const [sx, sy, sz] = LAYOUT.sprinkler;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      if (pos[k + 1] < 0.2) {
        if (state.garden.valve && Math.random() < 0.25) {
          const ang = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 2.2;
          pos[k] = sx; pos[k + 1] = sy; pos[k + 2] = sz;
          vel[k] = Math.cos(ang) * sp; vel[k + 1] = 3 + Math.random() * 1.5; vel[k + 2] = Math.sin(ang) * sp * 0.75;
        } else { pos[k + 1] = -999; continue; }
      }
      vel[k + 1] -= 9.8 * dt;
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
    }
    water.geo.attributes.position.needsUpdate = true;
  }

  function updateSmoke(dt) {
    const { pos, vel, life, n } = smoke;
    const [x0, y0, z0] = LAYOUT.smokeSource;
    smoke.material.opacity = Math.min(1, state.env.smoke / 500) * 0.55;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      life[i] -= dt * 0.35;
      if (life[i] <= 0) {
        life[i] = 1;
        pos[k] = x0 + (Math.random() - 0.5) * 0.8; pos[k + 1] = y0; pos[k + 2] = z0 + Math.random() * 0.4;
        vel[k] = (Math.random() - 0.5) * 0.6; vel[k + 1] = 0.5 + Math.random() * 0.4; vel[k + 2] = Math.random() * 0.5;
      }
      pos[k] += vel[k] * dt; pos[k + 1] = Math.min(2.85, pos[k + 1] + vel[k + 1] * dt); pos[k + 2] += vel[k + 2] * dt;
      if (pos[k + 1] >= 2.85) vel[k + 2] += 0.2 * dt;     // spreads along the ceiling
    }
    smoke.geo.attributes.position.needsUpdate = true;
  }

  function updateAir(dt) {
    const { pos, vel, life, n } = air;
    const [ax, ay, az] = LAYOUT.acVent;
    air.material.opacity = state.energy.ac ? 0.7 : 0;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      life[i] -= dt * 0.8;
      if (life[i] <= 0) {
        life[i] = 1;
        pos[k] = ax - 0.5 + Math.random(); pos[k + 1] = ay; pos[k + 2] = az;
        vel[k] = (Math.random() - 0.5) * 0.3; vel[k + 1] = -0.6; vel[k + 2] = 1.0 + Math.random() * 0.4;
      }
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
    }
    air.geo.attributes.position.needsUpdate = true;
  }

  function updateRain(dt) {
    const { pos, n } = rain;
    rain.material.opacity = state.garden.rain > 0 ? 0.8 : 0;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      if (pos[k + 1] < 0 || pos[k + 1] > 50) {
        pos[k] = -22 + Math.random() * 40; pos[k + 1] = 8 + Math.random() * 6; pos[k + 2] = -8 + Math.random() * 20;
      }
      pos[k + 1] -= 12 * dt;
    }
    rain.geo.attributes.position.needsUpdate = true;
  }

  function updateRings(realDt) {
    wifiPhase += realDt;
    rings.forEach((r, i) => {
      const ph = wifiPhase - i * 0.15;
      if (ph < 0 || ph > 0.9) { r.material.opacity = 0; return; }
      const s = 1 + ph * 4;
      r.scale.set(s, s, s);
      r.material.opacity = 0.9 * (1 - ph / 0.9);
    });
  }

  function updateBeacon(realDt) {
    beaconT += realDt;
    const alarm = state.security.alarm || state.env.smoke > state.settings.smokeThresholdPpm;
    const on = alarm && Math.sin(beaconT * 14) > 0;
    beaconMat.emissiveIntensity = on ? 3 : 0;
    beaconLight.intensity = on ? 4 : 0;
  }

  function update({ dt, realDt }) {
    updateSky(dt, realDt);
    updateWater(dt);
    updateSmoke(dt);
    updateAir(dt);
    updateRain(dt);
    updateRings(realDt);
    updateBeacon(realDt);
  }

  return { update };
}
