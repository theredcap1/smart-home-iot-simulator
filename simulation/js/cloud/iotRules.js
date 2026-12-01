// ============================================================================
// AWS IoT Rules (simulated). Each rule = an SQL-like selection on a topic and
// an action (update the device shadow, store in Timestream/S3, write DynamoDB,
// invoke a Lambda). This file is THE place to look when a message "does nothing".
//
//   where     SQL WHERE clause: silently skips messages that do not match
//   validate  telemetry check: a message without any valid numeric field is
//             ignored with a console warning, so a malformed message can never
//             corrupt the shadow, the charts or the alerts
// ============================================================================
import { subscribe } from './iotCore.js';
import { timestream, s3, dynamodb } from './storage.js';
import { bus } from '../core/bus.js';
import { state, changed, hasValue } from '../core/state.js';
import { createLogger } from '../core/logger.js';
import { TOPICS as T } from '../config.js';
import { securityLambda } from './lambdas/securityLambda.js';
import { environmentLambda } from './lambdas/environmentLambda.js';
import { gardenLambda } from './lambdas/gardenLambda.js';
import { garageLambda } from './lambdas/garageLambda.js';
import { thermostatLambda } from './lambdas/thermostatLambda.js';
import { accessLambda } from './lambdas/accessLambda.js';

const log = createLogger('rule');

/** Keep only the listed fields that hold finite numbers. */
function numericFields(payload, fields) {
  const out = {};
  for (const f of fields) if (hasValue(payload?.[f])) out[f] = payload[f];
  return out;
}
const hasAny = fields => p => Object.keys(numericFields(p, fields)).length > 0;

/** Action: write numeric fields as Timestream measures + archive the raw message in S3. */
const storeTelemetry = fields => (payload, topic) => {
  for (const [measure, field] of fields) {
    const value = typeof field === 'function' ? field(payload) : payload[field];
    if (hasValue(value)) timestream.write(measure, value);
  }
  s3.putObject(`raw/${topic}/${state.t}.json`, payload);
  bus.emit('flow', { nodes: ['ts', 's3', 'graf'], delay: 600 });
};

export const RULES = [
  // ---- device shadow: the latest sensor values shown by the UI and the 3D labels ----
  { name: 'ShadowEnvironment', topic: T.ENV, sql: `SELECT temperature, humidity FROM '${T.ENV}'`,
    validate: hasAny(['temperature', 'humidity']),
    action: p => {
      const v = numericFields(p, ['temperature', 'humidity']);
      if ('temperature' in v) state.env.temp = v.temperature;
      if ('humidity' in v) state.env.hum = v.humidity;
      state.env.updatedAt = state.t;
      changed();
    } },
  { name: 'ShadowSoil', topic: T.SOIL, sql: `SELECT moisture FROM '${T.SOIL}'`,
    validate: hasAny(['moisture']),
    action: p => {
      state.garden.moisture = Math.max(0, Math.min(100, p.moisture));
      state.garden.updatedAt = state.t;
      changed();
    } },

  { name: 'ShadowLight', topic: T.LUX, sql: `SELECT lux FROM '${T.LUX}'`,
    validate: hasAny(['lux']),
    action: p => {
      state.room.lux = Math.max(0, p.lux);
      state.room.luxUpdatedAt = state.t;
      changed();
    } },

  { name: 'ShadowMotion', topic: 'home/+/motion', sql: `SELECT motion FROM 'home/+/motion' WHERE motion = true`,
    where: p => p?.motion === true,
    action: (p, topic) => {
      if (topic === T.ROOM_MOTION) state.security.lastRoomMotion = state.t;
      if (topic === T.GARAGE_MOTION) state.security.lastGarageMotion = state.t;
      changed();
    } },

  // ---- storage (Timestream + S3) ----
  { name: 'StoreLight', topic: T.LUX, sql: `SELECT lux FROM '${T.LUX}'`,
    validate: hasAny(['lux']),
    action: storeTelemetry([['lux', 'lux']]) },
  { name: 'StoreLightOn', topic: T.LIGHT_STATE, sql: `SELECT light FROM '${T.LIGHT_STATE}'`,
    action: storeTelemetry([['light_on', p => (p?.light === 'on' ? 1 : 0)]]) },
  { name: 'StoreEnvironment', topic: T.ENV, sql: `SELECT * FROM '${T.ENV}'`,
    validate: hasAny(['temperature', 'humidity']),
    action: storeTelemetry([['temperature', 'temperature'], ['humidity', 'humidity']]) },
  { name: 'StoreSoil', topic: T.SOIL, sql: `SELECT * FROM '${T.SOIL}'`,
    validate: hasAny(['moisture']),
    action: storeTelemetry([['moisture', 'moisture']]) },
  { name: 'StoreHvac', topic: T.HVAC_STATE, sql: `SELECT heating, cooling FROM '${T.HVAC_STATE}'`,
    action: storeTelemetry([['heating', p => (p.heating ? 1 : 0)], ['cooling', p => (p.cooling ? 1 : 0)]]) },
  { name: 'StoreMotion', topic: 'home/+/motion', sql: `SELECT motion FROM 'home/+/motion' WHERE motion = true`,
    where: p => p?.motion === true,
    action: (p, topic) => timestream.write(`${topic.split('/')[1]}Motion`, 1) },   // roomMotion / garageMotion
  { name: 'StoreValve', topic: T.VALVE_STATE, sql: `SELECT valve FROM '${T.VALVE_STATE}'`,
    action: storeTelemetry([['valve', p => (p.valve === 'open' ? 1 : 0)]]) },

  // ---- Group 1: security ----
  { name: 'IntrusionAlert', topic: T.INTRUSION, sql: `SELECT * FROM '${T.INTRUSION}' WHERE intrusion = true`,
    where: p => p.intrusion === true,
    action: p => securityLambda.handle(p) },
  { name: 'SecurityAudit', topic: 'home/security/+', sql: `SELECT * FROM 'home/security/+' WHERE topic(3) <> 'intrusion'`,
    where: (p, topic) => topic !== T.INTRUSION,
    action: (p, topic) => dynamodb.putItem('SecurityEvents', { type: topic.split('/').pop().toUpperCase(), detail: JSON.stringify(p) }) },

  // ---- Group 3: environment ----
  { name: 'EnvironmentAlerts', topic: T.ENV, sql: `SELECT * FROM '${T.ENV}'`,
    validate: hasAny(['temperature', 'humidity']),
    action: p => environmentLambda.onTelemetry(numericFields(p, ['temperature', 'humidity']), { quiet: true }) },

  // ---- climate control (radiators + AC) ----
  { name: 'Thermostat', topic: T.ENV, sql: `SELECT temperature FROM '${T.ENV}' WHERE isNumber(temperature)`,
    where: p => hasValue(p?.temperature),
    action: p => thermostatLambda.onTelemetry(p, { quiet: true }) },
  { name: 'ComfortRequest', topic: T.COMFORT, sql: `SELECT * FROM '${T.COMFORT}'`,
    where: p => typeof p?.request === 'string',
    action: p => thermostatLambda.onComfort(p) },

  // ---- Group 4: garden ----
  { name: 'SoilTrigger', topic: T.SOIL, sql: `SELECT * FROM '${T.SOIL}'`,
    validate: hasAny(['moisture']),
    action: p => gardenLambda.onSoil(p, { quiet: true }) },

  // ---- Garage ----
  { name: 'GarageMotion', topic: T.GARAGE_MOTION, sql: `SELECT * FROM '${T.GARAGE_MOTION}'`,
    action: p => garageLambda.onMotion(p) },
  { name: 'FaceAccess', topic: T.FACE, sql: `SELECT name, known, allowed, similarity FROM '${T.FACE}'`,
    where: p => typeof p?.name === 'string',
    action: p => accessLambda.onFace(p, { quiet: true }) },
  { name: 'BlindsState', topic: T.BLINDS_STATE, sql: `SELECT * FROM '${T.BLINDS_STATE}'`,
    action: p => garageLambda.onBlindsState(p, { quiet: true }) },
  { name: 'StoreBlinds', topic: T.BLINDS_STATE, sql: `SELECT position FROM '${T.BLINDS_STATE}' WHERE blinds IN ('open','closed','partial')`,
    where: p => ['open', 'closed', 'partial'].includes(p?.blinds) && hasValue(p.position),
    action: storeTelemetry([['blinds', 'position']]) },
];

export function installRules() {
  for (const rule of RULES) {
    subscribe(rule.topic, (payload, topic) => {
      if (rule.where && !rule.where(payload, topic)) return;
      if (rule.validate && !rule.validate(payload)) {
        log.warn(`${rule.name}: message on ${topic} ignored (no valid numeric fields)`, payload);
        return;
      }
      log(`${rule.name} ← ${topic}`, payload);
      bus.emit('flow', { nodes: ['rule'], delay: 450 });
      rule.action(payload, topic);
    }, `rule:${rule.name}`);
  }
}
