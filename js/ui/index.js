// UI entry point: everything outside the 3D canvas.
import { bus } from '../core/bus.js';
import { renderPanels } from './panels.js';
import { drawCharts } from './charts.js';
import { initConsoles, clearConsoles } from './consoles.js';
import { initNotifications, clearSecurityLog } from './notifications.js';
import { initDebugPanel } from './debugPanel.js';
import { initSoilControl } from './soilControl.js';

export { bindControls } from './controls.js';

export function initUI() {
  initConsoles();
  initNotifications();
  initDebugPanel();
  initSoilControl();
  bus.on('tick', () => { renderPanels(); drawCharts(); });
  bus.on('state:changed', renderPanels);
  window.addEventListener('resize', drawCharts);
}

/** Called after the start-up warm-up so the logs start clean. */
export function resetLogs() {
  clearConsoles();
  clearSecurityLog();
  renderPanels();
  drawCharts();
}
