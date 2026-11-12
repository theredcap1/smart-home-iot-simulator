// ============================================================================
// Application event bus (in-browser pub/sub). Modules never call the UI or the
// 3D scene directly: they emit events and whoever cares listens.
//
// Main events
//   tick            (t)        one simulated second elapsed
//   physics         (dt)       ~30 ms movement step (people, blinds motor)
//   state:changed   ()         something in `state` changed, UI should refresh
//   mqtt:message    ({t, dir, topic, payload})
//   flow            ({nodes, alert, delay})    light up nodes of the data-path diagram
//   cloudwatch      ({t, fn, msg})             Lambda log line
//   sns             ({subject, message})       notification
//   dynamodb:put    ({table, item})
//   timestream:write ({measure, t, v})
//   toast           ({title, sub, kind})
//
// A failing handler is logged and does not stop the other handlers.
// ============================================================================
import { createLogger } from './logger.js';

const log = createLogger('bus');
const handlers = new Map();

export const bus = {
  on(event, fn) {
    if (!handlers.has(event)) handlers.set(event, new Set());
    handlers.get(event).add(fn);
    return () => handlers.get(event).delete(fn);
  },
  emit(event, data) {
    if (event !== 'physics') log(event, data ?? '');
    const hs = handlers.get(event);
    if (!hs) return;
    for (const fn of hs) {
      try { fn(data); } catch (err) { console.error(`[bus] handler for "${event}" failed`, err); }
    }
  },
  listenerCounts() {
    return Object.fromEntries([...handlers].map(([k, v]) => [k, v.size]));
  },
};
