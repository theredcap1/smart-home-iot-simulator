// ============================================================================
// ESP32 node — Group 4 (Smart Garden)
// Sensor  : capacitive soil-moisture probe
// Actuator: solenoid valve (listens to home/garden/valve/cmd)
// Includes a soil model: drying (fast in summer, slow in winter), watering, rain.
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish, subscribe } from '../cloud/iotCore.js';
import { TOPICS, SIM, SEASONS } from '../config.js';

const g = state.garden;

export const gardenNode = {
  init() {
    subscribe(TOPICS.VALVE_CMD, p => gardenNode.setValve(p.valve === 'open', 'cmd'), 'device:solenoid-valve');
  },

  /** source: 'manual' (UI) or 'cmd' (Lambda command) */
  setValve(open, source = 'manual') {
    if (g.valve === open) return;
    g.valve = open;
    publish(TOPICS.VALVE_STATE, { valve: open ? 'open' : 'closed', source });
    changed();
  },

  startRain(seconds = 15) { g.rain = seconds; changed(); },

  tick(t) {
    simulateSoil();
    if (t % SIM.TELEMETRY_PERIOD_S === 2) {
      publish(TOPICS.SOIL, { moisture: Math.round(g.moisture), valve: g.valve ? 'open' : 'closed' });
    }
  },
};

function simulateSoil() {
  if (g.rain > 0) { g.rain--; g.moisture += 1.6; }
  if (g.valve) g.moisture += 2.2;
  const drying = SEASONS[state.season].soilDrying[state.night ? 'night' : 'day'];
  g.moisture -= drying * (0.8 + Math.random() * 0.4);
  g.moisture = Math.max(0, Math.min(100, g.moisture));
}
