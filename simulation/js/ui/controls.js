// ============================================================================
// Wires every button / slider of the page to actions.js (and the 3D view
// buttons to the scene API). No logic here: just "this button → that action".
// ============================================================================
import { actions } from '../actions.js';
import { $, bindSegment, setOn } from './dom.js';

const CLICK = {
  armBtn: actions.toggleArmed,
  alarmBtn: actions.toggleAlarm,
  doorBtn: actions.toggleDoor,
  winBtn: actions.toggleWindow,
  lightBtn: actions.toggleLight,
  curtainsBtn: actions.toggleCurtains,
  remoteBtn: actions.toggleRemote,
  tooHotBtn: actions.tooHot,
  tooColdBtn: actions.tooCold,
  rainBtn: actions.rain,
  blindsBtn: actions.toggleBlinds,
  pause: actions.togglePause,
};

export function bindControls(scene) {
  for (const [id, fn] of Object.entries(CLICK)) $(id).addEventListener('click', () => fn());

  bindSegment('daynight', v => actions.setNight(v === 'night'));
  bindSegment('speed', v => actions.setSpeed(+v));

  $('hintClose').addEventListener('click', () => { $('hint').hidden = true; });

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
