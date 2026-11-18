// ============================================================================
// Dashboard controls → simulator actions (same names as js/actions.js).
// Sliders send on release; brightness is debounced ~250 ms while dragging.
// ============================================================================
import { $ } from '../ui/dom.js';
import { bus } from '../core/bus.js';
import { state } from '../core/state.js';
import { act, link } from './link.js';
import { sendActionCommand } from '../net/deviceCommands.js';
import { links, setLink, resetLinks, normalizeLink } from '../net/links.js';

function dispatch(action, ...args) {
  if (!link.online) sendActionCommand(action, ...args);
  act(action, ...args);
}

const CLICK = {
  dTooHot: () => dispatch('tooHot'),
  dTooCold: () => dispatch('tooCold'),
  dResume: () => dispatch('resumeThermostat'),
  dArm: () => dispatch('toggleArmed'),
  dAlarm: () => dispatch('toggleAlarm'),
  dDoor: () => dispatch('toggleDoor'),
  dWindow: () => dispatch('toggleWindow'),
  dLight: () => dispatch('toggleLight'),
  dCurtains: () => dispatch('toggleCurtains'),
  dValve: () => dispatch('toggleValve'),
  dRain: () => dispatch('rain'),
  dBlindsUp: () => dispatch('setBlindsPosition', 100),
  dBlindsDown: () => dispatch('setBlindsPosition', 0),
  dAutoBlinds: () => dispatch('toggleAutoBlinds'),
  dThermoAuto: () => dispatch('toggleThermostatAuto'),   // toggled in the simulator: never from a stale copy
  dAutoWater: () => dispatch('toggleGardenAuto'),
  dFaceAccess: () => dispatch('toggleFaceAccess'),
  dGarage: () => dispatch('toggleBlinds'),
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
};

const BRIGHTNESS_DEBOUNCE_MS = 250;

const SEGMENTS = {
  dHvacMode: v => dispatch('setHvacMode', v),
  dLampMode: v => dispatch('setLampMode', v),
};

export function bindDashboardControls() {
  for (const [id, fn] of Object.entries(CLICK)) $(id).addEventListener('click', fn);

  for (const [id, action] of Object.entries(SLIDERS)) {
    const el = $(id), label = $(id + 'V');
    el.addEventListener('input', () => { el.dataset.dragging = '1'; label.textContent = el.value; });
    el.addEventListener('change', () => { el.dataset.dragging = ''; dispatch(action, +el.value); });
    el.addEventListener('blur', () => { el.dataset.dragging = ''; });
  }

  const brightness = $('dBrightness');
  const brightnessLabel = $('dBrightnessV');
  let brightnessTimer = null;
  brightness.addEventListener('input', () => {
    brightness.dataset.dragging = '1';
    brightnessLabel.textContent = brightness.value;
    clearTimeout(brightnessTimer);
    brightnessTimer = setTimeout(() => {
      brightness.dataset.dragging = '';
      dispatch('setLampBrightness', +brightness.value);
    }, BRIGHTNESS_DEBOUNCE_MS);
  });
  brightness.addEventListener('change', () => { brightness.dataset.dragging = ''; });
  brightness.addEventListener('blur', () => { brightness.dataset.dragging = ''; });

  // real house: Connect uses the prefix typed in the form, Disconnect keeps it
  $('remoteForm').addEventListener('submit', e => {
    e.preventDefault();
    if (state.remote.enabled) act('setRemote', false);
    else act('setRemote', true, $('dRemotePrefix').value.trim());
  });

  // connection links: edit the broker / HTTP API here instead of in config.js
  for (const id of ['dBrokerUrl', 'dApiUrl']) {
    $(id).addEventListener('input', () => { $(id).dataset.dirty = '1'; });
  }
  $('linkForm').addEventListener('submit', e => {
    e.preventDefault();
    const broker = normalizeLink('brokerUrl', $('dBrokerUrl').value);
    const api = normalizeLink('apiUrl', $('dApiUrl').value);
    if (!broker || !api) {
      $('dLinkErr').textContent = 'Broker must be ws:// or wss:// and the API must be http:// or https://.';
      return;
    }
    $('dLinkErr').textContent = '';
    delete $('dBrokerUrl').dataset.dirty;
    delete $('dApiUrl').dataset.dirty;
    setLink('brokerUrl', broker);
    setLink('apiUrl', api);
    act('setRemote', state.remote.enabled, $('dRemotePrefix').value.trim() || state.remote.prefix, broker);
    act('setApiUrl', api);
    bus.emit('toast', {
      title: 'Connection links saved',
      sub: link.online ? `${broker} · ${api}` : 'Saved here — open the simulator to apply the broker',
      kind: 'ok',
    });
  });

  $('dLinkDefaults').addEventListener('click', () => {
    resetLinks();
    act('resetLinks');
    act('setRemote', state.remote.enabled, state.remote.prefix, links.brokerUrl);
    delete $('dBrokerUrl').dataset.dirty;
    delete $('dApiUrl').dataset.dirty;
    $('dLinkErr').textContent = '';
  });

  for (const [id, fn] of Object.entries(SEGMENTS)) {
    $(id).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) fn(b.dataset.v);
    });
  }
}
