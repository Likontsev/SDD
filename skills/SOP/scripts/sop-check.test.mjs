import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { checkText, collectModel } from './sop-check.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'sop-check.mjs');
const exampleDir = join(here, '..', 'references', 'example');
const exampleSop = readFileSync(join(exampleDir, 'refund_process.md'), 'utf8');
const exampleModel = readFileSync(join(exampleDir, 'refund_process.json'), 'utf8');

const tmp = mkdtempSync(join(tmpdir(), 'sop-check-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

function broken(from, to) {
  assert.ok(exampleSop.includes(from), `fixture no longer contains: ${from}`);
  return exampleSop.replace(from, to);
}

function runCli(sopPath) {
  return spawnSync(process.execPath, [script, sopPath], { encoding: 'utf8' });
}

test('consistent example passes with no output', () => {
  const result = checkText(exampleSop, exampleModel);
  assert.equal(result.code, 0);
  assert.deepEqual(result.lines, []);
  assert.deepEqual(result.warnings, []);
});

test('SOP with CRLF line endings still passes', () => {
  const result = checkText(exampleSop.replace(/\n/g, '\r\n'), exampleModel);
  assert.equal(result.code, 0);
});

test('missing task heading is reported with the task id', () => {
  const sop = broken('### refund_manually - Вернуть деньги вручную\n', '');
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 1);
  assert.ok(result.lines.some((l) => /раздел 8/.test(l) && /\brefund_manually\b/.test(l)), result.lines.join('\n'));
});

test('missing decision line is reported with the gateway id', () => {
  const sop = broken('`approved_gw` - Заявка одобрена?', 'Развилка approved_gw - Заявка одобрена?');
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 1);
  assert.ok(result.lines.some((l) => /раздел 9/.test(l) && /\bapproved_gw\b/.test(l)), result.lines.join('\n'));
});

test('missing end-event line is reported with the event id', () => {
  const sop = broken('`rejected` - Заявка отклонена (Rejected): клиенту отправлен отказ `[BPMN]`.\n', '');
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 1);
  assert.ok(result.lines.some((l) => /раздел 11/.test(l) && /\brejected\b/.test(l)), result.lines.join('\n'));
});

test('heading with an id that is not in the model is reported', () => {
  const sop = broken('## 9. Условия принятия решений', '### ghost_task - Призрак\n\nТекст.\n\n## 9. Условия принятия решений');
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 1);
  assert.ok(result.lines.some((l) => /\bghost_task\b/.test(l)), result.lines.join('\n'));
});

test('result line with an id that is not an end event of the model is reported', () => {
  const sop = broken('`rejected` - Заявка отклонена', '`cancelled` - Заявка отменена.\n\n`rejected` - Заявка отклонена');
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 1);
  assert.ok(result.lines.some((l) => /раздел 11/.test(l) && /\bcancelled\b/.test(l)), result.lines.join('\n'));
});

test('front matter without bpmn_sha256 is a usage error (code 2)', () => {
  const sop = exampleSop.replace(/^bpmn_sha256: .*\n/m, '');
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 2);
  assert.match(result.lines.join('\n'), /bpmn_sha256/);
});

test('changed bpmn_sha256 marks the SOP as outdated', () => {
  const sop = broken('bpmn_sha256: 95a0642b', 'bpmn_sha256: 00000000');
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 1);
  assert.ok(result.lines.some((l) => l.includes('устарел')), result.lines.join('\n'));
});

test('outdated SOP lists ids added to and removed from the model', () => {
  const model = exampleModel.replace('"id": "notify_rejected"', '"id": "send_rejection"');
  const result = checkText(exampleSop, model);
  assert.equal(result.code, 1);
  const out = result.lines.join('\n');
  assert.match(out, /устарел/);
  assert.match(out, /добавлены[^\n]*\bsend_rejection\b/);
  assert.match(out, /пропали[^\n]*\bnotify_rejected\b/);
});

test('model traversal: expanded and collapsed subProcess, parallel and condition-less gateways', () => {
  const model = {
    process: [
      { type: 'startEvent', id: 'start' },
      { type: 'subProcess', id: 'outer', label: 'Outer', process: [
        { type: 'startEvent', id: 'outer_start' },
        { type: 'businessRuleTask', id: 'nested_rule', label: 'Rule' },
        { type: 'subProcess', id: 'folded', label: 'Folded', expanded: false, process: [
          { type: 'userTask', id: 'hidden_inside', label: 'Hidden' },
        ] },
        { type: 'endEvent', id: 'outer_end' },
      ] },
      { type: 'parallelGateway', id: 'fork', branches: [
        [{ type: 'manualTask', id: 'pack', label: 'Pack' }],
        [{ type: 'task', id: 'label_box', label: 'Label' }],
      ] },
      { type: 'exclusiveGateway', id: 'merge_only', label: '', has_join: false, branches: [
        { path: [{ type: 'scriptTask', id: 'quiet', label: 'Quiet' }] },
      ] },
      { type: 'inclusiveGateway', id: 'notify_gw', label: 'Notify?', has_join: true, branches: [
        { condition: 'Email', path: [{ type: 'sendTask', id: 'send_mail', label: 'Mail' }] },
        { is_default: true, path: [] },
      ] },
      { type: 'textAnnotation', id: 'note', text: 'Note' },
      { type: 'callActivity', id: 'mystery', label: 'Mystery' },
      { type: 'endEvent', id: 'done' },
    ],
  };
  const warnings = [];
  const ids = collectModel(model, (w) => warnings.push(w));
  assert.deepEqual([...ids.tasks].sort(), ['folded', 'label_box', 'nested_rule', 'pack', 'quiet', 'send_mail']);
  assert.deepEqual([...ids.decisions], ['notify_gw']);
  assert.deepEqual([...ids.ends].sort(), ['done', 'outer_end']);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /callActivity/);
  assert.match(warnings[0], /mystery/);
});

test('model traversal follows pools, branch paths and boundary-event paths', () => {
  const ids = collectModel(JSON.parse(exampleModel), () => assert.fail('unexpected warning'));
  assert.deepEqual([...ids.tasks].sort(),
    ['escalate', 'issue_refund', 'notify_refunded', 'notify_rejected', 'refund_manually', 'review_request']);
  assert.deepEqual([...ids.decisions], ['approved_gw']);
  assert.deepEqual([...ids.ends].sort(), ['escalated', 'refunded', 'rejected']);
});

// The example model with a task added to the other (customer) pool, and the SOP re-pointed at it by hash.
function twoPoolCase(processId) {
  const model = JSON.parse(exampleModel);
  model.process[0].process = [{ type: 'userTask', id: 'fill_form', label: 'Fill form' }];
  const modelText = JSON.stringify(model, null, 1);
  const hash = createHash('sha256').update(modelText).digest('hex');
  const sopText = exampleSop
    .replace(/^bpmn_sha256: .*$/m, `bpmn_sha256: ${hash}`)
    .replace(/^process_id: .*$/m, `process_id: ${processId}`);
  return { model, modelText, sopText };
}

test('only the pool named by process_id is checked', () => {
  const { model, modelText, sopText } = twoPoolCase('refund_process');
  const ids = collectModel(model, () => assert.fail('unexpected warning'), 'refund_process');
  assert.ok(!ids.tasks.has('fill_form'));
  assert.ok(ids.tasks.has('review_request'));
  const result = checkText(sopText, modelText);
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('process_id that names no pool of the model is reported', () => {
  const { modelText, sopText } = twoPoolCase('no_such_process');
  const result = checkText(sopText, modelText);
  assert.equal(result.code, 1);
  assert.match(result.lines.join('\n'), /no_such_process/);
});

test('CLI prints OK and exits 0 on the example', () => {
  const run = runCli(join(exampleDir, 'refund_process.md'));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.trim(), 'OK');
  assert.equal(run.stderr, '');
});

test('CLI exits 1 and names the id for a broken SOP next to the model', () => {
  const dir = mkdtempSync(join(tmp, 'broken-'));
  writeFileSync(join(dir, 'refund_process.json'), exampleModel);
  writeFileSync(join(dir, 'refund_process.md'), broken('### escalate - Эскалировать руководителю\n', ''));
  const run = runCli(join(dir, 'refund_process.md'));
  assert.equal(run.status, 1);
  assert.match(run.stdout, /\bescalate\b/);
});

test('CLI exits 2 with a clear message when the model file is missing', () => {
  const dir = mkdtempSync(join(tmp, 'nomodel-'));
  writeFileSync(join(dir, 'refund_process.md'), exampleSop);
  const run = runCli(join(dir, 'refund_process.md'));
  assert.equal(run.status, 2);
  assert.match(run.stderr, /refund_process\.json/);
});

test('CLI exits 2 with a clear message when front matter is missing', () => {
  const dir = mkdtempSync(join(tmp, 'nofm-'));
  writeFileSync(join(dir, 'refund_process.json'), exampleModel);
  writeFileSync(join(dir, 'refund_process.md'), exampleSop.replace(/^---\n[\s\S]*?\n---\n/, ''));
  const run = runCli(join(dir, 'refund_process.md'));
  assert.equal(run.status, 2);
  assert.match(run.stderr, /front matter/);
});
