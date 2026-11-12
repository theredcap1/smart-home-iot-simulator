// Device layer entry point: one object per simulated ESP32 node (Wokwi).
// The climate sensors (DHT11, soil probe) are NOT simulated here: their
// telemetry arrives over MQTT from the real devices (or the 🐞 debug console).
import { securityNode } from './securityNode.js';
import { lightNode } from './lightNode.js';
import { ldrNode } from './ldrNode.js';
import { gardenNode } from './gardenNode.js';
import { garageNode } from './garageNode.js';
import { hvacNode } from './hvacNode.js';

export const devices = { securityNode, lightNode, ldrNode, gardenNode, garageNode, hvacNode };

/** Subscribe the actuators to their command topics. */
export function initDevices() {
  gardenNode.init();
  garageNode.init();
  hvacNode.init();
}

/** Once per simulated second: sample the sensors that watch the 3D world. */
export function tickDevices(t) {
  securityNode.tick(t);
  ldrNode.tick(t);
}

/** Every physics step: move actuators. */
export function updateActuators(dt) {
  garageNode.update(dt);
}
