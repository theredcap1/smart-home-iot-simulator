// ============================================================================
// Dashboard page bootstrap (dashboard.html).
// The dashboard is a remote client of the simulator, like Grafana + a phone
// app would be: it mirrors the cloud data over the link (link.js), shows
// detailed statistics, and sends every command back as a simulator action.
// ============================================================================
import { bus } from '../core/bus.js';
import { state } from '../core/state.js';
import { $, bindSegment } from '../ui/dom.js';
import { drawCharts } from '../ui/charts.js';
import { initConsoles, clearConsoles } from '../ui/consoles.js';
import { initNotifications, clearSecurityLog } from '../ui/notifications.js';
import { link, connectLink } from './link.js';
import { renderDashboard } from './view.js';
import { bindDashboardControls } from './controls.js';
import { initCctv } from './cctv.js';
import { initPages } from './pages.js';
import { firstTime } from './stats.js';
import { initAwsTelemetry, loadAwsHistory, renderAwsStatus, awsStatus } from '../net/awsTelemetry.js';
import { setCommandTransport } from '../net/deviceCommands.js';

const RANGE_KEY = 'smart-home:dashboard-range';
let windowS = 300;
try { const saved = localStorage.getItem(RANGE_KEY); if (saved) windowS = saved === 'all' ? 'all' : +saved || 300; } catch { /* ignore */ }

const rangeLabel = () => (windowS === 'all' ? 'since start' : windowS >= 120 ? `last ${windowS / 60} min` : `last ${windowS} s`);

function render() {
  const first = firstTime();
  renderDashboard(windowS, first);
  // "All" spans from the first stored reading to now
  drawCharts(windowS === 'all' ? Math.max(60, state.t - first) : windowS);
  $('rangeTag').textContent = rangeLabel();
  renderAwsStatus();
}

function showStatus(online) {
  document.body.classList.toggle('offline', !online);
  $('offline').hidden = online;
  $('linkDot').className = 'dot' + (online ? '' : ' off');
  $('linkText').textContent = online ? 'Simulator connected' : 'Simulator offline';
}

initConsoles();
initNotifications();
bindDashboardControls();
initCctv();
initPages(render);

$('range').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === String(windowS)));
bindSegment('range', v => {
  windowS = v === 'all' ? 'all' : +v;
  try { localStorage.setItem(RANGE_KEY, String(windowS)); } catch { /* ignore */ }
  loadAwsHistory();
  render();
});

bus.on('link:reset', () => { clearConsoles(); clearSecurityLog(); loadAwsHistory({ force: true }); });
bus.on('link:status', showStatus);
bus.on('aws:history', render);
bus.on('aws:status', renderAwsStatus);
$('linkDot').className = 'dot wait';                 // "Connecting…" until the first answer
setTimeout(() => { if (!link.online) showStatus(false); }, 2500);

// redraw at most ~4×/s (snapshots arrive every 500 ms and on every change)
let queued = false;
bus.on('state:changed', () => {
  if (queued) return;
  queued = true;
  setTimeout(() => { queued = false; render(); }, 250);
});
window.addEventListener('resize', render);
// Live points come from the simulator over the dashboard link (including
// HiveMQ/AWS MQTT telemetry); this page only adds the REST history.
initAwsTelemetry({ writeHistory: true, localRecording: false });
connectLink();
render();

window.dashboard = { link, render, awsStatus, setCommandTransport };
console.info('%cSmart Home dashboard — waiting for the simulator tab (index.html)', 'color:#4fa3ff');
