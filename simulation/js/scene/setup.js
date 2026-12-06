// Renderer, camera, orbit controls, lights and resize handling.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { setEnvironment } from './textures.js';

export function createStage(container, labelsEl) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  container.prepend(renderer.domElement);

  // Procedural room environment: gives the textured materials something to reflect (no HDRI file).
  const pmrem = new THREE.PMREMGenerator(renderer);
  setEnvironment(pmrem.fromScene(new RoomEnvironment(), 0.04).texture);
  pmrem.dispose();

  const labelRenderer = new CSS2DRenderer({ element: labelsEl });

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x87c5f5, 60, 140);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 300);
  camera.position.set(4, 11, 20);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(-1.5, 1, 0);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.minDistance = 4;
  controls.maxDistance = 60;
  controls.autoRotateSpeed = 0.6;

  const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x4a6b3a, 1.0);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
  sun.position.set(-14, 22, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 18, bottom: -18, near: 1, far: 70 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;     // avoids shadow acne on normal-mapped surfaces
  scene.add(sun);

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h);
    labelRenderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  return {
    renderer, labelRenderer, scene, camera, controls, hemi, sun, resize,
    render() { renderer.render(scene, camera); labelRenderer.render(scene, camera); },
  };
}
