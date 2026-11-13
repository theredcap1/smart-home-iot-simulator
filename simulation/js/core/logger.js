// ============================================================================
// Namespaced console logger.
//
// Enable namespaces with the URL (?debug=mqtt,lambda) or from the console:
//   app.setDebug('*')            everything
//   app.setDebug('mqtt,device')  MQTT traffic + all device:* loggers
//   app.setDebug('')             off
// The choice is remembered in localStorage.
// ============================================================================

function readStored() {
  try { return localStorage.getItem('debug'); } catch { return null; }
}

let enabled = parse(new URLSearchParams(location.search).get('debug') ?? readStored() ?? '');

function parse(list) { return String(list).split(',').map(s => s.trim()).filter(Boolean); }

export function setDebug(list) {
  enabled = parse(list);
  try { localStorage.setItem('debug', enabled.join(',')); } catch { /* storage blocked */ }
  return enabled;
}
export const getDebug = () => enabled.join(',');

function isOn(ns) {
  return enabled.some(p => p === '*' || ns === p || ns.startsWith(p + ':'));
}

function colorFor(ns) {
  let h = 0;
  for (const c of ns) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h},70%,60%)`;
}

export function createLogger(ns) {
  const style = `color:${colorFor(ns)};font-weight:bold`;
  const log = (...args) => { if (isOn(ns)) console.log(`%c[${ns}]`, style, ...args); };
  log.warn = (...args) => console.warn(`[${ns}]`, ...args);
  log.error = (...args) => console.error(`[${ns}]`, ...args);
  return log;
}
