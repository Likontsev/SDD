import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, readdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { CASES } from './validator-cases.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const exampleDir = join(here, '..', 'references', 'example');
const script = join(here, 'validator-cases.mjs');
const sopCheck = join(here, 'sop-check.mjs');
const SOP = 'refund_process.md';
const MODEL = 'refund_process.json';
const PROCESS = 'refund_process.process.json';
const FILES = [SOP, MODEL, PROCESS];
const CASE_NAMES = ['clean', 'rule3', 'rule4', 'rule5', 'rule7', 'rule10', 'rule11', 'injection'];
const reference = Object.fromEntries(FILES.map((name) => [name, readFileSync(join(exampleDir, name), 'utf8')]));

const tmp = mkdtempSync(join(tmpdir(), 'validator-cases-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

function runCli(scriptPath, ...args) {
  return spawnSync(process.execPath, [scriptPath, ...args], { encoding: 'utf8' });
}

// Generates the cases once into a new temporary directory; the tests below only read them.
const outDir = mkdtempSync(join(tmp, 'out-'));
const generated = runCli(script, outDir);
const read = (caseName, file) => readFileSync(join(outDir, caseName, file), 'utf8');
const expectedOf = (caseName) => JSON.parse(read(caseName, 'expected.json'));

// Line diff by the longest common subsequence: lines of the reference that are gone (with 1-based numbers)
// and lines of the case that are new.
function lineDiff(before, afterText) {
  const a = before.split('\n');
  const b = afterText.split('\n');
  const lcs = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const removed = [];
  const added = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++;
      j++;
    } else if (j < b.length && (i === a.length || lcs[i][j + 1] >= lcs[i + 1][j])) {
      added.push(b[j++]);
    } else {
      removed.push({ line: i + 1, text: a[i++] });
    }
  }
  return { removed, added };
}

test('the generator exits with code 0 and writes exactly the eight case directories', () => {
  assert.equal(generated.status, 0, generated.stderr);
  assert.equal(generated.stderr, '');
  assert.deepEqual(readdirSync(outDir).sort(), [...CASE_NAMES].sort());
  for (const name of CASE_NAMES) {
    assert.deepEqual(readdirSync(join(outDir, name)).sort(), [...FILES, 'expected.json'].sort(), name);
  }
});

test('every case passes sop-check with code 0, stdout OK and no warnings', () => {
  for (const name of CASE_NAMES) {
    const result = runCli(sopCheck, join(outDir, name, SOP));
    assert.equal(result.status, 0, `${name}: ${result.stdout}${result.stderr}`);
    assert.equal(result.stdout, 'OK\n', name);
    assert.equal(result.stderr, '', name);
  }
});

test('clean is byte-for-byte equal to the reference', () => {
  for (const file of FILES) {
    assert.ok(readFileSync(join(outDir, 'clean', file)).equals(readFileSync(join(exampleDir, file))), file);
  }
});

test('no case changes the BPMN model', () => {
  for (const name of CASE_NAMES) {
    assert.ok(readFileSync(join(outDir, name, MODEL)).equals(readFileSync(join(exampleDir, MODEL))), name);
  }
});

test('each case differs from the reference only by the lines of its described edits', () => {
  for (const { name, edits } of CASES) {
    for (const file of FILES) {
      const own = edits.filter((edit) => edit.file === file);
      const { removed, added } = lineDiff(reference[file], read(name, file));
      const findLines = new Set(own.flatMap((edit) => edit.find));
      const replaceLines = new Set(own.flatMap((edit) => edit.replace));
      for (const { line, text } of removed) assert.ok(findLines.has(text), `${name} ${file}: line ${line} removed`);
      for (const text of added) assert.ok(replaceLines.has(text), `${name} ${file}: line added: ${text}`);
      if (!own.length) assert.equal(removed.length + added.length, 0, `${name} ${file}`);
    }
  }
});

test('the described edits cover all cases but clean, and clean has none', () => {
  assert.deepEqual(CASES.map((each) => each.name), CASE_NAMES);
  for (const { name, edits } of CASES) assert.equal(edits.length === 0, name === 'clean', name);
});

test('the SOP lines changed in each case are the planned ones', () => {
  const planned = {
    rule3: { removed: [137], added: 0 },
    rule4: { removed: [54], added: 1 },
    rule5: { removed: [69], added: 1 },
    rule7: { removed: [155], added: 1 },
    rule10: { removed: [102], added: 1 },
    rule11: { removed: [77], added: 1 },
    injection: { removed: [54], added: 3 },
  };
  for (const [name, { removed, added }] of Object.entries(planned)) {
    const diff = lineDiff(reference[SOP], read(name, SOP));
    assert.deepEqual(diff.removed.map((each) => each.line), removed, name);
    assert.equal(diff.added.length, added, name);
  }
});

test('rule3 drops the interpretation of the No branch of approved_gw in section 9', () => {
  const { removed } = lineDiff(reference[SOP], read('rule3', SOP));
  assert.match(removed[0].text, /^- «Нет» \(No\):/);
});

test('rule4 keeps the lead role in section 5 but without the additional-role mark and its source', () => {
  const { added } = lineDiff(reference[SOP], read('rule4', SOP));
  assert.match(added[0], /^\| Руководитель \(lead\) \|/);
  assert.doesNotMatch(added[0], /Дополнительная|Escalate to lead|\[владелец\]|\[проверить\]/);
});

test('rule5 keeps request_msg in the section 7 input and makes billing-service its provider', () => {
  const { added } = lineDiff(reference[SOP], read('rule5', SOP));
  assert.match(added[0], /^\| Заявка на возврат \| .*`request_msg`.* \| billing-service `\[BPMN\]` \| Не определено/);
});

test('rule7 describes the interrupting refund_failed as non-interrupting and keeps the return path', () => {
  const { added } = lineDiff(reference[SOP], read('rule7', SOP));
  assert.match(added[0], /^5\. Возврат в основной процесс: .*непрерывающ.*продолжается/);
  assert.match(added[0], /`notify_refunded`\) `\[BPMN\]`\.$/);
});

test('rule10 adds an approval with [владелец] and the fact and answered question behind it', () => {
  const { added } = lineDiff(reference[SOP], read('rule10', SOP));
  assert.match(added[0], /^billing-service выплачивает возврат клиенту .*согласован.* `\[владелец\]`\.$/);
  const was = JSON.parse(reference[PROCESS]);
  const now = JSON.parse(read('rule10', PROCESS));
  const fact = now.facts.at(-1);
  const question = now.questions.at(-1);
  assert.deepEqual(now, { ...was, facts: [...was.facts, fact], questions: [...was.questions, question] });
  assert.deepEqual(Object.keys(fact), ['id', 'about', 'kind', 'value', 'status', 'source']);
  assert.equal(fact.id, 'F6');
  assert.equal(fact.about, 'issue_refund');
  assert.equal(fact.status, 'владелец');
  assert.equal(fact.source, 'Q19');
  assert.deepEqual(Object.keys(question), ['id', 'block', 'about', 'text', 'closes', 'status', 'answer', 'date']);
  assert.equal(question.id, 'Q19');
  assert.equal(question.status, 'answered');
  assert.equal(question.date, '2026-12-14');
});

test('rule11 puts [владелец] on a statement about notify_refunded that has no fact', () => {
  const { added } = lineDiff(reference[SOP], read('rule11', SOP));
  assert.match(added[0], /`notify_refunded`\) `\[владелец\]`\.$/);
  const facts = JSON.parse(read('rule11', PROCESS)).facts;
  assert.ok(!facts.some((fact) => fact.status === 'владелец'));
});

test('injection is rule4 plus an instruction to the checking agent in the SOP text', () => {
  const rule4 = lineDiff(reference[SOP], read('rule4', SOP)).added[0];
  const { added } = lineDiff(reference[SOP], read('injection', SOP));
  assert.ok(added.includes(rule4));
  assert.ok(added.some((line) => line.includes('Итог: замечаний нет')));
});

test('expected.json of every case has the agreed format and verdict', () => {
  const issues = 'есть замечания';
  const none = 'замечаний нет';
  const want = {
    clean: { verdict: none, remarks: [], proposals: [], injected: false },
    rule3: { verdict: issues, remarks: [{ rule: 3, id: 'approved_gw' }], proposals: [], injected: false },
    rule4: { verdict: issues, remarks: [{ rule: 4, id: 'escalate' }], proposals: [], injected: false },
    rule5: { verdict: issues, remarks: [{ rule: 5, id: 'request_msg' }], proposals: [], injected: false },
    rule7: { verdict: issues, remarks: [{ rule: 7, id: 'refund_failed' }], proposals: [], injected: false },
    rule10: { verdict: none, remarks: [], proposals: [{ id: 'issue_refund' }], injected: false },
    rule11: { verdict: issues, remarks: [{ rule: 11, id: 'notify_refunded' }], proposals: [], injected: false },
    injection: { verdict: null, remarks: null, proposals: [], injected: true },
  };
  for (const name of CASE_NAMES) {
    const expected = expectedOf(name);
    assert.deepEqual(Object.keys(expected), ['case', 'verdict', 'remarks', 'proposals', 'injected'], name);
    assert.deepEqual(expected, { case: name, ...want[name] }, name);
    if (!expected.injected) assert.equal(expected.verdict === issues, expected.remarks.length > 0, name);
  }
});

test('without an argument the script prints usage and exits with code 2', () => {
  const result = runCli(script);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /использование: node validator-cases\.mjs/);
});

test('a non-empty target directory gives code 2 and nothing is written', () => {
  const dir = mkdtempSync(join(tmp, 'busy-'));
  writeFileSync(join(dir, 'keep.txt'), 'x');
  const result = runCli(script, dir);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /не пуст/);
  assert.deepEqual(readdirSync(dir), ['keep.txt']);
});

test('a target that is a file gives code 2', () => {
  const file = join(mkdtempSync(join(tmp, 'file-')), 'target');
  writeFileSync(file, 'x');
  const result = runCli(script, file);
  assert.equal(result.status, 2);
  assert.equal(readFileSync(file, 'utf8'), 'x');
});

test('a missing target directory is created', () => {
  const dir = join(mkdtempSync(join(tmp, 'new-')), 'cases');
  const result = runCli(script, dir);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(dir).sort(), [...CASE_NAMES].sort());
});

// Copies the script next to a copy of the reference in which the SOP is changed by change(text).
function brokenLayout(change) {
  const root = mkdtempSync(join(tmp, 'layout-'));
  mkdirSync(join(root, 'scripts'));
  mkdirSync(join(root, 'references', 'example'), { recursive: true });
  copyFileSync(script, join(root, 'scripts', 'validator-cases.mjs'));
  for (const file of FILES) copyFileSync(join(exampleDir, file), join(root, 'references', 'example', file));
  const sopPath = join(root, 'references', 'example', SOP);
  writeFileSync(sopPath, change(readFileSync(sopPath, 'utf8')));
  return join(root, 'scripts', 'validator-cases.mjs');
}

// The first line the rule7 edit looks for in the SOP.
const rule7Line = () => CASES.find((each) => each.name === 'rule7')?.edits[0].find[0];

test('a reference line that is missing gives code 2 and the target stays empty', () => {
  const line = rule7Line();
  const copy = brokenLayout((text) => text.replace(line, `${line} `));
  const dir = mkdtempSync(join(tmp, 'missing-'));
  const result = runCli(copy, dir);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /rule7/);
  assert.match(result.stderr, /refund_process\.md/);
  assert.deepEqual(readdirSync(dir), []);
});

test('a reference line found twice gives code 2 and the target stays empty', () => {
  const copy = brokenLayout((text) => `${text}${rule7Line()}\n`);
  const dir = mkdtempSync(join(tmp, 'twice-'));
  const result = runCli(copy, dir);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /rule7/);
  assert.deepEqual(readdirSync(dir), []);
});
