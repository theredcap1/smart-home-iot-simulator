// ============================================================================
// Soil-moisture control that opens over the 3D view when the soil bed or the
// probe is clicked. Changes the SIMULATED soil (world/soil.js); the probe then
// reports the new value over MQTT and the irrigation Lambda reacts.
// ============================================================================
import { state, hasValue } from '../core/state.js';
import { bus } from '../core/bus.js';
import { actions } from '../actions.js';
import { $, setText } from './dom.js';

let dragging = false;

function render() {
  if ($('soilPop').hidden) return;
  const g = state.garden;
  setText('soilPopV', `${Math.round(g.actual)} %`);
  if (!dragging) $('soilSlider').value = String(Math.round(g.actual));
  setText('soilPopSub', hasValue(g.moisture)
    ? `Probe last reported ${Math.round(g.moisture)} % · valve ${g.valve ? 'open' : 'closed'}`
    : 'Waiting for the first probe reading…');
}

export function initSoilControl() {
  const pop = $('soilPop');
  bus.on('ui:soil', () => { pop.hidden = false; render(); });
  $('soilPopClose').addEventListener('click', () => { pop.hidden = true; });
  const slider = $('soilSlider');
  slider.addEventListener('input', () => { dragging = true; actions.setSoilMoisture(+slider.value, false); });
  slider.addEventListener('change', () => { dragging = false; actions.setSoilMoisture(+slider.value); });
  $('soilDry').addEventListener('click', () => actions.adjustSoil(-15));
  $('soilWet').addEventListener('click', () => actions.adjustSoil(15));
  bus.on('tick', render);
  bus.on('state:changed', render);
}
