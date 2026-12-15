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

// Three pools: shop has a data store, a data object and a task in a gateway branch that reads and writes them.
function modelWithData() {
  return { process: [
    { type: 'pool', id: 'customer', process_id: 'customer_process', label: 'Customer',
      process: [{ type: 'task', id: 'customer_task', label: 'Wait' }],
      message_flows: [
        { id: 'request_msg', source_ref: 'customer', target_ref: 'start', label: 'Request' },
        { id: 'chat_msg', source_ref: 'customer_task', target_ref: 'warehouse', label: 'Chat' },
      ] },
    { type: 'pool', id: 'shop', process_id: 'shop_process', label: 'Shop', process: [
      { type: 'dataStore', id: 'crm', label: 'CRM' },
      { type: 'startEvent', id: 'start', label: 'Order received' },
      { type: 'exclusiveGateway', id: 'gw', label: 'In stock?', branches: [
        { condition: 'Yes', path: [
          { type: 'dataObject', id: 'order_form', label: 'Order form' },
          { type: 'userTask', id: 'check', label: 'Check order', data_inputs: ['order_form', 'crm'], data_outputs: ['crm'] },
        ] },
        { condition: 'No', path: [{ type: 'endEvent', id: 'no_stock' }] },
      ] },
      { type: 'endEvent', id: 'done' },
    ] },
    { type: 'pool', id: 'warehouse', process_id: 'warehouse_process', label: 'Warehouse', process: [],
      message_flows: [{ target_ref: 'warehouse', label: 'Pick list', source_ref: 'check', id: 'pick_msg' }] },
  ] };
}

test('snapshot: data objects and data stores are elements with common fields only, outside sequences', () => {
  const { elements } = buildSnapshot(modelWithData(), 'shop_process');
  const byId = Object.fromEntries(elements.map((element) => [element.id, element]));
  assert.deepEqual(elements.map((element) => element.id), ['crm', 'start', 'gw', 'order_form', 'check', 'no_stock', 'done']);
  assert.equal(JSON.stringify(byId.crm), '{"id":"crm","type":"dataStore","label":"CRM","container":"shop"}');
  assert.equal(JSON.stringify(byId.order_form),
    '{"id":"order_form","type":"dataObject","label":"Order form","container":"gw"}');
  assert.equal(byId.start.previous, null);
  assert.equal(byId.check.previous, null);
  assert.equal(JSON.stringify(byId.gw.branches),
    '[{"condition":"Yes","first":"check"},{"condition":"No","first":"no_stock"}]');
});

test('snapshot: a task keeps its data_inputs and data_outputs as copies', () => {
  const model = modelWithData();
  const { elements } = buildSnapshot(model, 'shop_process');
  const check = elements.find((element) => element.id === 'check');
  assert.equal(JSON.stringify(check), JSON.stringify({
    id: 'check', type: 'userTask', label: 'Check order', container: 'gw', previous: null,
    data_inputs: ['order_form', 'crm'], data_outputs: ['crm'],
  }));
  check.data_inputs.push('changed');
  assert.deepEqual(model.process[1].process[2].branches[0].path[1].data_inputs, ['order_form', 'crm']);
});

test('snapshot: other pools are participants only; message flows are the ones touching the pool', () => {
  const snapshot = buildSnapshot(modelWithData(), 'shop_process');
  assert.ok(!snapshot.elements.some((element) => element.id === 'customer_task'));
  assert.equal(JSON.stringify(snapshot.participants),
    '[{"id":"customer","label":"Customer"},{"id":"warehouse","label":"Warehouse"}]');
  assert.equal(JSON.stringify(snapshot.message_flows), JSON.stringify([
    { id: 'request_msg', source_ref: 'customer', target_ref: 'start', label: 'Request' },
    { id: 'pick_msg', source_ref: 'check', target_ref: 'warehouse', label: 'Pick list' },
  ]));
});

test('snapshot of the example keeps message flows of all pools that touch shop or its elements', () => {
  const { message_flows } = buildSnapshot(JSON.parse(exampleModel), 'refund_process');
  assert.deepEqual(message_flows.map((flow) => flow.id), ['request_msg', 'refund_msg', 'reject_msg']);
});
