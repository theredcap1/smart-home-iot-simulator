// ============================================================================
// Minimal AWS Lambda runtime.
// defineLambda(name, handlers) returns an object whose methods are the
// handlers. Each call gets a `ctx` with:
//   ctx.mem      memory kept between calls (like a warm container) - visible
//                in the 🐞 Debug panel and via app.lambdas
//   ctx.log()    writes a line to the "CloudWatch" tab
//   ctx.command() publishes a downlink MQTT command to a device
//
// Call options: { quiet: true } = do not light up the Lambda node / log START
// (used for very frequent invocations such as telemetry or 1 s schedules).
// ============================================================================
import { bus } from '../../core/bus.js';
import { state } from '../../core/state.js';
import { createLogger } from '../../core/logger.js';
import { publish } from '../iotCore.js';

export const registry = [];

export function defineLambda(name, handlers) {
  const log = createLogger(`lambda:${name}`);
  const fn = { name, memory: {} };

  for (const [handlerName, impl] of Object.entries(handlers)) {
    const fullName = `${name}.${handlerName}`;
    fn[handlerName] = (event = {}, { quiet = false } = {}) => {
      const ctx = {
        mem: fn.memory,
        log: msg => { log(msg); bus.emit('cloudwatch', { t: state.t, fn: fullName, msg }); },
        command: (topic, payload) => publish(topic, payload, { from: 'cloud' }),
      };
      if (!quiet) {
        bus.emit('flow', { nodes: ['lambda'], delay: 650 });
        ctx.log(`START ${JSON.stringify(event)}`);
      }
      try {
        return impl(event, ctx);
      } catch (err) {
        ctx.log(`ERROR ${err.message}`);
        console.error(`[lambda] ${fullName} failed`, err);
      }
    };
  }

  registry.push(fn);
  return fn;
}
