#!/usr/bin/env node
// process-snapshot: writes the snapshot of the BPMN model next to a SOP as <name>.process.json.
// Usage: node process-snapshot.mjs <path to SOP.md>
// Exit codes: 0 - file written, 1 - model hash differs from bpmn_sha256 of the SOP (nothing written),
// 2 - SOP, front matter, model or existing process.json cannot be read (nothing written).
// Messages name the paths given on the command line and key names, never values from the files.
// Format contract: skills/SOP/references/process-spec.md.
import { writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import {
  buildSnapshot, parseSop, frontMatterProblem, readRegularFile, sha256, MAX_MODEL_BYTES,
} from './sop-check.mjs';

// Canonical order of the top-level keys; unknown keys follow in their original order.
const KEY_ORDER = ['format', 'process_id', 'bpmn', 'bpmn_sha256', 'level', 'snapshot', 'facts', 'questions'];
const MODEL = '(ключ bpmn в front matter)';

// The process.json path comes from the SOP path only, never from file content.
function processJsonPath(sopPath) {
  return sopPath.endsWith('.md') ? `${sopPath.slice(0, -'.md'.length)}.process.json` : `${sopPath}.process.json`;
}

// frontMatterProblem quotes the bpmn value, so its rules are reused and the message names keys only.
function frontMatterMessage(sop) {
  const problem = frontMatterProblem(sop);
  if (!problem || !sop) return problem;
  const absent = ['process_id', 'bpmn', 'bpmn_sha256'].filter((key) => !sop.meta[key]);
  if (absent.length) return problem;
  return 'ключ bpmn в front matter должен быть относительным путём к файлу .json';
}

// Parses JSON text, a leading BOM allowed. Returns { value } or null without throwing.
// The parser message quotes the file content, so it is never printed.
function parseJson(text) {
  try {
    return { value: JSON.parse(text.replace(/^\uFEFF/, '')) };
  } catch {
    return null;
  }
}

// Puts the script's keys over the existing content and orders all keys canonically.
// Entries and Object.fromEntries keep a "__proto__" key of the file as a plain key.
function canonical(existing, written) {
  const merged = new Map([...Object.entries(existing), ...Object.entries(written)]);
  const known = KEY_ORDER.filter((key) => merged.has(key));
  const unknown = [...merged.keys()].filter((key) => !KEY_ORDER.includes(key));
  return Object.fromEntries([...known, ...unknown].map((key) => [key, merged.get(key)]));
}

// Returns { code, lines }: on code 0 the only line is the path of the written file.
function writeSnapshot(sopPath) {
  const fail = (message) => ({ code: 2, lines: [message] });
  if (!existsSync(sopPath)) return fail(`нет файла SOP: ${sopPath}`);
  const sopFile = readRegularFile(sopPath);
  if (sopFile.problem) return fail(`SOP: ${sopFile.problem}`);
  const sop = parseSop(sopFile.text);
  const problem = frontMatterMessage(sop);
  if (problem) return fail(`${sopPath}: ${problem}`);
  const { process_id: processId, bpmn, bpmn_sha256: bpmnSha256 } = sop.meta;

  const modelPath = resolve(dirname(sopPath), bpmn);
  if (!existsSync(modelPath)) return fail(`${sopPath}: нет файла модели ${MODEL}`);
  const modelFile = readRegularFile(modelPath, MAX_MODEL_BYTES);
  if (modelFile.problem) return fail(`${sopPath}: ${modelFile.problem.split(modelPath).join('модель')} ${MODEL}`);
  const model = parseJson(modelFile.text);
  if (!model) return fail(`${sopPath}: модель не разбирается как JSON ${MODEL}`);
  if (!model.value || typeof model.value !== 'object' || !Array.isArray(model.value.process)) {
    return fail(`${sopPath}: в модели нет массива process: ожидается объект вида {"process": [...]}`);
  }
  if (sha256(modelFile.text) !== bpmnSha256.toLowerCase()) {
    return { code: 1, lines: [
      `${sopPath}: bpmn_sha256 в front matter не совпадает с моделью, process.json не обновлён`,
    ] };
  }
  const snapshot = buildSnapshot(model.value, processId);
  if (!snapshot) return fail(`${sopPath}: в модели нет пула с process_id из front matter`);

  const path = processJsonPath(sopPath);
  let existing = { facts: [], questions: [] };
  if (existsSync(path)) {
    const file = readRegularFile(path, MAX_MODEL_BYTES);
    if (file.problem) return fail(`${file.problem}, файл не перезаписан`);
    const parsed = parseJson(file.text);
    if (!parsed) return fail(`${path} не разбирается как JSON, файл не перезаписан`);
    if (!parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) {
      return fail(`${path}: ожидается объект JSON, файл не перезаписан`);
    }
    existing = parsed.value;
  }
  const content = canonical(existing, { process_id: processId, bpmn, bpmn_sha256: bpmnSha256, snapshot });
  writeFileSync(path, `${JSON.stringify(content, null, 2)}\n`);
  return { code: 0, lines: [path] };
}

const sopPath = process.argv[2];
let result;
try {
  result = sopPath
    ? writeSnapshot(sopPath)
    : { code: 2, lines: ['использование: node process-snapshot.mjs <путь к SOP.md>'] };
} catch (error) {
  // A model with an unexpected node structure ends up here. The stack is not useful to the reader.
  result = { code: 2, lines: [`${sopPath}: SOP или модель не читаются (${error.name})`] };
}
if (result.code === 0) console.log(result.lines.join('\n'));
else console.error(result.lines.join('\n'));
process.exitCode = result.code;
