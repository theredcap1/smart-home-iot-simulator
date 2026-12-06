// Group 1 — triggered by the IoT rule on {"intrusion": true}:
// sends an SNS notification and logs the event in DynamoDB.
import { defineLambda } from './runtime.js';
import { sns, dynamodb } from '../storage.js';

export const securityLambda = defineLambda('IntrusionHandler', {
  handle(event, ctx) {
    sns.notify('Intrusion detected', `Source: ${event.source}`, 'siren');
    dynamodb.putItem('SecurityEvents', { type: 'INTRUSION', detail: event.source });
    ctx.log(`SNS sent, event stored (${event.source})`);
  },
});
