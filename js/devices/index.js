// Device layer entry point: one object per simulated ESP32 node (Wokwi).
import { securityNode } from './securityNode.js';
import { energyNode } from './energyNode.js';
import { environmentNode } from './environmentNode.js';
import { gardenNode } from './gardenNode.js';
import { garageNode } from './garageNode.js';

export const devices = { securityNode, energyNode, environmentNode, gardenNode, garageNode };

/** Subscribe the actuators to their command topics. */
export function initDevices() {
  energyNode.init();
  gardenNode.init();
  garageNode.init();
}

/** Once per simulated second: read sensors, run physics, publish telemetry. */
export function tickDevices(t) {
  securityNode.tick(t);
  environmentNode.tick(t);
  gardenNode.tick(t);
  energyNode.tick(t);
}

/** Every physics step: move actuators. */
export function updateActuators(dt) {
  garageNode.update(dt);
}
