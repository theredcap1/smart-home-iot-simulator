// ============================================================================
// AWS IoT Rules (simulated). Each rule = an SQL-like selection on a topic and
// an action (store in Timestream/S3, write DynamoDB, invoke a Lambda).
// This file is THE place to look when a message "does nothing".
// ============================================================================
import { subscribe } from './iotCore.js';
import { timestream, s3, dynamodb } from './storage.js';
import { bus } from '../core/bus.js';
import { state } from '../core/state.js';
import { createLogger } from '../core/logger.js';
import { TOPICS as T } from '../config.js';
import { securityLambda } from './lambdas/securityLambda.js';
import { energyLambda } from './lambdas/energyLambda.js';
import { environmentLambda } from './lambdas/environmentLambda.js';
import { gardenLambda } from './lambdas/gardenLambda.js';
import { garageLambda } from './lambdas/garageLambda.js';

const log = createLogger('rule');

/** Action: write fields of the payload as Timestream measures + archive the raw message in S3. */
const storeTelemetry = fields => (payload, topic) => {
  for (const [measure, field] of fields) {
    timestream.write(measure, typeof field === 'function' ? field(payload) : payload[field]);
  }
  s3.putObject(`raw/${topic}/${state.t}.json`, payload);
  bus.emit('flow', { nodes: ['ts', 's3', 'graf'], delay: 600 });
};

export const RULES = [
  // ---- storage (Timestream + S3) ----
  { name: 'StoreEnergy', topic: T.POWER, sql: `SELECT * FROM '${T.POWER}'`,
    action: storeTelemetry([['power_total', 'total_w'], ['power_light', 'light_w'], ['power_ac', 'ac_w']]) },
  { name: 'StoreEnvironment', topic: T.ENV, sql: `SELECT * FROM '${T.ENV}'`,
    action: storeTelemetry([['temperature', 'temperature'], ['humidity', 'humidity'], ['smoke', 'smoke_ppm']]) },
  { name: 'StoreSoil', topic: T.SOIL, sql: `SELECT * FROM '${T.SOIL}'`,
    action: storeTelemetry([['moisture', 'moisture'], ['valve', p => (p.valve === 'open' ? 1 : 0)]]) },

  // ---- Group 1: security ----
  { name: 'IntrusionAlert', topic: T.INTRUSION, sql: `SELECT * FROM '${T.INTRUSION}' WHERE intrusion = true`,
    where: p => p.intrusion === true,
    action: p => securityLambda.handle(p) },
  { name: 'SecurityAudit', topic: 'home/security/+', sql: `SELECT * FROM 'home/security/+' WHERE topic(3) <> 'intrusion'`,
    where: (p, topic) => topic !== T.INTRUSION,
    action: (p, topic) => dynamodb.putItem('SecurityEvents', { type: topic.split('/').pop().toUpperCase(), detail: JSON.stringify(p) }) },

  // ---- Group 2: energy ----
  { name: 'RoomMotion', topic: T.ROOM_MOTION, sql: `SELECT * FROM '${T.ROOM_MOTION}'`,
    action: p => energyLambda.onMotion(p) },
  { name: 'LightState', topic: T.LIGHT_STATE, sql: `SELECT * FROM '${T.LIGHT_STATE}'`,
    action: p => energyLambda.onLightState(p, { quiet: true }) },

  // ---- Group 3: environment ----
  { name: 'EnvironmentAlerts', topic: T.ENV, sql: `SELECT * FROM '${T.ENV}'`,
    action: p => environmentLambda.onTelemetry(p, { quiet: true }) },

  // ---- Group 4: garden ----
  { name: 'SoilTrigger', topic: T.SOIL, sql: `SELECT * FROM '${T.SOIL}'`,
    action: p => gardenLambda.onSoil(p, { quiet: true }) },

  // ---- Garage ----
  { name: 'GarageMotion', topic: T.GARAGE_MOTION, sql: `SELECT * FROM '${T.GARAGE_MOTION}'`,
    action: p => garageLambda.onMotion(p) },
  { name: 'ShutterState', topic: T.SHUTTER_STATE, sql: `SELECT * FROM '${T.SHUTTER_STATE}'`,
    action: p => garageLambda.onShutterState(p, { quiet: true }) },
];

export function installRules() {
  for (const rule of RULES) {
    subscribe(rule.topic, (payload, topic) => {
      if (rule.where && !rule.where(payload, topic)) return;
      log(`${rule.name} ← ${topic}`, payload);
      bus.emit('flow', { nodes: ['rule'], delay: 450 });
      rule.action(payload, topic);
    }, `rule:${rule.name}`);
  }
}
