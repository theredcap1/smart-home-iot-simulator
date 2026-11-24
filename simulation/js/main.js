// ============================================================================
// Application bootstrap. Read this file first: it shows how the layers are
// connected and in which order things run every simulated second.
//
//   UI / 3D clicks ──► actions.js ──► devices/* (ESP32 nodes)
//                                         │ publish (MQTT)
//                                         ▼
//                                   cloud/iotCore.js (AWS IoT Core)
//                                         │ topic match
//                                         ▼
//                                   cloud/iotRules.js ──► Timestream / S3 / DynamoDB
//                                         │
//                                         ▼
//                                   cloud/lambdas/* ──► SNS, MQTT commands ──► devices/*
// ============================================================================
import { state } from './core/state.js';
import { bus } from './core/bus.js';
import { startClock, step } from './core/clock.js';
import { setDebug } from './core/logger.js';
import { tickWeather } from './world/weather.js';
import { tickSoil } from './world/soil.js';
import { devices, initDevices, tickDevices, updateActuators } from './devices/index.js';
import * as iot from './cloud/iotCore.js';
import { installRules, RULES } from './cloud/iotRules.js';
import { runSchedules } from './cloud/scheduler.js';
import { registry as lambdaRegistry } from './cloud/lambdas/runtime.js';
import { timestream, s3, dynamodb } from './cloud/storage.js';
import { actions } from './actions.js';
import { initUI, bindControls, resetLogs } from './ui/index.js';
import { $ } from './ui/dom.js';
import { initScene } from './scene/index.js';
import { startHost } from './net/host.js';
import { initAwsBridge } from './net/hivemq.js';
import { initHiveBridge } from './net/hiveBridge.js';
import { startFaceWatch } from './net/faceWatch.js';
import { initAwsTelemetry, awsStatus } from './net/awsTelemetry.js';
import { setCommandTransport } from './net/deviceCommands.js';

// 1. Cloud side: IoT rules subscribe to the broker
installRules();

// 2. Devices: actuators subscribe to their command topics
initDevices();

// 3. What happens every simulated second, in this order
bus.on('tick', t => {
  tickWeather();         // rain countdown
  tickSoil();            // garden soil dries / gets watered
  tickDevices(t);        // world-watching sensors (PIRs…) publish → rules → Lambdas
  runSchedules(t);       // EventBridge-scheduled Lambdas
});
// ...and every ~30 ms
bus.on('physics', dt => {
  updateActuators(dt);
});

// 4. UI (registered after the simulation so it renders the updated state)
initUI();

// 5. 3D scene (optional: if WebGL or the CDN fails, the panels keep working)
let scene = null;
try {
  scene = initScene({ viewEl: $('view'), labelsEl: $('labels'), tipEl: $('tip') });
} catch (err) {
  console.error('[main] 3D scene failed to start', err);
  $('loadErr').style.display = 'flex';
}
bindControls(scene);

// 6. First render, then start the clock. No warm-up: sensor values only appear
//    when telemetry arrives over MQTT (DHT11: 🐞 Debug → "Publish an MQTT message").
resetLogs();
iot.publish('$aws/things/esp32-home/shadow/update', { state: { reported: { online: true } } });
startClock();

// 7. Dashboard link: dashboard.html (same site) connects over a BroadcastChannel
const link = startHost({ actions, scene });
// 8. Two live links to the real house: AWS IoT Core (telemetry) and HiveMQ
//    (Sinric / Google Home states + commands), both running at the same time.
initAwsBridge();
initHiveBridge();
initAwsTelemetry({ writeHistory: false });
// 9. Garage camera: FaceCam's recognition every second → home/garage/face → FaceAccess Lambda (gates opening)
startFaceWatch();

// 10. Debug handle — type `app` in the browser console
window.app = {
  state, bus, actions, devices, scene, setDebug,
  iot: { publish: iot.publish, subscriptions: iot.subscriptions },
  rules: RULES,
  lambdas: Object.fromEntries(lambdaRegistry.map(l => [l.name, l])),
  storage: { timestream, s3, dynamodb },
  link,
  awsStatus,
  setCommandTransport,
  step,
};
console.info('%cSmart Home simulator ready — type `app` to inspect, app.setDebug("*") for verbose logs', 'color:#4fa3ff');
