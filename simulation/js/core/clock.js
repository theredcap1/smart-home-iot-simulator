// ============================================================================
// Simulation clock.
//   - "tick" every simulated second (real interval = 1000 / speed ms)
//   - "physics" every ~30 ms with dt in simulated seconds (movement)
// Both use background-safe timers (core/timers.js) so the house keeps living
// while the dashboard tab is in front.
// When paused, use step() (🐞 Debug panel → "Step 1 s") to advance manually.
// ============================================================================
import { state } from './state.js';
import { bus } from './bus.js';
import { every, clearEvery } from './timers.js';

let tickTimer = null;
let lastPhysics = performance.now();

export function startClock() {
  restartTick();
  every(30, () => {
    const now = performance.now();
    const real = Math.min(0.25, (now - lastPhysics) / 1000);
    lastPhysics = now;
    bus.emit('physics', state.paused ? 0 : real * state.speed);
  });
}

function restartTick() {
  if (tickTimer !== null) clearEvery(tickTimer);
  tickTimer = every(1000 / state.speed, () => { if (!state.paused) step(); });
}

/** Advance the simulation by exactly one second. */
export function step() {
  state.t++;
  bus.emit('tick', state.t);
}

export function setSpeed(speed) {
  state.speed = speed;
  restartTick();
  bus.emit('state:changed');
}

export function setPaused(paused) {
  state.paused = paused;
  bus.emit('state:changed');
}
