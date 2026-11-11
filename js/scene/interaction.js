// Mouse picking: hover highlight + tooltip, click → the object's action.
// A drag (orbiting the camera) is not treated as a click.
import * as THREE from 'three';
import { clickables } from './builders.js';
import { createLogger } from '../core/logger.js';

const log = createLogger('scene:click');

export function setupInteraction(stage, viewEl, tipEl) {
  const { renderer, camera, scene } = stage;
  const canvas = renderer.domElement;
  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  let hovered = null, downAt = null;
  const savedEmissive = new Map();

  function pick(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    mouse.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(clickables, false)[0];
    return hit ? hit.object : null;
  }

  function highlight(obj, on) {
    if (!obj?.material?.emissive) return;
    if (on) {
      obj.material = obj.material.clone();            // do not light up meshes sharing the material
      savedEmissive.set(obj, obj.material.emissive.getHex());
      obj.material.emissive.set(0x1f6feb);
      obj.material.emissiveIntensity = 0.6;
    } else if (savedEmissive.has(obj)) {
      obj.material.emissive.setHex(savedEmissive.get(obj));
      obj.material.emissiveIntensity = 1;
      savedEmissive.delete(obj);
    }
  }

  canvas.addEventListener('pointermove', e => {
    const obj = pick(e.clientX, e.clientY);
    if (obj !== hovered) { highlight(hovered, false); hovered = obj; highlight(obj, true); }
    if (obj) {
      const r = viewEl.getBoundingClientRect();
      tipEl.style.display = 'block';
      tipEl.textContent = '🖱 ' + obj.userData.name;
      tipEl.style.left = (e.clientX - r.left + 14) + 'px';
      tipEl.style.top = (e.clientY - r.top + 10) + 'px';
      canvas.style.cursor = 'pointer';
    } else {
      tipEl.style.display = 'none';
      canvas.style.cursor = 'grab';
    }
  });

  canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
  canvas.addEventListener('click', e => {
    const dragged = downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5;
    downAt = null;
    if (dragged) return;
    const obj = pick(e.clientX, e.clientY);
    if (obj) { log('click', obj.userData.name); obj.userData.action(); }
  });

  return { pick };
}
