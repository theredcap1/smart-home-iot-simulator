// Device layer entry point: one object per simulated ESP32 node (Wokwi).
// The DHT11 is NOT simulated: its telemetry arrives over MQTT from the real
// device (or the 🐞 debug console). The soil probe reads the simulated soil.
import { securityNode } from './securityNode.js';
import { lightNode } from './lightNode.js';
import { ldrNode } from './ldrNode.js';
import { gardenNode } from './gardenNode.js';
import { garageNode } from './garageNode.js';
import { hvacNode } from './hvacNode.js';
import { soilNode } from './soilNode.js';
import { curtainNode } from './curtainNode.js';
import { awsStatus } from '../net/awsTelemetry.js';

export const devices = { securityNode, lightNode, ldrNode, gardenNode, garageNode, hvacNode, soilNode, curtainNode };

/** Subscribe the actuators to their command topics. */
export function initDevices() {
  lightNode.init();
  gardenNode.init();
  garageNode.init();
  hvacNode.init();
  curtainNode.init();
}

/** Once per simulated second: sample the sensors that watch the 3D world. */
export function tickDevices(t) {
  if (!awsStatus.live) ldrNode.tick(t);
  soilNode.tick(t);
}

/** Every physics step: move actuators. */
export function updateActuators(dt) {
  garageNode.update(dt);
  curtainNode.update(dt);
}
