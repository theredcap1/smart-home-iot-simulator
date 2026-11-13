// ============================================================================
// ESP32 node — climate control relays (living room).
//   GPIO 22  relay → central-heating radiator circuit (zone valve / boiler call)
//   GPIO 21  relay → air-conditioning unit (or its IR / dry-contact input)
// Listens to home/room/hvac/cmd  {"mode": "heat" | "cool" | "off", "source"?}
// Reports    home/room/hvac/state {"mode", "heating": bool, "cooling": bool, "source"}
//
// Interlock: the firmware never drives both relays at once, whatever it is told.
// The decisions (thresholds, "too hot" / "too cold" requests) are taken by the
// Thermostat Lambda; this node only switches what it is commanded.
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish, subscribe } from '../cloud/iotCore.js';
import { createLogger } from '../core/logger.js';
import { TOPICS } from '../config.js';

const log = createLogger('device:hvac');
const h = state.hvac;
const MODES = ['off', 'heat', 'cool'];

function report() {
  publish(TOPICS.HVAC_STATE, { mode: h.mode, heating: h.mode === 'heat', cooling: h.mode === 'cool', source: h.source });
}

export const hvacNode = {
  init() {
    subscribe(TOPICS.HVAC_CMD, p => hvacNode.setMode(p.mode, p.source || 'cmd'), 'device:hvac-relays');
    report();                                 // boot state (both relays off)
  },

  setMode(mode, source = 'manual') {
    if (!MODES.includes(mode)) { log.warn(`ignored unknown HVAC mode "${mode}"`); return; }
    if (h.mode === mode) return;
    h.mode = mode;
    h.source = source;
    h.since = state.t;
    log(`relays → heat ${mode === 'heat' ? 'ON' : 'off'}, AC ${mode === 'cool' ? 'ON' : 'off'} (${source})`);
    report();
    changed();
  },
};
