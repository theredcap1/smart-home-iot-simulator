// ============================================================================
// Intervals that keep running when the simulator tab is in the background.
// Browsers throttle setInterval in hidden tabs (down to once a minute after a
// few minutes), which would freeze the house while you look at the dashboard
// in another tab. Timers inside a Web Worker are not throttled that way, so
// the worker only beats and the callbacks run here on the page.
// Falls back to plain setInterval if workers are unavailable.
// ============================================================================
const WORKER_SRC = `
  const timers = {};
  onmessage = e => {
    const { id, ms } = e.data;
    clearInterval(timers[id]);
    delete timers[id];
    if (ms > 0) timers[id] = setInterval(() => postMessage(id), ms);
  };
`;

let worker = null;
try {
  worker = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' })));
} catch (err) {
  console.warn('[timers] Web Worker unavailable, background tabs will run slower', err);
}

const callbacks = new Map();
let nextId = 1;
if (worker) worker.onmessage = e => callbacks.get(e.data)?.();

/** Like setInterval, background-safe. Returns an id for clearEvery(). */
export function every(ms, fn) {
  const id = nextId++;
  if (worker) {
    callbacks.set(id, fn);
    worker.postMessage({ id, ms });
  } else {
    callbacks.set(id, setInterval(fn, ms));
  }
  return id;
}

export function clearEvery(id) {
  if (!callbacks.has(id)) return;
  if (worker) worker.postMessage({ id, ms: 0 });
  else clearInterval(callbacks.get(id));
  callbacks.delete(id);
}
