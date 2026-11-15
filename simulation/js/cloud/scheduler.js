// ============================================================================
// Amazon EventBridge schedules (simulated): Lambdas that run on a timer
// instead of on a message.
// ============================================================================
import { SIM } from '../config.js';
import { gardenLambda } from './lambdas/gardenLambda.js';
import { garageLambda } from './lambdas/garageLambda.js';
import { thermostatLambda } from './lambdas/thermostatLambda.js';
import { accessLambda } from './lambdas/accessLambda.js';

export const SCHEDULES = [
  { name: 'garden-irrigation (rate 1 hour)', everyS: SIM.GARDEN_SCHEDULE_S, run: () => gardenLambda.scheduled() },
  { name: 'thermostat-request-expiry (rate 1 s)', everyS: 1, run: () => thermostatLambda.tick({}, { quiet: true }) },
  { name: 'face-access-close (rate 1 s)', everyS: 1, run: () => accessLambda.checkClose({}, { quiet: true }) },
  { name: 'garage-autoclose (rate 1 s)', everyS: 1, run: () => garageLambda.checkAutoClose({}, { quiet: true }) },
];

export function runSchedules(t) {
  for (const s of SCHEDULES) if (t % s.everyS === 0) s.run();
}

/** Seconds until the next garden run (shown in the Garden panel). */
export const nextGardenRunIn = t => SIM.GARDEN_SCHEDULE_S - (t % SIM.GARDEN_SCHEDULE_S);
