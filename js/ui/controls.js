// ============================================================================
// Wires every button / slider of the page to actions.js (and the 3D view
// buttons to the scene API). No logic here: just "this button → that action".
// ============================================================================
import { actions } from '../actions.js';
import { $, bindSegment, setOn } from './dom.js';

const CLICK = {
  armBtn: actions.toggleArmed,
  doorBtn: actions.toggleDoor,
  winBtn: actions.toggleWindow,
  enterBtn: actions.personEnter,
  leaveBtn: actions.personLeave,
  lightBtn: actions.toggleLight,
  tooHotBtn: actions.tooHot,
  tooColdBtn: actions.tooCold,
  valveBtn: actions.toggleValve,
  rainBtn: actions.rain,
  autoCurtainBtn: actions.toggleAutoCurtain,
  curtainBtn: actions.toggleCurtain,
  visitBtn: actions.visitorArrives,
  pause: actions.togglePause,
};

const SLIDERS = {
  thrHi: actions.setTempHigh,
  thrLo: actions.setTempLow,
  thrHum: actions.setHumidityHigh,
  thrM: actions.setMoistureThreshold,
};

export function bindControls(scene) {
  for (const [id, fn] of Object.entries(CLICK)) $(id).addEventListener('click', () => fn());
  for (const [id, fn] of Object.entries(SLIDERS)) $(id).addEventListener('input', e => fn(+e.target.value));

  bindSegment('daynight', v => actions.setNight(v === 'night'));
  bindSegment('speed', v => actions.setSpeed(+v));
  bindSegment('gardenMode', v => actions.setGardenAuto(v === 'auto'));

  if (!scene) return;   // 3D failed to load: panels still work

  bindSegment('camBar', name => scene.goTo(name));
  $('roofBtn').addEventListener('click', () => { const on = !scene.roofVisible(); scene.setRoof(on); setOn('roofBtn', on); });
  let labelsOn = true;
  $('lblBtn').addEventListener('click', () => { labelsOn = !labelsOn; scene.setLabels(labelsOn); setOn('lblBtn', labelsOn); });
  let rotating = false;
  $('rotBtn').addEventListener('click', () => { rotating = !rotating; scene.setAutoRotate(rotating); setOn('rotBtn', rotating); });
  // keep the Roof button in sync when a camera preset hides the roof
  $('camBar').addEventListener('click', () => setOn('roofBtn', scene.roofVisible()));
}
