import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSnapshot } from './sop-check.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const exampleModel = readFileSync(join(here, '..', 'references', 'example', 'refund_process.json'), 'utf8');

test('snapshot: pool, lanes and other pools as participants', () => {
  const snapshot = buildSnapshot(JSON.parse(exampleModel), 'refund_process');
  assert.equal(JSON.stringify(snapshot.pool), '{"id":"shop","label":"Shop","process_id":"refund_process"}');
  assert.equal(JSON.stringify(snapshot.lanes),
    '[{"id":"support","label":"Support"},{"id":"billing","label":"billing-service"}]');
  assert.equal(JSON.stringify(snapshot.participants), '[{"id":"customer","label":"Customer"}]');
});

test('snapshot: top-level keys come in a fixed order and are always present', () => {
  const model = { process: [{ type: 'pool', id: 'p', process_id: 'proc', process: [] }] };
  const snapshot = buildSnapshot(model, 'proc');
  assert.deepEqual(Object.keys(snapshot), ['pool', 'lanes', 'participants', 'elements', 'message_flows']);
  assert.equal(JSON.stringify(snapshot),
    '{"pool":{"id":"p","process_id":"proc"},"lanes":[],"participants":[],"elements":[],"message_flows":[]}');
});

test('snapshot: no pool with the process_id gives null', () => {
  assert.equal(buildSnapshot(JSON.parse(exampleModel), 'other_process'), null);
  assert.equal(buildSnapshot({ process: [{ type: 'task', id: 't' }] }, 'refund_process'), null);
});

test('snapshot: a flat sequence gets common fields, container, previous and event', () => {
  const model = { process: [{ type: 'pool', id: 'p', process_id: 'proc', label: 'P', process: [
    { label: 'Start', id: 'start', type: 'startEvent', lane_id: 'a', eventDefinition: 'messageEventDefinition' },
    { type: 'userTask', id: 'work', label: 'Work', lane_id: 'a' },
    { type: 'endEvent', id: 'done', label: '' },
  ] }] };
  const { elements } = buildSnapshot(model, 'proc');
  assert.equal(JSON.stringify(elements), JSON.stringify([
    { id: 'start', type: 'startEvent', label: 'Start', lane: 'a', container: 'p', previous: null,
      event: 'messageEventDefinition' },
    { id: 'work', type: 'userTask', label: 'Work', lane: 'a', container: 'p', previous: 'start' },
    { id: 'done', type: 'endEvent', container: 'p', previous: 'work' },
  ]));
});
