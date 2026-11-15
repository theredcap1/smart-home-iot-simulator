// ============================================================================
// Dashboard controls → simulator actions (same names as js/actions.js).
// Sliders send their value when released; the label follows while dragging.
// ============================================================================
import { $ } from '../ui/dom.js';
import { state } from '../core/state.js';
import { act } from './link.js';

const CLICK = {
  dTooHot: () => act('tooHot'),
  dTooCold: () => act('tooCold'),
  dResume: () => act('resumeThermostat'),
  dArm: () => act('toggleArmed'),
  dDoor: () => act('toggleDoor'),
  dWindow: () => act('toggleWindow'),
  dLight: () => act('toggleLight'),
  dCurtains: () => act('toggleCurtains'),
  dValve: () => act('toggleValve'),
  dRain: () => act('rain'),
  dBlindsUp: () => act('setBlindsPosition', 100),
  dBlindsDown: () => act('setBlindsPosition', 0),
  dAutoBlinds: () => act('toggleAutoBlinds'),
  dThermoAuto: () => act('toggleThermostatAuto'),   // toggled in the simulator: never from a stale copy
  dAutoWater: () => act('toggleGardenAuto'),
  dFaceAccess: () => act('toggleFaceAccess'),
  dGarage: () => act('toggleBlinds'),
};

const SLIDERS = {
  dHeatOn: 'setHeatOnBelow',
  dHeatOff: 'setHeatOffAt',
  dAcOn: 'setAcOnAbove',
  dAcOff: 'setAcOffAt',
  dAlertHot: 'setTempHigh',
  dAlertCold: 'setTempLow',
  dAlertHum: 'setHumidityHigh',
  dMoistThr: 'setMoistureThreshold',
  dMoistHyst: 'setMoistureHysteresis',
  dBlindsPos: 'setBlindsPosition',
  dAutoClose: 'setBlindsAutoClose',
  dBrightness: 'setLampBrightness',
};

const SEGMENTS = {
  dHvacMode: v => act('setHvacMode', v),
  dLampMode: v => act('setLampMode', v),
};

export function bindDashboardControls() {
  for (const [id, fn] of Object.entries(CLICK)) $(id).addEventListener('click', fn);

  for (const [id, action] of Object.entries(SLIDERS)) {
    const el = $(id), label = $(id + 'V');
    el.addEventListener('input', () => { el.dataset.dragging = '1'; label.textContent = el.value; });
    el.addEventListener('change', () => { el.dataset.dragging = ''; act(action, +el.value); });
    el.addEventListener('blur', () => { el.dataset.dragging = ''; });
  }

  // real house: Connect uses the prefix typed in the form, Disconnect keeps it
  $('remoteForm').addEventListener('submit', e => {
    e.preventDefault();
    if (state.remote.enabled) act('setRemote', false);
    else act('setRemote', true, $('dRemotePrefix').value.trim());
  });

  for (const [id, fn] of Object.entries(SEGMENTS)) {
    $(id).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) fn(b.dataset.v);
    });
  }
}
