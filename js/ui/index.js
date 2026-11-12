// UI entry point for the simulator page: everything outside the 3D canvas.
// (Charts, logs and statistics are on the dashboard page: js/dashboard/.)
import { bus } from '../core/bus.js';
import { renderPanels } from './panels.js';
import { initNotifications } from './notifications.js';
import { initDebugPanel } from './debugPanel.js';
import { initSoilControl } from './soilControl.js';

export { bindControls } from './controls.js';

export function initUI() {
  initNotifications();
  initDebugPanel();
  initSoilControl();
  bus.on('tick', renderPanels);
  bus.on('state:changed', renderPanels);
}

/** First render once everything is wired. */
export function resetLogs() {
  renderPanels();
}
