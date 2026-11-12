// Human-readable status texts shared by the simulator panels and the dashboard.

/** "🔥 HEATING · too cold 95 s" / "❄ COOLING · thermostat" / "OFF · auto". */
export function hvacText(s) {
  const { mode, override, source } = s.hvac;
  const name = mode === 'heat' ? '🔥 HEATING' : mode === 'cool' ? '❄ COOLING' : 'OFF';
  if (override) return `${name} · ${override.reason.replace('_', ' ')} ${Math.max(0, override.until - s.t)} s`;
  return mode === 'off' ? (s.settings.thermostatAuto ? 'OFF · auto' : 'OFF · manual') : `${name} · ${source.replace('_', ' ')}`;
}

/** Header button / dashboard status of the HiveMQ link. */
export function remoteText(r) {
  if (!r.enabled) return '🌐 Real house: off';
  if (r.status === 'connected') return `🌐 Real house: live · ${r.messages} msg`;
  if (r.status === 'error') return '🌐 Real house: error';
  return '🌐 Real house: connecting…';
}

/** "RAISING… 40 %" / "OPEN" / "CLOSED" / "45 % open". */
export function blindsText(g) {
  const p = Math.round(g.blinds * 100);
  if (Math.abs(g.blinds - g.target) > 0.01) return `${g.target > g.blinds ? 'RAISING' : 'LOWERING'}… ${p} %`;
  return p >= 100 ? 'OPEN' : p <= 0 ? 'CLOSED' : `${p} % open`;
}
