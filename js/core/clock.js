// ============================================================================
// Simulation clock.
//   - "tick" every simulated second (real interval = 1000 / speed ms)
//   - "physics" every ~30 ms with dt in simulated seconds (movement)
// When paused, use step() (🐞 Debug panel → "Step 1 s") to advance manually.
// ============================================================================
import { state } from './state.js';
import { bus } from './bus.js';

let tickTimer = null;
let physicsTimer = null;
let lastPhysics = performance.now();

export function startClock() {
  restartTick();
  physicsTimer = setInterval(() => {
    const now = performance.now();
    const real = Math.min(0.25, (now - lastPhysics) / 1000);
    lastPhysics = now;
    bus.emit('physics', state.paused ? 0 : real * state.speed);
  }, 30);
}

function restartTick() {
  clearInterval(tickTimer);
  tickTimer = setInterval(() => { if (!state.paused) step(); }, 1000 / state.speed);
}

/** Advance the simulation by exactly one second. */
export function step() {
  state.t++;
  bus.emit('tick', state.t);
}

export function setSpeed(speed) {
  state.speed = speed;
  restartTick();
}

export function setPaused(paused) {
  state.paused = paused;
  bus.emit('state:changed');
}
