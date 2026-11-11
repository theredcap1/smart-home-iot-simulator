// ============================================================================
// ESP32 node — living-room light switch (relay). Manual only: it reports its
// state over MQTT, there is no automation or power metering.
// ============================================================================
import { state, changed } from '../core/state.js';
import { publish } from '../cloud/iotCore.js';
import { TOPICS } from '../config.js';

export const lightNode = {
  setLight(on) {
    if (state.room.light === on) return;
    state.room.light = on;
    publish(TOPICS.LIGHT_STATE, { light: on ? 'on' : 'off' });
    changed();
  },
};
