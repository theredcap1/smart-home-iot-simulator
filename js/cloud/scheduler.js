// ============================================================================
// Amazon EventBridge schedules (simulated): Lambdas that run on a timer
// instead of on a message.
// ============================================================================
import { SIM } from '../config.js';
import { gardenLambda } from './lambdas/gardenLambda.js';
import { energyLambda } from './lambdas/energyLambda.js';
import { garageLambda } from './lambdas/garageLambda.js';

export const SCHEDULES = [
  { name: 'garden-irrigation (rate 1 hour)', everyS: SIM.GARDEN_SCHEDULE_S, run: () => gardenLambda.scheduled() },
  { name: 'light-inactivity (rate 1 s)', everyS: 1, run: () => energyLambda.checkInactivity({}, { quiet: true }) },
  { name: 'garage-autoclose (rate 1 s)', everyS: 1, run: () => garageLambda.checkAutoClose({}, { quiet: true }) },
];

export function runSchedules(t) {
  for (const s of SCHEDULES) if (t % s.everyS === 0) s.run();
}

/** Seconds until the next garden run (shown in the Garden panel). */
export const nextGardenRunIn = t => SIM.GARDEN_SCHEDULE_S - (t % SIM.GARDEN_SCHEDULE_S);
