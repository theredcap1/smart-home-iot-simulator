// Group 4 — automatic watering.
//   scheduled  runs periodically (EventBridge, "every hour" scaled to SIM.GARDEN_SCHEDULE_S),
//              reads the LATEST moisture from Timestream and opens/closes the valve.
//   onSoil     triggered by each soil message: closes the valve as soon as the soil is wet
//              enough so the garden is not over-watered between two scheduled runs.
// The valve closes at threshold + hysteresis to avoid switching on and off around 30 %.
import { defineLambda } from './runtime.js';
import { timestream } from '../storage.js';
import { state } from '../../core/state.js';
import { TOPICS } from '../../config.js';

const closeLevel = () => state.settings.moistureThreshold + state.settings.moistureHysteresis;

export const gardenLambda = defineLambda('GardenIrrigation', {
  scheduled(event, ctx) {
    if (!state.settings.gardenAuto) { ctx.log('manual mode → skipped'); return; }
    const moisture = timestream.latest('moisture');
    if (moisture === undefined) { ctx.log('no data in Timestream yet'); return; }
    const open = state.garden.valve;
    const threshold = state.settings.moistureThreshold;

    if (moisture < threshold && !open) {
      ctx.log(`moisture ${moisture}% < ${threshold}% → {"valve":"open"}`);
      ctx.command(TOPICS.VALVE_CMD, { valve: 'open' });
    } else if (moisture >= closeLevel() && open) {
      ctx.log(`moisture ${moisture}% ≥ ${closeLevel()}% → {"valve":"close"}`);
      ctx.command(TOPICS.VALVE_CMD, { valve: 'close' });
    } else {
      ctx.log(`moisture ${moisture}% → no change (valve ${open ? 'open' : 'closed'})`);
    }
  },

  onSoil(event, ctx) {
    if (state.settings.gardenAuto && state.garden.valve && event.moisture >= closeLevel()) {
      ctx.log(`moisture ${event.moisture}% reached ${closeLevel()}% → {"valve":"close"}`);
      ctx.command(TOPICS.VALVE_CMD, { valve: 'close' });
    }
  },
});
