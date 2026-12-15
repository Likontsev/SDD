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

test('snapshot of the example lists every element of the shop pool in document order', () => {
  const { elements } = buildSnapshot(JSON.parse(exampleModel), 'refund_process');
  assert.deepEqual(elements.map((element) => element.id), [
    'refund_requested', 'review_request', 'review_sla', 'escalate', 'escalated', 'approved_gw',
    'issue_refund', 'refund_failed', 'refund_manually', 'notify_refunded', 'refunded', 'notify_rejected', 'rejected',
  ]);
});

test('snapshot: gateway branches name their condition and first element; branch elements sit in the gateway', () => {
  const { elements } = buildSnapshot(JSON.parse(exampleModel), 'refund_process');
  const byId = Object.fromEntries(elements.map((element) => [element.id, element]));
  assert.equal(JSON.stringify(byId.approved_gw), JSON.stringify({
    id: 'approved_gw', type: 'exclusiveGateway', label: 'Approved?', lane: 'support', container: 'shop',
    previous: 'review_request',
    branches: [{ condition: 'Yes', first: 'issue_refund' }, { condition: 'No', first: 'notify_rejected' }],
  }));
  assert.deepEqual([byId.issue_refund.container, byId.issue_refund.previous], ['approved_gw', null]);
  assert.deepEqual([byId.notify_refunded.container, byId.notify_refunded.previous], ['approved_gw', 'issue_refund']);
  assert.deepEqual([byId.notify_rejected.container, byId.notify_rejected.previous], ['approved_gw', null]);
});

test('snapshot: boundary events keep attached_to, event, cancel_activity, timer and next; their path is a sequence', () => {
  const { elements } = buildSnapshot(JSON.parse(exampleModel), 'refund_process');
  const byId = Object.fromEntries(elements.map((element) => [element.id, element]));
  assert.equal(JSON.stringify(byId.review_sla), JSON.stringify({
    id: 'review_sla', type: 'boundaryEvent', label: '24 h', event: 'timerEventDefinition',
    attached_to: 'review_request', cancel_activity: false, timer: { type: 'duration', value: 'PT24H' },
  }));
  assert.equal(JSON.stringify(byId.refund_failed), JSON.stringify({
    id: 'refund_failed', type: 'boundaryEvent', label: 'Payment API error', event: 'errorEventDefinition',
    attached_to: 'issue_refund', cancel_activity: true, next: 'notify_refunded',
  }));
  assert.deepEqual([byId.escalate.container, byId.escalate.previous], ['review_sla', null]);
  assert.deepEqual([byId.escalated.container, byId.escalated.previous], ['review_sla', 'escalate']);
  assert.deepEqual([byId.refund_manually.container, byId.refund_manually.previous], ['refund_failed', null]);
  // The boundary event is not part of the host's sequence: the next node still follows the host.
  assert.equal(byId.approved_gw.previous, 'review_request');
});

test('snapshot: parallel and empty branches, subprocesses, annotations and unknown types', () => {
  const model = { process: [{ type: 'pool', id: 'p', process_id: 'proc', process: [
    { type: 'startEvent', id: 'start' },
    { type: 'subProcess', id: 'inner', label: 'Inner', process: [
      { type: 'task', id: 'inner_a', label: 'A' },
      { type: 'task', id: 'inner_b', label: 'B' },
    ] },
    { type: 'subProcess', id: 'folded', label: 'Folded', expanded: false, process: [{ type: 'task', id: 'hidden' }] },
    { type: 'parallelGateway', id: 'fork', branches: [
      [{ type: 'manualTask', id: 'pack', label: 'Pack' }],
      [{ type: 'task', id: 'label_box', label: 'Label' }],
    ] },
    { type: 'textAnnotation', id: 'note', text: 'Note' },
    { type: 'association', id: 'note_link', source_ref: 'note', target_ref: 'fork' },
    { type: 'inclusiveGateway', id: 'notify_gw', label: 'Notify?', branches: [
      { condition: 'Email', path: [{ type: 'sendTask', id: 'send_mail', label: 'Mail' }] },
      { is_default: true, path: [] },
    ] },
    { type: 'callActivity', id: 'mystery', label: 'Mystery' },
    { type: 'endEvent', id: 'done' },
  ] }] };
  const { elements } = buildSnapshot(model, 'proc');
  assert.deepEqual(elements.map((element) => element.id), [
    'start', 'inner', 'inner_a', 'inner_b', 'folded', 'fork', 'pack', 'label_box', 'notify_gw', 'send_mail',
    'mystery', 'done',
  ]);
  const byId = Object.fromEntries(elements.map((element) => [element.id, element]));
  assert.deepEqual([byId.inner_a.container, byId.inner_a.previous], ['inner', null]);
  assert.deepEqual([byId.inner_b.container, byId.inner_b.previous], ['inner', 'inner_a']);
  assert.equal(byId.folded.previous, 'inner');
  assert.equal(JSON.stringify(byId.fork.branches), '[{"first":"pack"},{"first":"label_box"}]');
  assert.equal(byId.notify_gw.previous, 'fork');
  assert.equal(JSON.stringify(byId.notify_gw.branches), '[{"condition":"Email","first":"send_mail"},{}]');
  assert.equal(byId.mystery.previous, 'notify_gw');
  assert.equal(byId.done.previous, 'mystery');
});
