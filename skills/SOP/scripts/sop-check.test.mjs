import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { checkText, checkFile, collectModel } from './sop-check.mjs';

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

// The example SOP with bpmn_sha256 recomputed for another model text, as the SOP skill computes it.
function rehash(sopText, modelText) {
  const hash = createHash('sha256').update(modelText.replace(/\r\n/g, '\n')).digest('hex');
  return sopText.replace(/^bpmn_sha256: .*$/m, `bpmn_sha256: ${hash}`);
}

function hasStack(output) {
  return /\n\s+at /.test(output);
}

test('CLI exits 2 without a stack when the model path is a directory', () => {
  const dir = mkdtempSync(join(tmp, 'modeldir-'));
  mkdirSync(join(dir, 'refund_process.json'));
  writeFileSync(join(dir, 'refund_process.md'), exampleSop);
  const run = runCli(join(dir, 'refund_process.md'));
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /refund_process\.json/);
  assert.match(run.stderr, /не обычный файл/);
  assert.ok(!hasStack(run.stderr), run.stderr);
});

test('CLI exits 2 without a stack when the SOP path is a directory', () => {
  const dir = mkdtempSync(join(tmp, 'sopdir-'));
  const run = runCli(dir);
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /не обычный файл/);
  assert.ok(!hasStack(run.stderr), run.stderr);
});

test('model that is JSON null is an unreadable model (code 2)', () => {
  const result = checkText(exampleSop, 'null');
  assert.equal(result.code, 2);
  assert.match(result.lines.join('\n'), /нет массива process/);
});

test('model that is a JSON array is an unreadable model (code 2)', () => {
  const result = checkText(exampleSop, '[]');
  assert.equal(result.code, 2);
  assert.match(result.lines.join('\n'), /нет массива process/);
});

test('model whose process is not an array is an unreadable model (code 2)', () => {
  const result = checkText(exampleSop, '{"process": {}}');
  assert.equal(result.code, 2);
  assert.match(result.lines.join('\n'), /нет массива process/);
});

test('CLI turns an unexpected exception into code 2 without a stack', () => {
  const dir = mkdtempSync(join(tmp, 'badnode-'));
  const modelText = '{"process": [null]}';
  writeFileSync(join(dir, 'refund_process.json'), modelText);
  writeFileSync(join(dir, 'refund_process.md'), rehash(exampleSop, modelText));
  const run = runCli(join(dir, 'refund_process.md'));
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /refund_process\.md/);
  assert.ok(!hasStack(run.stderr), run.stderr);
});

test('model with CRLF line endings matches a hash taken after CRLF to LF', () => {
  const model = exampleModel.replace(/\r?\n/g, '\r\n');
  assert.ok(model.includes('\r\n'));
  const result = checkText(exampleSop, model);
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('SOP starting with a BOM still passes', () => {
  const result = checkText(`\uFEFF${exampleSop}`, exampleModel);
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('model starting with a BOM still parses; its hash covers the BOM', () => {
  const model = `\uFEFF${exampleModel}`;
  const result = checkText(rehash(exampleSop, model), model);
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('model without pools is walked whole even when the SOP names a process_id', () => {
  const shop = JSON.parse(exampleModel).process.find((node) => node.process_id === 'refund_process');
  const modelText = JSON.stringify({ process: shop.process }, null, 1);
  const sopText = rehash(exampleSop, modelText);
  assert.match(sopText, /^process_id: refund_process$/m);
  const result = checkText(sopText, modelText);
  assert.equal(result.code, 0, result.lines.join('\n'));
  assert.ok(!result.lines.some((l) => /нет пула/.test(l)), result.lines.join('\n'));
});

test('front matter without process_id is a usage error (code 2)', () => {
  const sop = exampleSop.replace(/^process_id: .*\n/m, '');
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 2);
  assert.match(result.lines.join('\n'), /process_id/);
});

test('absolute bpmn path is refused (code 2)', () => {
  const dir = mkdtempSync(join(tmp, 'abs-'));
  const sopPath = join(dir, 'refund_process.md');
  writeFileSync(sopPath, exampleSop.replace(/^bpmn: .*$/m, `bpmn: ${join(exampleDir, 'refund_process.json')}`));
  const result = checkFile(sopPath);
  assert.equal(result.code, 2, result.lines.join('\n'));
  assert.match(result.lines.join('\n'), /bpmn/);
});

test('every absolute or drive-relative form of the bpmn path is refused (code 2)', () => {
  for (const path of ['/abs/model.json', '\\abs\\model.json', 'C:model.json', 'C:\\abs\\model.json', '//host/share/model.json']) {
    const result = checkText(exampleSop.replace(/^bpmn: .*$/m, `bpmn: ${path}`), exampleModel);
    assert.equal(result.code, 2, `${path}: ${result.lines.join('\n')}`);
  }
});

test('model of exactly 5 MB is still read', () => {
  const dir = mkdtempSync(join(tmp, 'limit-'));
  const head = '{"process": []}';
  writeFileSync(join(dir, 'refund_process.json'), head + ' '.repeat(5 * 1024 * 1024 - head.length));
  const sopPath = join(dir, 'refund_process.md');
  writeFileSync(sopPath, exampleSop);
  const result = checkFile(sopPath);
  assert.notEqual(result.code, 2, result.lines.join('\n'));
});

test('fence indented by up to three spaces is still a fence', () => {
  const sop = broken('### notify_rejected - ', '   ```\n### ghost_task - Призрак\n   ```\n\n### notify_rejected - ');
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('four-space indent is not a fence, so the heading under it is parsed', () => {
  const sop = broken('### notify_rejected - ', '    ```\n### ghost_task - Призрак\n    ```\n\n### notify_rejected - ');
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 1);
  assert.match(result.lines.join('\n'), /ghost_task/);
});

test('bpmn path without the .json suffix is refused (code 2)', () => {
  const dir = mkdtempSync(join(tmp, 'env-'));
  writeFileSync(join(dir, '.env'), exampleModel);
  const sopPath = join(dir, 'refund_process.md');
  writeFileSync(sopPath, exampleSop.replace(/^bpmn: .*$/m, 'bpmn: .env'));
  const result = checkFile(sopPath);
  assert.equal(result.code, 2, result.lines.join('\n'));
  assert.match(result.lines.join('\n'), /\.json/);
});

test('model larger than 5 MB is refused (code 2)', () => {
  const dir = mkdtempSync(join(tmp, 'big-'));
  writeFileSync(join(dir, 'refund_process.json'), `{"process": []}${' '.repeat(5 * 1024 * 1024)}`);
  const sopPath = join(dir, 'refund_process.md');
  writeFileSync(sopPath, exampleSop);
  const result = checkFile(sopPath);
  assert.equal(result.code, 2, result.lines.join('\n'));
  assert.match(result.lines.join('\n'), /5 МБ/);
});

test('unparseable model is code 2 and its content is not echoed', () => {
  const result = checkText(exampleSop, 'SECRET_TOKEN_42 = "do not print"');
  assert.equal(result.code, 2);
  const out = result.lines.join('\n');
  assert.match(out, /не разбирается как JSON/);
  assert.ok(!/SECRET|do not print/.test(out), out);
});

test('script source has no invisible BOM literals', () => {
  assert.ok(!readFileSync(script, 'utf8').includes('\uFEFF'));
});

test('bpmn_sha256 is compared case-insensitively', () => {
  const sop = exampleSop.replace(/^bpmn_sha256: (.*)$/m, (line, hash) => `bpmn_sha256: ${hash.toUpperCase()}`);
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('fenced code in section 8 is not parsed, including headings', () => {
  const fence = '```\n### ghost_task - Призрак\n## 11. Результаты процесса\n`ghost_end` - Призрак\n```\n\n';
  const sop = broken('### notify_rejected - ', `${fence}### notify_rejected - `);
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('fenced code in sections 9 and 11 is not parsed', () => {
  const sop = broken('`approved_gw` - Заявка одобрена?', '```\n`ghost_gw` - Призрак\n```\n\n`approved_gw` - Заявка одобрена?')
    .replace('`rejected` - Заявка отклонена', '```\n`ghost_end` - Призрак\n```\n\n`rejected` - Заявка отклонена');
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('repeated heading of the same task in section 8 is reported', () => {
  const sop = broken('### escalate - Эскалировать руководителю\n',
    '### escalate - Эскалировать руководителю\n\nТекст.\n\n### escalate - Эскалировать руководителю\n');
  const result = checkText(sop, exampleModel);
  assert.equal(result.code, 1);
  assert.ok(result.lines.some((l) => /раздел 8/.test(l) && /повтор/.test(l) && /\bescalate\b/.test(l)),
    result.lines.join('\n'));
});

// process.json companion (skills/SOP/references/process-spec.md)

import { buildSnapshot } from './sop-check.mjs';
import { symlinkSync } from 'node:fs';

test('dataObject and dataStore are known node types, not tasks, ends or decisions', () => {
  const model = { process: [{ type: 'pool', id: 'shop', process_id: 'refund_process', process: [
    { type: 'startEvent', id: 'start' },
    { type: 'dataObject', id: 'request_doc', label: 'Request' },
    { type: 'dataStore', id: 'orders_db', label: 'Orders' },
    { type: 'userTask', id: 'review', label: 'Review', data_inputs: ['request_doc'], data_outputs: ['orders_db'] },
    { type: 'endEvent', id: 'done' },
  ] }] };
  const warnings = [];
  const ids = collectModel(model, (w) => warnings.push(w), 'refund_process');
  assert.deepEqual(warnings, []);
  assert.deepEqual([...ids.tasks], ['review']);
  assert.deepEqual([...ids.ends], ['done']);
  assert.deepEqual([...ids.decisions], []);
});

const exampleCompanion = readFileSync(join(exampleDir, 'refund_process.process.json'), 'utf8');

// A temporary copy of the example: SOP, model and process.json (companion null leaves it out).
function companionDir(companion = exampleCompanion, { sop = exampleSop, model = exampleModel } = {}) {
  const dir = mkdtempSync(join(tmp, 'companion-'));
  writeFileSync(join(dir, 'refund_process.md'), sop);
  writeFileSync(join(dir, 'refund_process.json'), model);
  if (companion !== null) writeFileSync(join(dir, 'refund_process.process.json'), companion);
  return join(dir, 'refund_process.md');
}

// The example process.json after a change of its parsed content.
function companionWith(change) {
  const content = JSON.parse(exampleCompanion);
  change(content);
  return `${JSON.stringify(content, null, 2)}\n`;
}

test('copy of the example with its process.json: CLI exits 0, prints OK, stderr empty', () => {
  const run = runCli(companionDir());
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.trim(), 'OK');
  assert.equal(run.stderr, '');
});

test('SOP without process.json keeps code 0 and gives exactly one warning', () => {
  const sopPath = companionDir(null);
  const result = checkFile(sopPath);
  assert.equal(result.code, 0, result.lines.join('\n'));
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /refund_process\.process\.json/);
  const run = runCli(sopPath);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.trim(), 'OK');
  assert.equal(run.stderr.trim().split('\n').length, 1, run.stderr);
});

test('process.json that is a directory: CLI exits 2 without a stack', () => {
  const sopPath = companionDir(null);
  mkdirSync(join(dirname(sopPath), 'refund_process.process.json'));
  const run = runCli(sopPath);
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /refund_process\.process\.json/);
  assert.match(run.stderr, /не обычный файл/);
  assert.ok(!hasStack(run.stderr), run.stderr);
});

test('process.json larger than 5 MB is code 2', () => {
  const sopPath = companionDir(exampleCompanion + ' '.repeat(5 * 1024 * 1024));
  const result = checkFile(sopPath);
  assert.equal(result.code, 2, result.lines.join('\n'));
  assert.match(result.lines.join('\n'), /refund_process\.process\.json/);
  assert.match(result.lines.join('\n'), /5 МБ/);
});

test('process.json that is not JSON: CLI exits 2 without a stack', () => {
  const run = runCli(companionDir('{"format": "sop-process-spec/1",'));
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /refund_process\.process\.json/);
  assert.match(run.stderr, /не разбирается как JSON/);
  assert.ok(!hasStack(run.stderr), run.stderr);
});

test('process.json that is JSON but not an object is code 2', () => {
  for (const text of ['null', '[]', '"sop-process-spec/1"', '42']) {
    const result = checkFile(companionDir(text));
    assert.equal(result.code, 2, `${text}: ${result.lines.join('\n')}`);
    assert.match(result.lines.join('\n'), /refund_process\.process\.json/);
  }
});

test('process.json with an unknown format is code 2', () => {
  const result = checkFile(companionDir(companionWith((content) => { content.format = 'sop-process-spec/2'; })));
  assert.equal(result.code, 2, result.lines.join('\n'));
  assert.match(result.lines.join('\n'), /\bformat\b/);
});

test('process.json without format is code 2', () => {
  const result = checkFile(companionDir(companionWith((content) => { delete content.format; })));
  assert.equal(result.code, 2, result.lines.join('\n'));
  assert.match(result.lines.join('\n'), /\bformat\b/);
});

test('process.json with a leading BOM is still read', () => {
  const result = checkFile(companionDir(`\uFEFF${exampleCompanion}`));
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('unreadable process.json is code 2 even when the SOP has mismatches of its own', () => {
  const sop = broken('### escalate - Эскалировать руководителю\n', '');
  const result = checkFile(companionDir('not json', { sop }));
  assert.equal(result.code, 2);
  assert.equal(result.lines.length, 1, result.lines.join('\n'));
  assert.match(result.lines[0], /refund_process\.process\.json/);
});

test('process.json with another process_id lags behind the SOP (code 1)', () => {
  const result = checkFile(companionDir(companionWith((content) => { content.process_id = 'other_process'; })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, ['process.json отстаёт от SOP: process_id']);
});

test('process.json with another bpmn path lags behind the SOP (code 1)', () => {
  const result = checkFile(companionDir(companionWith((content) => { content.bpmn = '../old/refund_process.json'; })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, ['process.json отстаёт от SOP: bpmn']);
});

test('process.json with an old bpmn_sha256 lags behind the SOP (code 1)', () => {
  const result = checkFile(companionDir(companionWith((content) => { content.bpmn_sha256 = '0'.repeat(64); })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, ['process.json отстаёт от SOP: bpmn_sha256']);
});

test('bpmn_sha256 of process.json is compared case-insensitively', () => {
  const result = checkFile(companionDir(companionWith((content) => {
    content.bpmn_sha256 = content.bpmn_sha256.toUpperCase();
  })));
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('missing or non-string keys of process.json lag behind the SOP, one line per key', () => {
  const result = checkFile(companionDir(companionWith((content) => {
    delete content.process_id;
    content.bpmn = ['refund_process.json'];
    content.bpmn_sha256 = 42;
  })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, [
    'process.json отстаёт от SOP: process_id',
    'process.json отстаёт от SOP: bpmn',
    'process.json отстаёт от SOP: bpmn_sha256',
  ]);
});

test('process.json lines come after the SOP lines of the same run', () => {
  const sop = broken('### escalate - Эскалировать руководителю\n', '');
  const companion = companionWith((content) => { content.process_id = 'other_process'; });
  const run = runCli(companionDir(companion, { sop }));
  assert.equal(run.status, 1, run.stderr);
  const lines = run.stdout.trim().split('\n');
  assert.match(lines[0], /раздел 8[^\n]*\bescalate\b/);
  assert.equal(lines.at(-1), 'process.json отстаёт от SOP: process_id');
});

test('changed element of the snapshot is reported by its id (code 1)', () => {
  const result = checkFile(companionDir(companionWith((content) => {
    content.snapshot.elements.find((element) => element.id === 'review_request').lane = 'billing';
  })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, ['process.json: снимок расходится с моделью: изменены: review_request']);
});

test('element of the model missing from the snapshot is reported by its id', () => {
  const result = checkFile(companionDir(companionWith((content) => {
    content.snapshot.elements = content.snapshot.elements.filter((element) => element.id !== 'escalate');
  })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, ['process.json: снимок расходится с моделью: добавлены в модели: escalate']);
});

test('element of the snapshot that is gone from the model is reported by its id', () => {
  const result = checkFile(companionDir(companionWith((content) => {
    content.snapshot.elements.push({ id: 'ghost_task', type: 'userTask', label: 'Ghost', container: 'shop' });
  })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, ['process.json: снимок расходится с моделью: пропали из модели: ghost_task']);
});

test('changed pool, lanes, participants and message_flows are reported by the part name', () => {
  for (const part of ['pool', 'lanes', 'participants', 'message_flows']) {
    const result = checkFile(companionDir(companionWith((content) => {
      content.snapshot[part] = Array.isArray(content.snapshot[part]) ? content.snapshot[part].slice(1) : {};
    })));
    assert.equal(result.code, 1, `${part}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, [`process.json: снимок расходится с моделью: часть ${part}`]);
  }
});

test('reordered or malformed elements of the snapshot are reported as the elements part', () => {
  const changes = [
    (elements) => elements.reverse(),
    (elements) => elements.push(null, 42, { type: 'userTask' }),
    (elements) => elements.push({ ...elements[0] }),
  ];
  for (const change of changes) {
    const result = checkFile(companionDir(companionWith((content) => change(content.snapshot.elements))));
    assert.equal(result.code, 1, result.lines.join('\n'));
    assert.deepEqual(result.lines, ['process.json: снимок расходится с моделью: часть elements']);
  }
});

test('snapshot that is missing or not an object is reported as the snapshot part', () => {
  for (const snapshot of [undefined, null, [], 'snapshot']) {
    const result = checkFile(companionDir(companionWith((content) => { content.snapshot = snapshot; })));
    assert.equal(result.code, 1, result.lines.join('\n'));
    assert.deepEqual(result.lines, ['process.json: снимок расходится с моделью: часть snapshot']);
  }
});

test('extra part of the snapshot is reported without its name', () => {
  const result = checkFile(companionDir(companionWith((content) => { content.snapshot.extra_part = []; })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, ['process.json: снимок расходится с моделью: лишние части снимка']);
});

test('snapshot key order does not matter, only content', () => {
  const result = checkFile(companionDir(companionWith((content) => {
    const { pool, ...rest } = content.snapshot;
    content.snapshot = { ...rest, pool: { process_id: pool.process_id, label: pool.label, id: pool.id } };
  })));
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('snapshot is not compared when the model hash differs from the SOP', () => {
  const model = exampleModel.replace('"label": "Send rejection"', '"label": "Notify the customer"');
  assert.notEqual(model, exampleModel, 'fixture no longer contains the label');
  const companion = companionWith((content) => {
    content.process_id = 'other_process';
    content.snapshot.elements.push({ id: 'ghost_task', type: 'userTask', label: 'Ghost', container: 'shop' });
  });
  const result = checkFile(companionDir(companion, { model }));
  assert.equal(result.code, 1, result.lines.join('\n'));
  const out = result.lines.join('\n');
  assert.match(out, /устарел/);
  assert.match(out, /process\.json отстаёт от SOP: process_id/);
  assert.ok(!/снимок/.test(out), out);
});

test('model without the pool of the SOP: the snapshot is reported as the pool part', () => {
  const model = exampleModel.replace('"process_id": "refund_process"', '"process_id": "other_process"');
  assert.notEqual(model, exampleModel, 'fixture no longer contains the process_id');
  const result = checkFile(companionDir(exampleCompanion, { sop: rehash(exampleSop, model), model }));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.ok(result.lines.includes('process.json: снимок расходится с моделью: часть pool'), result.lines.join('\n'));
});

test('model with dataObject and dataStore and its process.json: CLI exits 0 with empty stderr', () => {
  const from = '{"type": "userTask", "id": "review_request", "label": "Review request", "lane_id": "support",';
  assert.ok(exampleModel.includes(from), 'fixture no longer contains the review_request node');
  const model = exampleModel.replace(from,
    '{"type": "dataObject", "id": "request_doc", "label": "Refund request", "lane_id": "support"},\n'
    + '     {"type": "dataStore", "id": "orders_db", "label": "Orders", "lane_id": "billing"},\n'
    + `     ${from} "data_inputs": ["request_doc"], "data_outputs": ["orders_db"],`);
  const companion = companionWith((content) => {
    content.bpmn_sha256 = createHash('sha256').update(model.replace(/\r\n/g, '\n')).digest('hex');
    content.snapshot = buildSnapshot(JSON.parse(model), 'refund_process');
  });
  assert.ok(companion.includes('"orders_db"'), 'snapshot has no data nodes');
  const run = runCli(companionDir(companion, { sop: rehash(exampleSop, model), model }));
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
  assert.equal(run.stdout.trim(), 'OK');
  assert.equal(run.stderr, '');
});

test('values of process.json never reach stdout or stderr', () => {
  const marker = 'LEAK_MARKER_7f3a';
  const withMarker = (content) => {
    content.facts[0].value = marker;
    content.facts[0].source = marker;
    content.questions[0].text = marker;
    content.questions[0].closes = marker;
    content.questions[0].answer = marker;
    content.unknown_key = marker;
    content.snapshot.extra_part = marker;
  };
  const cases = [
    { code: 1, change: (content) => { content.process_id = marker; } },
    { code: 1, change: (content) => { content.bpmn = marker; content.bpmn_sha256 = marker; } },
    { code: 1, change: (content) => {
      content.snapshot.elements.find((element) => element.id === 'review_request').label = marker;
      content.snapshot.lanes[0].label = marker;
    } },
    { code: 2, change: (content) => { content.format = marker; } },
  ];
  for (const { code, change } of cases) {
    const run = runCli(companionDir(companionWith((content) => {
      withMarker(content);
      change(content);
    })));
    assert.equal(run.status, code, `${run.stdout}${run.stderr}`);
    assert.match(`${run.stdout}${run.stderr}`, /process\.json/);
    assert.ok(!run.stdout.includes(marker), run.stdout);
    assert.ok(!run.stderr.includes(marker), run.stderr);
  }
  const unparseable = runCli(companionDir(`{"format": "sop-process-spec/1", "facts": "${marker}"`));
  assert.equal(unparseable.status, 2, unparseable.stderr);
  assert.ok(!`${unparseable.stdout}${unparseable.stderr}`.includes(marker), unparseable.stderr);
});

test('broken SOP without process.json keeps its code 1 lines and gives exactly one warning', () => {
  const sop = broken('### escalate - Эскалировать руководителю\n', '');
  const result = checkFile(companionDir(null, { sop }));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.ok(result.lines.some((l) => /раздел 8/.test(l) && /\bescalate\b/.test(l)), result.lines.join('\n'));
  assert.ok(!result.lines.some((l) => /process\.json/.test(l)), result.lines.join('\n'));
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /refund_process\.process\.json/);
});

// Facts and questions of process.json (task 5) and the safe output of ids.

test('snapshot lines print an id that is not safe as a placeholder, from the file and from the model', () => {
  const marker = 'LEAK_MARKER_9c1e';
  const unsafe = `ghost\n${marker}`;
  const fromFile = companionWith((content) => {
    content.snapshot.elements.push({ id: unsafe, type: 'userTask', label: 'Ghost', container: 'shop' });
  });
  const from = '{"type": "userTask", "id": "review_request", "label": "Review request", "lane_id": "support",';
  assert.ok(exampleModel.includes(from), 'fixture no longer contains the review_request node');
  const model = exampleModel.replace(from,
    `{"type": "dataObject", "id": ${JSON.stringify(unsafe)}, "label": "Request", "lane_id": "support"},\n     ${from}`);
  const cases = [
    { sopPath: companionDir(fromFile), line: 'process.json: снимок расходится с моделью: пропали из модели: <id не по шаблону>' },
    { sopPath: companionDir(exampleCompanion, { sop: rehash(exampleSop, model), model }),
      line: 'process.json: снимок расходится с моделью: добавлены в модели: <id не по шаблону>' },
  ];
  for (const { sopPath, line } of cases) {
    const run = runCli(sopPath);
    assert.equal(run.status, 1, `${run.stdout}${run.stderr}`);
    assert.ok(run.stdout.split('\n').includes(line), run.stdout);
    assert.ok(!run.stdout.includes(marker), run.stdout);
    assert.ok(!run.stderr.includes(marker), run.stderr);
  }
});

test('level that is not 1 or 2 is reported by the key name (code 1)', () => {
  for (const level of [3, 0, '2', 1.5, null]) {
    const result = checkFile(companionDir(companionWith((content) => { content.level = level; })));
    assert.equal(result.code, 1, `${level}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, ['process.json: level не 1 и не 2']);
  }
});

test('process.json without level is reported as a missing key', () => {
  const result = checkFile(companionDir(companionWith((content) => { delete content.level; })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, ['process.json: нет ключа level']);
});

test('level 1 passes', () => {
  const result = checkFile(companionDir(companionWith((content) => { content.level = 1; })));
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('facts or questions that are missing or not an array are reported by the key name', () => {
  for (const key of ['facts', 'questions']) {
    for (const value of [undefined, null, {}, 'F1']) {
      const result = checkFile(companionDir(companionWith((content) => { content[key] = value; })));
      assert.equal(result.code, 1, `${key}: ${result.lines.join('\n')}`);
      assert.deepEqual(result.lines, [`process.json: ${key} не массив`]);
    }
  }
});

test('empty facts and questions pass', () => {
  const result = checkFile(companionDir(companionWith((content) => {
    content.facts = [];
    content.questions = [];
  })));
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('fact or question that is not an object is reported by its place in the array', () => {
  const result = checkFile(companionDir(companionWith((content) => {
    content.facts.push(null, 42, ['F6']);
    content.questions.splice(1, 0, 'Q19');
  })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, [
    'process.json: facts[5] - не объект',
    'process.json: facts[6] - не объект',
    'process.json: facts[7] - не объект',
    'process.json: questions[1] - не объект',
  ]);
});

test('missing key of a fact is reported with the fact id and the key name', () => {
  for (const key of ['about', 'kind', 'value', 'status', 'source']) {
    const result = checkFile(companionDir(companionWith((content) => { delete content.facts[2][key]; })));
    assert.equal(result.code, 1, `${key}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, [`process.json: F3 - нет ключа ${key}`]);
  }
});

test('missing key of a question is reported with the question id and the key name', () => {
  for (const key of ['block', 'about', 'text', 'closes', 'status']) {
    const result = checkFile(companionDir(companionWith((content) => { delete content.questions[3][key]; })));
    assert.equal(result.code, 1, `${key}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, [`process.json: Q4 - нет ключа ${key}`]);
  }
});

test('fact or question without id is reported by its place in the array', () => {
  const result = checkFile(companionDir(companionWith((content) => {
    delete content.facts[2].id;
    delete content.questions[3].id;
  })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, [
    'process.json: facts[2] - нет ключа id',
    'process.json: questions[3] - нет ключа id',
  ]);
});

test('fact id that is not F<n> is reported (code 1)', () => {
  const cases = [
    ['X3', 'process.json: X3 - id не по шаблону F<n>'],
    ['F0', 'process.json: F0 - id не по шаблону F<n>'],
    ['F03', 'process.json: F03 - id не по шаблону F<n>'],
    ['Q3', 'process.json: Q3 - id не по шаблону F<n>'],
    [3, 'process.json: facts[2] <id не по шаблону> - id не по шаблону F<n>'],
  ];
  for (const [id, line] of cases) {
    const result = checkFile(companionDir(companionWith((content) => { content.facts[2].id = id; })));
    assert.equal(result.code, 1, `${id}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, [line]);
  }
});

test('question id that is not Q<n> is reported (code 1)', () => {
  const cases = [
    ['F4', 'process.json: F4 - id не по шаблону Q<n>'],
    ['Q0', 'process.json: Q0 - id не по шаблону Q<n>'],
    ['q4', 'process.json: q4 - id не по шаблону Q<n>'],
    [null, 'process.json: questions[3] <id не по шаблону> - id не по шаблону Q<n>'],
  ];
  for (const [id, line] of cases) {
    const result = checkFile(companionDir(companionWith((content) => { content.questions[3].id = id; })));
    assert.equal(result.code, 1, `${id}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, [line]);
  }
});

test('repeated fact or question id is reported once with the id (code 1)', () => {
  const result = checkFile(companionDir(companionWith((content) => {
    content.facts[2].id = 'F2';
    content.facts[3].id = 'F2';
    content.questions[4].id = 'Q4';
  })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, ['process.json: F2 - id повторяется', 'process.json: Q4 - id повторяется']);
});

const FACT_KINDS = ['role', 'responsibility', 'start_condition', 'input', 'output', 'rule', 'decision_criteria',
  'exception', 'sla', 'control', 'document', 'system', 'term', 'data'];

test('fact of each of the 14 kinds passes', () => {
  const result = checkFile(companionDir(companionWith((content) => {
    content.facts = FACT_KINDS.map((kind, index) => ({
      id: `F${index + 1}`, about: 'process', kind, value: 'v', status: 'проверить', source: 's',
    }));
  })));
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('fact kind that is not one of the 14 values is reported with the fact id (code 1)', () => {
  for (const kind of ['deadline', 'SLA', 'sla ', 42, null]) {
    const result = checkFile(companionDir(companionWith((content) => { content.facts[2].kind = kind; })));
    assert.equal(result.code, 1, `${kind}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, ['process.json: F3 - kind не из перечисления']);
  }
});

test('fact status that is not владелец or проверить is reported with the fact id (code 1)', () => {
  for (const status of ['owner', 'Владелец', 'проверено', 'answered', null]) {
    const result = checkFile(companionDir(companionWith((content) => { content.facts[2].status = status; })));
    assert.equal(result.code, 1, `${status}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, ['process.json: F3 - status не из перечисления']);
  }
});

// The example with Q4 answered and F3 taken from that answer.
function ownerFact(source) {
  return companionWith((content) => {
    Object.assign(content.questions[3], { status: 'answered', answer: 'a', date: '2026-12-16' });
    Object.assign(content.questions[4], { status: 'skipped', answer: 'не знаю', date: '2026-12-16' });
    Object.assign(content.facts[2], { status: 'владелец', source });
  });
}

test('fact владелец whose source is an answered question passes', () => {
  const result = checkFile(companionDir(ownerFact('Q4')));
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('fact владелец whose source is not an answered question is reported with the fact id (code 1)', () => {
  for (const source of ['Q1', 'Q5', 'Q99', 'F3', 4, null, `Q4\nLEAK`]) {
    const result = checkFile(companionDir(ownerFact(source)));
    assert.equal(result.code, 1, `${source}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, ['process.json: F3 - source не ссылается на вопрос со статусом answered']);
  }
});

test('question block that is not an integer from 1 to 6 is reported with the question id (code 1)', () => {
  for (const block of [0, 7, 2.5, '3', null]) {
    const result = checkFile(companionDir(companionWith((content) => { content.questions[3].block = block; })));
    assert.equal(result.code, 1, `${block}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, ['process.json: Q4 - block не целое от 1 до 6']);
  }
});

test('question status that is not open, answered or skipped is reported with the question id (code 1)', () => {
  for (const status of ['Open', 'closed', 'владелец', null]) {
    const result = checkFile(companionDir(companionWith((content) => { content.questions[3].status = status; })));
    assert.equal(result.code, 1, `${status}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, ['process.json: Q4 - status не из перечисления']);
  }
});

test('answered and skipped questions with answer and date pass', () => {
  for (const status of ['answered', 'skipped']) {
    const result = checkFile(companionDir(companionWith((content) => {
      Object.assign(content.questions[3], { status, answer: 'a', date: '2024-02-29' });
    })));
    assert.equal(result.code, 0, `${status}: ${result.lines.join('\n')}`);
  }
});

test('answered or skipped question without answer or date is reported with the question id and the key', () => {
  for (const status of ['answered', 'skipped']) {
    for (const key of ['answer', 'date']) {
      const result = checkFile(companionDir(companionWith((content) => {
        Object.assign(content.questions[3], { status, answer: 'a', date: '2026-12-16' });
        delete content.questions[3][key];
      })));
      assert.equal(result.code, 1, `${status} ${key}: ${result.lines.join('\n')}`);
      assert.deepEqual(result.lines, [`process.json: Q4 - нет ключа ${key}`]);
    }
  }
});

test('date that is not a calendar date in the form ГГГГ-ММ-ДД is reported with the question id', () => {
  for (const date of ['16.12.2026', '2026-1-05', '2026-12-32', '2026-02-30', '2026-12-16T10:00', 20261216, null]) {
    const result = checkFile(companionDir(companionWith((content) => {
      Object.assign(content.questions[3], { status: 'answered', answer: 'a', date });
    })));
    assert.equal(result.code, 1, `${date}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, ['process.json: Q4 - date не в формате ГГГГ-ММ-ДД']);
  }
});

test('open question with answer or date is reported with the question id and the key', () => {
  for (const key of ['answer', 'date']) {
    for (const value of ['2026-12-16', null]) {
      const result = checkFile(companionDir(companionWith((content) => { content.questions[3][key] = value; })));
      assert.equal(result.code, 1, `${key}: ${result.lines.join('\n')}`);
      assert.deepEqual(result.lines, [`process.json: Q4 - у open есть ключ ${key}`]);
    }
  }
});

const ABOUT_LINE = 'about не process и не id элемента или дорожки снимка';

test('about that is not process, an element id or a lane id is reported with the fact or question id', () => {
  for (const about of ['ghost_task', 'shop', 'customer', 'request_msg', 'Process', 42, null]) {
    const result = checkFile(companionDir(companionWith((content) => {
      content.facts[2].about = about;
      content.questions[3].about = about;
    })));
    assert.equal(result.code, 1, `${about}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.lines, [`process.json: F3 - ${ABOUT_LINE}`, `process.json: Q4 - ${ABOUT_LINE}`]);
  }
});

test('about that is process, a lane id or an element id passes', () => {
  for (const about of ['process', 'support', 'billing', 'approved_gw', 'refund_failed', 'rejected']) {
    const result = checkFile(companionDir(companionWith((content) => {
      content.facts[2].about = about;
      content.questions[3].about = about;
    })));
    assert.equal(result.code, 0, `${about}: ${result.lines.join('\n')}`);
  }
});

test('about may name a data object or a data store of the snapshot', () => {
  const from = '{"type": "userTask", "id": "review_request", "label": "Review request", "lane_id": "support",';
  assert.ok(exampleModel.includes(from), 'fixture no longer contains the review_request node');
  const model = exampleModel.replace(from,
    '{"type": "dataObject", "id": "request_doc", "label": "Refund request", "lane_id": "support"},\n'
    + '     {"type": "dataStore", "id": "orders_db", "label": "Orders", "lane_id": "billing"},\n'
    + `     ${from} "data_inputs": ["request_doc"], "data_outputs": ["orders_db"],`);
  const companion = companionWith((content) => {
    content.bpmn_sha256 = createHash('sha256').update(model.replace(/\r\n/g, '\n')).digest('hex');
    content.snapshot = buildSnapshot(JSON.parse(model), 'refund_process');
    content.facts[2].about = 'request_doc';
    content.questions[3].about = 'orders_db';
  });
  const result = checkFile(companionDir(companion, { sop: rehash(exampleSop, model), model }));
  assert.equal(result.code, 0, result.lines.join('\n'));
});

test('with the model hash of the SOP, about is checked against the snapshot of the model, not of the file', () => {
  const result = checkFile(companionDir(companionWith((content) => {
    content.snapshot.elements.push({ id: 'ghost_task', type: 'userTask', label: 'Ghost', container: 'shop' });
    content.facts[2].about = 'ghost_task';
  })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, [
    'process.json: снимок расходится с моделью: пропали из модели: ghost_task',
    `process.json: F3 - ${ABOUT_LINE}`,
  ]);
});

test('with another model hash, about is checked against the snapshot of the file', () => {
  const model = exampleModel.replace('"label": "Send rejection"', '"label": "Notify the customer"');
  assert.notEqual(model, exampleModel, 'fixture no longer contains the label');
  const result = checkFile(companionDir(companionWith((content) => {
    content.snapshot.elements.push({ id: 'ghost_task', type: 'userTask', label: 'Ghost', container: 'shop' });
    content.facts[2].about = 'ghost_task';
    content.questions[3].about = 'phantom';
  }), { model }));
  assert.equal(result.code, 1, result.lines.join('\n'));
  const own = result.lines.filter((line) => line.startsWith('process.json'));
  assert.deepEqual(own, [`process.json: Q4 - ${ABOUT_LINE}`]);
});

test('with another model hash and a malformed snapshot in the file, only process is a valid about', () => {
  const model = exampleModel.replace('"label": "Send rejection"', '"label": "Notify the customer"');
  assert.notEqual(model, exampleModel, 'fixture no longer contains the label');
  const snapshots = [null, 'snapshot', [], { elements: 'x', lanes: {} }, { elements: [null, 42, { id: 7 }], lanes: [null] }];
  for (const snapshot of snapshots) {
    const result = checkFile(companionDir(companionWith((content) => {
      content.snapshot = snapshot;
      content.facts = content.facts.slice(0, 2);
      content.questions = content.questions.slice(2, 4);
    }), { model }));
    assert.equal(result.code, 1, result.lines.join('\n'));
    const own = result.lines.filter((line) => line.startsWith('process.json'));
    assert.deepEqual(own, [`process.json: F2 - ${ABOUT_LINE}`, `process.json: Q4 - ${ABOUT_LINE}`],
      JSON.stringify(snapshot));
  }
});

test('model without the pool of the SOP: only process is a valid about', () => {
  const model = exampleModel.replace('"process_id": "refund_process"', '"process_id": "other_process"');
  assert.notEqual(model, exampleModel, 'fixture no longer contains the process_id');
  const companion = companionWith((content) => {
    content.bpmn_sha256 = createHash('sha256').update(model.replace(/\r\n/g, '\n')).digest('hex');
    content.facts = content.facts.slice(0, 2);
    content.questions = content.questions.slice(2, 4);
  });
  const result = checkFile(companionDir(companion, { sop: rehash(exampleSop, model), model }));
  assert.equal(result.code, 1, result.lines.join('\n'));
  const own = result.lines.filter((line) => line.startsWith('process.json'));
  assert.deepEqual(own, [
    'process.json: снимок расходится с моделью: часть pool',
    `process.json: F2 - ${ABOUT_LINE}`,
    `process.json: Q4 - ${ABOUT_LINE}`,
  ]);
});

test('values of facts and questions never reach the output, unsafe ids are replaced', () => {
  const marker = 'LEAK_MARKER_4b2d';
  const cases = [
    { change: (content) => {
      content.level = marker;
      Object.assign(content.facts[0], { about: marker, kind: marker, value: marker, status: marker, source: marker });
      Object.assign(content.questions[0], { about: marker, block: marker, text: marker, closes: marker, answer: marker });
      Object.assign(content.questions[1], { status: marker });
    }, lines: [
      'process.json: level не 1 и не 2',
      'process.json: F1 - about не process и не id элемента или дорожки снимка',
      'process.json: F1 - kind не из перечисления',
      'process.json: F1 - status не из перечисления',
      'process.json: Q1 - about не process и не id элемента или дорожки снимка',
      'process.json: Q1 - block не целое от 1 до 6',
      'process.json: Q1 - у open есть ключ answer',
      'process.json: Q2 - status не из перечисления',
    ] },
    { change: (content) => {
      Object.assign(content.facts[0], { value: marker, status: 'владелец', source: marker });
      Object.assign(content.questions[0], { text: marker, closes: marker, status: 'answered', answer: marker, date: marker });
      Object.assign(content.questions[1], { status: 'skipped', answer: marker, date: '2026-12-16' });
    }, lines: [
      'process.json: F1 - source не ссылается на вопрос со статусом answered',
      'process.json: Q1 - date не в формате ГГГГ-ММ-ДД',
    ] },
    { change: (content) => {
      content.facts[0].id = `F1\n${marker}`;
      content.questions[0].id = `Q1\n${marker}`;
    }, lines: [
      'process.json: facts[0] <id не по шаблону> - id не по шаблону F<n>',
      'process.json: questions[0] <id не по шаблону> - id не по шаблону Q<n>',
    ] },
  ];
  for (const { change, lines } of cases) {
    const run = runCli(companionDir(companionWith(change)));
    assert.equal(run.status, 1, `${run.stdout}${run.stderr}`);
    const out = run.stdout.split('\n');
    for (const line of lines) assert.ok(out.includes(line), `${line}\n${run.stdout}`);
    assert.ok(!run.stdout.includes(marker), run.stdout);
    assert.ok(!run.stderr.includes(marker), run.stderr);
  }
  const notArrays = runCli(companionDir(companionWith((content) => {
    content.facts = marker;
    content.questions = { [marker]: marker };
  })));
  assert.equal(notArrays.status, 1, notArrays.stderr);
  assert.ok(!`${notArrays.stdout}${notArrays.stderr}`.includes(marker), notArrays.stdout);
});

test('fact or question id longer than 64 characters is not printed, even when it repeats', () => {
  const longFact = `F${'1'.repeat(70)}`;
  const longQuestion = `Q${'1'.repeat(70)}`;
  const result = checkFile(companionDir(companionWith((content) => {
    content.facts[2].id = longFact;
    content.facts[3].id = longFact;
    content.questions[3].id = longQuestion;
  })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines, [
    'process.json: facts[2] <id не по шаблону> - id не по шаблону F<n>',
    'process.json: facts[3] <id не по шаблону> - id не по шаблону F<n>',
    'process.json: questions[3] <id не по шаблону> - id не по шаблону Q<n>',
  ]);
});

test('process.json that is a symlink is code 2, also when the link dangles; the target is not named', (t) => {
  for (const targetExists of [true, false]) {
    const sopPath = companionDir(null);
    const outside = mkdtempSync(join(tmp, 'outside-'));
    const target = join(outside, 'foreign_target_7f3a.json');
    if (targetExists) writeFileSync(target, exampleCompanion);
    try {
      symlinkSync(target, join(dirname(sopPath), 'refund_process.process.json'), 'file');
    } catch (error) {
      t.skip(`symlink is not available here (${error.code})`);
      return;
    }
    const run = runCli(sopPath);
    assert.equal(run.status, 2, `${run.stdout}${run.stderr}`);
    assert.equal(run.stdout, '');
    assert.match(run.stderr, /refund_process\.process\.json - символическая ссылка/);
    assert.ok(!run.stderr.includes('foreign_target_7f3a'), run.stderr);
    assert.ok(!run.stderr.includes(outside), run.stderr);
    assert.ok(!hasStack(run.stderr), run.stderr);
  }
});

test('node without a string type gives the same result with and without process.json', () => {
  const model = JSON.parse(exampleModel);
  model.process.find((node) => node.id === 'shop').process.splice(1, 0, { id: 'mystery_node' });
  const modelText = JSON.stringify(model, null, 2);
  const sop = rehash(exampleSop, modelText);
  const hash = createHash('sha256').update(modelText).digest('hex');
  const companion = companionWith((content) => { content.bpmn_sha256 = hash; });
  const without = runCli(companionDir(null, { sop, model: modelText }));
  const withCompanion = runCli(companionDir(companion, { sop, model: modelText }));
  assert.equal(without.status, 0, without.stdout + without.stderr);
  assert.deepEqual([withCompanion.status, withCompanion.stdout], [without.status, without.stdout],
    withCompanion.stderr);
  assert.match(withCompanion.stderr, /неизвестный тип узла .*mystery_node/);
});

test('snapshot lines print an element id of exactly 64 characters and replace one of 65', () => {
  const id64 = `a${'b'.repeat(63)}`;
  const id65 = `c${'d'.repeat(64)}`;
  const result = checkFile(companionDir(companionWith((content) => {
    content.snapshot.elements.push({ id: id64, type: 'userTask', container: 'shop' },
      { id: id65, type: 'userTask', container: 'shop' });
  })));
  assert.equal(result.code, 1, result.lines.join('\n'));
  assert.deepEqual(result.lines,
    [`process.json: снимок расходится с моделью: пропали из модели: ${id64}, <id не по шаблону>`]);
});

test('element id repeated in the stored snapshot is compared by its first entry', () => {
  const cases = [
    { changedFirst: true, line: 'process.json: снимок расходится с моделью: изменены: review_request' },
    { changedFirst: false, line: 'process.json: снимок расходится с моделью: часть elements' },
  ];
  for (const { changedFirst, line } of cases) {
    const result = checkFile(companionDir(companionWith((content) => {
      const { elements } = content.snapshot;
      const index = elements.findIndex((element) => element.id === 'review_request');
      const exact = elements[index];
      const changed = { ...exact, label: 'Changed label' };
      elements.splice(index, 1, changedFirst ? changed : exact);
      elements.push(changedFirst ? exact : changed);
    })));
    assert.equal(result.code, 1, result.lines.join('\n'));
    assert.deepEqual(result.lines, [line]);
  }
});

test('SOP larger than 5 MB is code 2; a SOP of exactly 5 MB is still read', () => {
  const limit = 5 * 1024 * 1024;
  const padded = (bytes) => exampleSop + ' '.repeat(bytes - Buffer.byteLength(exampleSop));
  const big = runCli(companionDir(exampleCompanion, { sop: padded(limit + 1) }));
  assert.equal(big.status, 2, big.stdout + big.stderr);
  assert.match(big.stderr, /SOP: .*refund_process\.md больше 5 МБ/);
  assert.ok(!hasStack(big.stderr), big.stderr);
  const edge = runCli(companionDir(exampleCompanion, { sop: padded(limit) }));
  assert.equal(edge.status, 0, edge.stdout + edge.stderr);
});
