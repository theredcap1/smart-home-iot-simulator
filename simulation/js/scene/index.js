// ============================================================================
// 3D scene entry point. Builds every part, then runs the render loop.
// Each part exposes update(frame) and only READS the state; changes always go
// through actions.js → devices → MQTT.
// ============================================================================
import { createStage } from './setup.js';
import { createHouse } from './house.js';
import { createGarage } from './garage.js';
import { createGarden } from './garden.js';
import { createPeople } from './people.js';
import { createEffects } from './effects.js';
import { createLabels } from './labels.js';
import { createCameraRig, CAMERA_PRESETS } from './cameras.js';
import { setupInteraction } from './interaction.js';
import { createKeyboardNav } from './keyboardNav.js';
import { createTvDashboard } from './tvDashboard.js';
import { createClimate } from './climate.js';
import { createCctv } from './cctv.js';
import { createCurtains } from './curtains.js';
import { state } from '../core/state.js';

export function initScene({ viewEl, labelsEl, tipEl }) {
  const stage = createStage(viewEl, labelsEl);
  const house = createHouse(stage.scene);
  const garage = createGarage(stage.scene);
  const tv = createTvDashboard(stage.scene);
  const labels = createLabels(stage.scene, labelsEl);
  const cctv = createCctv(stage);
  const parts = [
    house,
    garage,
    createGarden(stage.scene),
    createClimate(stage.scene),
    createCurtains(stage.scene),
    createPeople(stage.scene),
    createEffects(stage),
    tv,
    cctv,
    labels,
  ];
  const rig = createCameraRig(stage);
  const interaction = setupInteraction(stage, viewEl, tipEl);
  const keyboard = createKeyboardNav(stage, { onStart: () => rig.cancel() });

  let previous = performance.now();
  let frames = 0;
  /** Move every part to the current state (camera moves, animations, labels). */
  function advance() {
    const now = performance.now();
    const realDt = Math.min(0.1, (now - previous) / 1000);
    previous = now;
    const frame = { now, realDt, dt: state.paused ? 0 : realDt * state.speed };
    rig.update(realDt);
    keyboard.update(realDt);
    stage.controls.update();
    for (const part of parts) part.update(frame);
  }
  stage.renderer.setAnimationLoop(() => {
    advance();
    stage.render();
    frames++;
  });

  const api = {
    stage,
    presets: Object.keys(CAMERA_PRESETS),
    goTo(name) {
      const preset = rig.goTo(name);
      if (preset.hideRoof) api.setRoof(false);
    },
    setRoof(on) { house.roof.visible = on; garage.roof.visible = on; },
    roofVisible: () => house.roof.visible,
    setLabels: on => labels.setVisible(on),
    setAutoRotate(on) { stage.controls.autoRotate = on; },
    pick: interaction.pick,
    tvCanvas: tv.canvas,      // the TV's dashboard canvas (debug: app.scene.tvCanvas.toDataURL())
    /** One CCTV frame (JPEG data URL). Works in a background tab, where no animation frames run. */
    captureCctv() {
      if (performance.now() - previous > 150) advance();    // the render loop is paused while the tab is hidden
      // a tab that was never shown has not run its ResizeObserver yet: size the renderer now
      if (!stage.renderer.domElement.width && viewEl.clientWidth) stage.resize();
      return cctv.capture(stage.camera);
    },
    stats: () => ({ frames, objects: stage.scene.children.length, drawCalls: stage.renderer.info.render.calls }),
  };
  return api;
}
