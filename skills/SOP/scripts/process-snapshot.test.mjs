import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync, symlinkSync, lstatSync, chmodSync, readdirSync,
  linkSync, statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { buildSnapshot } from './sop-check.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const exampleDir = join(here, '..', 'references', 'example');
const exampleModel = readFileSync(join(exampleDir, 'refund_process.json'), 'utf8');
const exampleSop = readFileSync(join(exampleDir, 'refund_process.md'), 'utf8');
const script = join(here, 'process-snapshot.mjs');

const tmp = mkdtempSync(join(tmpdir(), 'process-snapshot-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

// Copies the example SOP and model (or the given texts) into a new temporary directory.
function exampleCopy({ sop = exampleSop, model = exampleModel } = {}) {
  const dir = mkdtempSync(join(tmp, 'case-'));
  writeFileSync(join(dir, 'refund_process.md'), sop);
  writeFileSync(join(dir, 'refund_process.json'), model);
  return { dir, sopPath: join(dir, 'refund_process.md'), jsonPath: join(dir, 'refund_process.process.json') };
}

function rehash(sopText, modelText) {
  const hash = createHash('sha256').update(modelText.replace(/\r\n/g, '\n')).digest('hex');
  return sopText.replace(/^bpmn_sha256: .*$/m, `bpmn_sha256: ${hash}`);
}

function hasStack(output) {
  return /\n\s+at /.test(output);
}

function runCli(...args) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
}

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

test('snapshot: nodes without a string type and null entries are skipped with their contents, without an exception', () => {
  const model = { process: [null, { id: 'stray' }, { type: 'pool', id: 'p', process_id: 'proc', process: [
    null,
    { type: 'startEvent', id: 'start' },
    { id: 'mystery_node', branches: [[{ type: 'task', id: 'under_mystery' }]] },
    { type: 7, id: 'numbered' },
    { type: 'exclusiveGateway', id: 'gw', branches: [
      { condition: 'Yes', path: [null, { id: 'typeless' }, { type: 'task', id: 'work' }] },
    ] },
    { type: 'userTask', id: 'review', boundary_events: [
      null,
      { id: 'typeless_boundary', path: [{ type: 'task', id: 'under_boundary' }] },
      { type: 'boundaryEvent', id: 'late', path: [null, { type: 'task', id: 'chase' }] },
    ] },
    { type: 'endEvent', id: 'done' },
  ] }] };
  const { elements } = buildSnapshot(model, 'proc');
  assert.deepEqual(elements.map((element) => element.id), ['start', 'gw', 'work', 'review', 'late', 'chase', 'done']);
  const byId = Object.fromEntries(elements.map((element) => [element.id, element]));
  assert.equal(byId.gw.previous, 'start');
  assert.equal(JSON.stringify(byId.gw.branches), '[{"condition":"Yes","first":"work"}]');
  assert.deepEqual([byId.work.container, byId.work.previous], ['gw', null]);
  assert.deepEqual([byId.chase.container, byId.chase.previous], ['late', null]);
  assert.equal(byId.done.previous, 'review');
});

test('CLI writes the snapshot of a model with a node without type, code 0', () => {
  const model = JSON.parse(exampleModel);
  model.process.find((node) => node.id === 'shop').process.splice(1, 0, { id: 'mystery_node' });
  const modelText = JSON.stringify(model, null, 2);
  const { sopPath, jsonPath } = exampleCopy({ sop: rehash(exampleSop, modelText), model: modelText });
  const run = runCli(sopPath);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(readFileSync(jsonPath, 'utf8')).snapshot,
    buildSnapshot(JSON.parse(exampleModel), 'refund_process'));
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

test('snapshot: data_inputs and data_outputs of events, gateways and data objects are left out', () => {
  const model = { process: [{ type: 'pool', id: 'p', process_id: 'proc', process: [
    { type: 'dataObject', id: 'form', data_inputs: ['crm'], data_outputs: ['crm'] },
    { type: 'startEvent', id: 'start', data_inputs: ['form'], data_outputs: ['form'] },
    { type: 'exclusiveGateway', id: 'gw', data_inputs: ['form'], data_outputs: ['form'] },
  ] }] };
  assert.equal(JSON.stringify(buildSnapshot(model, 'proc').elements), JSON.stringify([
    { id: 'form', type: 'dataObject', container: 'p' },
    { id: 'start', type: 'startEvent', container: 'p', previous: null },
    { id: 'gw', type: 'exclusiveGateway', container: 'p', previous: 'start' },
  ]));
});

test('snapshot: empty data_inputs, data_outputs and branches are not written', () => {
  const model = { process: [{ type: 'pool', id: 'p', process_id: 'proc', process: [
    { type: 'userTask', id: 'work', data_inputs: [], data_outputs: [] },
    { type: 'parallelGateway', id: 'fork', branches: [] },
  ] }] };
  assert.equal(JSON.stringify(buildSnapshot(model, 'proc').elements), JSON.stringify([
    { id: 'work', type: 'userTask', container: 'p', previous: null },
    { id: 'fork', type: 'parallelGateway', container: 'p', previous: 'work' },
  ]));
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

test('snapshot of the example is deterministic and does not depend on the key order of the model', () => {
  const reverseKeys = (value) => Array.isArray(value) ? value.map(reverseKeys)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).reverse().map((key) => [key, reverseKeys(value[key])]))
      : value;
  const first = JSON.stringify(buildSnapshot(JSON.parse(exampleModel), 'refund_process'));
  assert.equal(JSON.stringify(buildSnapshot(JSON.parse(exampleModel), 'refund_process')), first);
  assert.equal(JSON.stringify(buildSnapshot(reverseKeys(JSON.parse(exampleModel)), 'refund_process')), first);
});

// Seven kinds of model change (section 7 of the requirements). Each test edits a copy of the example and
// compares the two snapshots by element id: added, removed, changed fields per element, changed other parts.
function snapshotDiff(before, after) {
  const was = new Map(before.elements.map((element) => [element.id, element]));
  const now = new Map(after.elements.map((element) => [element.id, element]));
  const changed = {};
  for (const [id, element] of was) {
    if (!now.has(id)) continue;
    const other = now.get(id);
    const keys = [...new Set([...Object.keys(element), ...Object.keys(other)])]
      .filter((key) => JSON.stringify(element[key]) !== JSON.stringify(other[key]));
    if (keys.length) changed[id] = keys;
  }
  return {
    added: [...now.keys()].filter((id) => !was.has(id)),
    removed: [...was.keys()].filter((id) => !now.has(id)),
    changed,
    parts: ['pool', 'lanes', 'participants', 'message_flows']
      .filter((part) => JSON.stringify(before[part]) !== JSON.stringify(after[part])),
  };
}

// Finds the node with this id anywhere in the model: returns the array holding it and its index.
function locate(model, id) {
  const search = (value) => {
    if (Array.isArray(value)) {
      const index = value.findIndex((item) => item?.id === id);
      if (index >= 0) return { array: value, index, node: value[index] };
    }
    for (const child of Object.values(value ?? {})) {
      const found = child && typeof child === 'object' ? search(child) : null;
      if (found) return found;
    }
    return null;
  };
  const found = search(model);
  assert.ok(found, `fixture no longer contains ${id}`);
  return found;
}

function diffAfter(edit) {
  const model = JSON.parse(exampleModel);
  edit(model);
  return snapshotDiff(buildSnapshot(JSON.parse(exampleModel), 'refund_process'), buildSnapshot(model, 'refund_process'));
}

test('change 1, task renamed: only label of that task differs', () => {
  const diff = diffAfter((model) => { locate(model, 'review_request').node.label = 'Check request'; });
  assert.deepEqual(diff, { added: [], removed: [], changed: { review_request: ['label'] }, parts: [] });
});

test('change 2, task moved to another performer: only lane of that task differs', () => {
  const diff = diffAfter((model) => { locate(model, 'review_request').node.lane_id = 'billing'; });
  assert.deepEqual(diff, { added: [], removed: [], changed: { review_request: ['lane'] }, parts: [] });
});

test('change 3, new gateway: a new element with branches; the node after it gets a new previous', () => {
  const model = JSON.parse(exampleModel);
  const { array, index } = locate(model, 'notify_rejected');
  array.splice(index + 1, 0, { type: 'exclusiveGateway', id: 'channel_gw', label: 'Channel?', lane_id: 'support',
    branches: [
      { condition: 'Email', path: [{ type: 'sendTask', id: 'send_email', label: 'Send email', lane_id: 'support' }] },
      { condition: 'Phone', path: [{ type: 'userTask', id: 'call_customer', label: 'Call', lane_id: 'support' }] },
    ] });
  const after = buildSnapshot(model, 'refund_process');
  assert.deepEqual(snapshotDiff(buildSnapshot(JSON.parse(exampleModel), 'refund_process'), after), {
    added: ['channel_gw', 'send_email', 'call_customer'], removed: [], changed: { rejected: ['previous'] }, parts: [],
  });
  assert.equal(JSON.stringify(after.elements.find((element) => element.id === 'channel_gw').branches),
    '[{"condition":"Email","first":"send_email"},{"condition":"Phone","first":"call_customer"}]');
});

test('change 4, order of steps: only previous of the swapped elements differs', () => {
  const diff = diffAfter((model) => {
    const { array, index } = locate(model, 'notify_refunded');
    array.splice(index, 2, array[index + 1], array[index]);
  });
  assert.deepEqual(diff, {
    added: [], removed: [], changed: { notify_refunded: ['previous'], refunded: ['previous'] }, parts: [],
  });
});

test('change 5, new error event: a new boundary element with errorEventDefinition', () => {
  const model = JSON.parse(exampleModel);
  locate(model, 'review_request').node.boundary_events.push({ type: 'boundaryEvent', id: 'crm_failed',
    label: 'CRM error', eventDefinition: 'errorEventDefinition', cancel_activity: true, path: [] });
  const after = buildSnapshot(model, 'refund_process');
  assert.deepEqual(snapshotDiff(buildSnapshot(JSON.parse(exampleModel), 'refund_process'), after),
    { added: ['crm_failed'], removed: [], changed: {}, parts: [] });
  assert.equal(after.elements.find((element) => element.id === 'crm_failed').event, 'errorEventDefinition');
});

test('change 6, new input document: a new dataObject and data_inputs of the task that reads it', () => {
  const diff = diffAfter((model) => {
    locate(model, 'refund_requested').array.unshift({ type: 'dataObject', id: 'refund_form', label: 'Refund form' });
    locate(model, 'review_request').node.data_inputs = ['refund_form'];
  });
  assert.deepEqual(diff, {
    added: ['refund_form'], removed: [], changed: { review_request: ['data_inputs'] }, parts: [],
  });
});

test('change 7, task removed: its id is gone and nothing else differs', () => {
  const diff = diffAfter((model) => {
    const { array, index } = locate(model, 'refund_manually');
    array.splice(index, 1);
  });
  assert.deepEqual(diff, { added: [], removed: ['refund_manually'], changed: {}, parts: [] });
});

test('snapshot: a subprocess keeps its data_inputs and data_outputs', () => {
  const model = { process: [{ type: 'pool', id: 'p', process_id: 'proc', process: [
    { type: 'dataObject', id: 'invoice', label: 'Invoice' },
    { type: 'subProcess', id: 'billing', label: 'Billing', data_inputs: ['invoice'], data_outputs: ['receipt'],
      process: [{ type: 'task', id: 'charge', label: 'Charge' }] },
    { type: 'dataObject', id: 'receipt', label: 'Receipt' },
  ] }] };
  const billing = buildSnapshot(model, 'proc').elements.find((element) => element.id === 'billing');
  assert.equal(JSON.stringify(billing), JSON.stringify({
    id: 'billing', type: 'subProcess', label: 'Billing', container: 'p', previous: null,
    data_inputs: ['invoice'], data_outputs: ['receipt'],
  }));
});

test('CLI creates process.json next to the SOP with format, the snapshot and empty facts and questions', () => {
  const { sopPath, jsonPath } = exampleCopy();
  const run = runCli(sopPath);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, `${jsonPath}\n`);
  assert.equal(run.stderr, '');
  const written = JSON.parse(readFileSync(jsonPath, 'utf8'));
  assert.deepEqual(written, {
    format: 'sop-process-spec/1',
    process_id: 'refund_process',
    bpmn: 'refund_process.json',
    bpmn_sha256: '95a0642b120cf7a7c2ce97bb25118b5ab6ddb630b0af7e1ff8e8806b00a09751',
    snapshot: buildSnapshot(JSON.parse(exampleModel), 'refund_process'),
    facts: [],
    questions: [],
  });
});

test('CLI writes the canonical form: fixed key order, indent 2, LF, no BOM, one trailing newline', () => {
  const { sopPath, jsonPath } = exampleCopy();
  runCli(sopPath);
  const text = readFileSync(jsonPath, 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(text)),
    ['format', 'process_id', 'bpmn', 'bpmn_sha256', 'snapshot', 'facts', 'questions']);
  assert.equal(text, JSON.stringify(JSON.parse(text), null, 2) + '\n');
  assert.ok(!text.includes('\r'));
  assert.ok(!text.startsWith('\uFEFF'));
});

test('CLI derives the process.json path from the SOP path only', () => {
  const { dir } = exampleCopy();
  const noSuffix = join(dir, 'refund');
  writeFileSync(noSuffix, exampleSop);
  const run = runCli(noSuffix);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, `${noSuffix}.process.json\n`);
  assert.ok(existsSync(`${noSuffix}.process.json`));
});

test('CLI keeps format, level, facts, questions and unknown keys and puts keys in the canonical order', () => {
  const { sopPath, jsonPath } = exampleCopy();
  const facts = [{ id: 'F1', about: 'process', kind: 'role', text: 'x' }];
  const questions = [{ id: 'Q1', about: 'check_request', status: 'open', text: 'y' }];
  writeFileSync(jsonPath, JSON.stringify({
    extra: { keep: true }, questions, snapshot: { stale: true }, level: 2, facts,
    bpmn_sha256: 'old', format: 'process-spec/1', process_id: 'old', zeta: 1,
  }));
  const run = runCli(sopPath);
  assert.equal(run.status, 0, run.stderr);
  const written = JSON.parse(readFileSync(jsonPath, 'utf8'));
  assert.deepEqual(Object.keys(written), [
    'format', 'process_id', 'bpmn', 'bpmn_sha256', 'level', 'snapshot', 'facts', 'questions', 'extra', 'zeta',
  ]);
  assert.equal(written.format, 'process-spec/1');
  assert.equal(written.level, 2);
  assert.deepEqual(written.facts, facts);
  assert.deepEqual(written.questions, questions);
  assert.deepEqual(written.extra, { keep: true });
  assert.equal(written.process_id, 'refund_process');
  assert.equal(written.bpmn, 'refund_process.json');
  assert.equal(written.bpmn_sha256, '95a0642b120cf7a7c2ce97bb25118b5ab6ddb630b0af7e1ff8e8806b00a09751');
  assert.deepEqual(written.snapshot, buildSnapshot(JSON.parse(exampleModel), 'refund_process'));
});

test('CLI does not invent absent keys of an existing file', () => {
  const { sopPath, jsonPath } = exampleCopy();
  writeFileSync(jsonPath, '{"note": "kept"}');
  const run = runCli(sopPath);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(jsonPath, 'utf8'))),
    ['process_id', 'bpmn', 'bpmn_sha256', 'snapshot', 'note']);
});

test('CLI keeps an unknown __proto__ key of an existing file as a plain key', () => {
  const { sopPath, jsonPath } = exampleCopy();
  writeFileSync(jsonPath, '{"__proto__": {"polluted": true}, "facts": [], "questions": []}');
  const run = runCli(sopPath);
  assert.equal(run.status, 0, run.stderr);
  const text = readFileSync(jsonPath, 'utf8');
  assert.match(text, /\n {2}"__proto__": \{\n {4}"polluted": true\n {2}\}\n\}\n$/);
});

test('two runs give the same bytes, also after the file is rewritten with another indent and CRLF', () => {
  const { sopPath, jsonPath } = exampleCopy();
  runCli(sopPath);
  const content = JSON.parse(readFileSync(jsonPath, 'utf8'));
  content.level = 1;
  content.facts = [{ id: 'F1', about: 'process', kind: 'role', text: 'Поддержка' }];
  content.questions = [{ id: 'Q1', about: 'process', status: 'open', text: 'Кто?' }];
  content.custom = ['a', 'b'];
  writeFileSync(jsonPath, JSON.stringify(content));
  runCli(sopPath);
  const first = readFileSync(jsonPath);
  assert.ok(first.includes('"Поддержка"'));
  writeFileSync(jsonPath, `\uFEFF${JSON.stringify(content, null, 4).replace(/\n/g, '\r\n')}\r\n`);
  const run = runCli(sopPath);
  assert.equal(run.status, 0, run.stderr);
  assert.ok(readFileSync(jsonPath).equals(first));
  runCli(sopPath);
  assert.ok(readFileSync(jsonPath).equals(first));
});

test('model hash that differs from bpmn_sha256 of the SOP leaves process.json untouched, code 1', () => {
  const changedModel = exampleModel.replace('"Issue refund"', '"Issue the refund"');
  assert.notEqual(changedModel, exampleModel);
  const { sopPath, jsonPath } = exampleCopy({ model: changedModel });
  const before = Buffer.from('{"facts": [], "questions": [], "snapshot": {}}');
  writeFileSync(jsonPath, before);
  const run = runCli(sopPath);
  assert.equal(run.status, 1, run.stderr);
  assert.ok(readFileSync(jsonPath).equals(before));
  const output = run.stdout + run.stderr;
  assert.match(output, /bpmn_sha256/);
  const modelHash = createHash('sha256').update(changedModel).digest('hex');
  assert.ok(!output.includes(modelHash), output);
  assert.ok(!output.includes('95a0642b120cf7a7c2ce97bb25118b5ab6ddb630b0af7e1ff8e8806b00a09751'), output);
  assert.ok(!output.includes('Issue the refund'), output);
});

test('model hash mismatch creates no process.json when there was none', () => {
  const { sopPath, jsonPath } = exampleCopy({ model: exampleModel.replace('"Issue refund"', '"Pay back"') });
  const run = runCli(sopPath);
  assert.equal(run.status, 1, run.stderr);
  assert.ok(!existsSync(jsonPath));
});

test('bpmn_sha256 is compared case-insensitively and copied as written', () => {
  const upper = exampleSop.replace(/^bpmn_sha256: (.*)$/m, (line, hash) => `bpmn_sha256: ${hash.toUpperCase()}`);
  const { sopPath, jsonPath } = exampleCopy({ sop: upper });
  const run = runCli(sopPath);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(readFileSync(jsonPath, 'utf8')).bpmn_sha256,
    '95A0642B120CF7A7C2CE97BB25118B5AB6DDB630B0AF7E1FF8E8806B00A09751');
});

test('model with CRLF line endings matches a hash taken after CRLF to LF', () => {
  const { sopPath } = exampleCopy({ model: exampleModel.replace(/\r?\n/g, '\r\n') });
  const run = runCli(sopPath);
  assert.equal(run.status, 0, run.stderr);
});

// A refused run: code 2, nothing on stdout, a message on stderr without a stack and without the given values.
function assertRefused(run, pattern, ...hidden) {
  assert.equal(run.status, 2, run.stdout + run.stderr);
  assert.equal(run.stdout, '');
  assert.match(run.stderr, pattern);
  assert.ok(!hasStack(run.stderr), run.stderr);
  for (const value of hidden) assert.ok(!run.stderr.includes(value), run.stderr);
}

test('CLI without an argument prints usage (code 2)', () => {
  assertRefused(runCli(), /использование: node process-snapshot\.mjs/);
});

test('missing SOP file is code 2', () => {
  const dir = mkdtempSync(join(tmp, 'nosop-'));
  assertRefused(runCli(join(dir, 'absent.md')), /нет файла SOP/);
  assert.ok(!existsSync(join(dir, 'absent.process.json')));
});

test('SOP path that is a directory is code 2', () => {
  const dir = mkdtempSync(join(tmp, 'sopdir-'));
  mkdirSync(join(dir, 'refund_process.md'));
  assertRefused(runCli(join(dir, 'refund_process.md')), /не обычный файл/);
});

test('SOP without front matter is code 2', () => {
  const { sopPath, jsonPath } = exampleCopy({ sop: exampleSop.replace(/^---\r?\n/, '') });
  assertRefused(runCli(sopPath), /front matter/);
  assert.ok(!existsSync(jsonPath));
});

test('front matter without a required key is code 2 and names the key', () => {
  const { sopPath } = exampleCopy({ sop: exampleSop.replace(/^process_id: .*\r?\n/m, '') });
  assertRefused(runCli(sopPath), /process_id/);
});

test('bpmn that is not a relative .json path is code 2 and its value is not printed', () => {
  for (const bpmn of ['C:/secret/model.json', '.env_secret_value']) {
    const { sopPath } = exampleCopy({ sop: exampleSop.replace(/^bpmn: .*$/m, `bpmn: ${bpmn}`) });
    assertRefused(runCli(sopPath), /ключ bpmn/, bpmn);
  }
});

test('missing model file is code 2 and the bpmn value is not printed', () => {
  const { sopPath, jsonPath } = exampleCopy({ sop: exampleSop.replace(/^bpmn: .*$/m, 'bpmn: hidden_model_name.json') });
  assertRefused(runCli(sopPath), /нет файла модели.*ключ bpmn/, 'hidden_model_name');
  assert.ok(!existsSync(jsonPath));
});

test('model path that is a directory is code 2 and the bpmn value is not printed', () => {
  const { dir, sopPath } = exampleCopy({ sop: exampleSop.replace(/^bpmn: .*$/m, 'bpmn: hidden_dir.json') });
  mkdirSync(join(dir, 'hidden_dir.json'));
  assertRefused(runCli(sopPath), /не обычный файл/, 'hidden_dir');
});

test('unparseable model is code 2 and its content is not echoed', () => {
  const model = 'SECRET_TOKEN_42 = "do not print"';
  const { sopPath, jsonPath } = exampleCopy({ sop: rehash(exampleSop, model), model });
  assertRefused(runCli(sopPath), /не разбирается как JSON/, 'SECRET', 'do not print');
  assert.ok(!existsSync(jsonPath));
});

test('model without a process array is code 2', () => {
  for (const model of ['null', '[]', '{"process": {}}']) {
    const { sopPath } = exampleCopy({ sop: rehash(exampleSop, model), model });
    assertRefused(runCli(sopPath), /нет массива process/);
  }
});

test('model larger than 5 MB is code 2', () => {
  const model = exampleModel + ' '.repeat(5 * 1024 * 1024);
  const { sopPath, jsonPath } = exampleCopy({ sop: rehash(exampleSop, model), model });
  assertRefused(runCli(sopPath), /5 МБ/, 'refund_process.json');
  assert.ok(!existsSync(jsonPath));
});

test('SOP larger than 5 MB is code 2; a SOP of exactly 5 MB is still read', () => {
  const limit = 5 * 1024 * 1024;
  const padded = (bytes) => exampleSop + ' '.repeat(bytes - Buffer.byteLength(exampleSop));
  const big = exampleCopy({ sop: padded(limit + 1) });
  assertRefused(runCli(big.sopPath), /SOP: .*refund_process\.md больше 5 МБ/);
  assert.ok(!existsSync(big.jsonPath));
  const edge = exampleCopy({ sop: padded(limit) });
  const run = runCli(edge.sopPath);
  assert.equal(run.status, 0, run.stderr);
});

test('model without a pool for the process_id of the SOP is code 2 and the process_id is not printed', () => {
  const { sopPath, jsonPath } = exampleCopy({
    sop: exampleSop.replace(/^process_id: .*$/m, 'process_id: hidden_process'),
  });
  assertRefused(runCli(sopPath), /нет пула/, 'hidden_process');
  assert.ok(!existsSync(jsonPath));
});

test('model without pools is code 2', () => {
  const model = JSON.stringify({ process: [{ type: 'task', id: 'work', label: 'Work' }] });
  const { sopPath, jsonPath } = exampleCopy({ sop: rehash(exampleSop, model), model });
  assertRefused(runCli(sopPath), /нет пула/);
  assert.ok(!existsSync(jsonPath));
});

test('existing process.json that is not JSON is code 2 and stays as it was', () => {
  const { sopPath, jsonPath } = exampleCopy();
  const before = Buffer.from('{"facts": [SECRET_FACT');
  writeFileSync(jsonPath, before);
  assertRefused(runCli(sopPath), /не разбирается как JSON/, 'SECRET_FACT');
  assert.ok(readFileSync(jsonPath).equals(before));
});

test('existing process.json that is not an object is code 2 and stays as it was', () => {
  for (const text of ['[]', 'null', '"text"', '42']) {
    const { sopPath, jsonPath } = exampleCopy();
    writeFileSync(jsonPath, text);
    assertRefused(runCli(sopPath), /объект/);
    assert.equal(readFileSync(jsonPath, 'utf8'), text);
  }
});

test('existing process.json larger than 5 MB is code 2 and stays as it was', () => {
  const { sopPath, jsonPath } = exampleCopy();
  const before = Buffer.from(`{"facts": []}${' '.repeat(5 * 1024 * 1024)}`);
  writeFileSync(jsonPath, before);
  assertRefused(runCli(sopPath), /5 МБ/);
  assert.ok(readFileSync(jsonPath).equals(before));
});

test('existing process.json path that is a directory is code 2', () => {
  const { sopPath, jsonPath } = exampleCopy();
  mkdirSync(jsonPath);
  assertRefused(runCli(sopPath), /не обычный файл/);
});

// Creates a symbolic link, or skips the test when the OS does not allow it. Returns true when the link exists.
function symlinkOrSkip(t, target, path) {
  try {
    symlinkSync(target, path, 'file');
    return true;
  } catch (error) {
    t.skip(`symlink is not available here (${error.code})`);
    return false;
  }
}

test('process.json that is a symlink to a file elsewhere is code 2 and the target stays as it was', (t) => {
  const { sopPath, jsonPath } = exampleCopy();
  const outside = mkdtempSync(join(tmp, 'outside-'));
  const target = join(outside, 'foreign_target_7f3a.json');
  const before = Buffer.from('{"facts": [], "questions": [], "owner": "someone else"}\n');
  writeFileSync(target, before);
  if (!symlinkOrSkip(t, target, jsonPath)) return;
  assertRefused(runCli(sopPath), /refund_process\.process\.json - символическая ссылка, файл не перезаписан/,
    'foreign_target_7f3a', outside);
  assert.ok(readFileSync(target).equals(before));
  assert.ok(lstatSync(jsonPath).isSymbolicLink());
});

test('process.json that is a dangling symlink is code 2 and its target is not created', (t) => {
  const { sopPath, jsonPath } = exampleCopy();
  const outside = mkdtempSync(join(tmp, 'outside-'));
  const target = join(outside, 'dangling_target_7f3a.json');
  if (!symlinkOrSkip(t, target, jsonPath)) return;
  assertRefused(runCli(sopPath), /символическая ссылка/, 'dangling_target_7f3a', outside);
  assert.ok(!existsSync(target));
  assert.deepEqual(readdirSync(outside), []);
});

test('process.json that is a hard link to a file elsewhere is replaced, the outside file stays as it was', (t) => {
  const { sopPath, jsonPath } = exampleCopy();
  const outside = mkdtempSync(join(tmp, 'outside-'));
  const target = join(outside, 'hardlinked_target_7f3a.json');
  const before = Buffer.from('{"facts": [], "questions": [], "owner": "someone else"}\n');
  writeFileSync(target, before);
  try {
    linkSync(target, jsonPath);
  } catch (error) {
    return t.skip(`hard links are not available here (${error.code})`);
  }
  const run = runCli(sopPath);
  assert.equal(run.status, 0, run.stderr);
  assert.ok(readFileSync(target).equals(before));
  assert.equal(statSync(jsonPath).nlink, 1);
  assert.equal(statSync(target).nlink, 1);
});

test('process.json that cannot be written is code 2 with a message about the write; no temporary file is left', (t) => {
  const { dir, sopPath, jsonPath } = exampleCopy();
  const before = Buffer.from('{"facts": [], "questions": []}\n');
  writeFileSync(jsonPath, before);
  // Windows refuses to rename over a read-only file; elsewhere a read-only directory refuses the temporary file.
  const windows = process.platform === 'win32';
  if (!windows && process.getuid?.() === 0) return t.skip('root writes into a read-only directory');
  const locked = windows ? jsonPath : dir;
  chmodSync(locked, windows ? 0o444 : 0o555);
  try {
    assertRefused(runCli(sopPath), /не удалось записать .*refund_process\.process\.json \([A-Z]+\)/);
    assert.ok(readFileSync(jsonPath).equals(before));
    assert.deepEqual(readdirSync(dir).sort(), ['refund_process.json', 'refund_process.md', 'refund_process.process.json']);
  } finally {
    chmodSync(locked, windows ? 0o644 : 0o755);
  }
});

test('a written process.json leaves no temporary file next to it', () => {
  const { dir, sopPath } = exampleCopy();
  for (let run = 0; run < 2; run += 1) assert.equal(runCli(sopPath).status, 0);
  assert.deepEqual(readdirSync(dir).sort(), ['refund_process.json', 'refund_process.md', 'refund_process.process.json']);
});

test('CLI turns an unexpected exception into code 2 without a stack', () => {
  const model = JSON.stringify({ process: [{ type: 'pool', id: 'shop', process_id: 'refund_process',
    lanes: [null], process: [] }] });
  const { sopPath, jsonPath } = exampleCopy({ sop: rehash(exampleSop, model), model });
  assertRefused(runCli(sopPath), /refund_process\.md/);
  assert.ok(!existsSync(jsonPath));
});

test('script source has no invisible BOM literals', () => {
  assert.ok(!readFileSync(script, 'utf8').includes('\uFEFF'));
});
