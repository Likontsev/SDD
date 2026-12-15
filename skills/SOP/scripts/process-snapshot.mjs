#!/usr/bin/env node
// process-snapshot: writes the snapshot of the BPMN model next to a SOP as <name>.process.json.
// Usage: node process-snapshot.mjs <path to SOP.md>
// Exit codes: 0 - file written, 1 - model hash differs from bpmn_sha256 of the SOP (nothing written),
// 2 - SOP, front matter, model or existing process.json cannot be read (each limited to 5 MB),
// process.json is a symlink or cannot be written (nothing written).
// Messages name the paths given on the command line and key names, never values from the files.
// Format contract: skills/SOP/references/process-spec.md.
import { writeFileSync, existsSync, openSync, closeSync, renameSync, unlinkSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  buildSnapshot, parseSop, frontMatterProblem, readRegularFile, sha256, processJsonPath, isSymlink,
  MAX_MODEL_BYTES, REQUIRED_KEYS, PROCESS_FORMAT,
} from './sop-check.mjs';

// Canonical order of the top-level keys; unknown keys follow in their original order.
const KEY_ORDER = ['format', 'process_id', 'bpmn', 'bpmn_sha256', 'level', 'snapshot', 'facts', 'questions'];
const MODEL = '(ключ bpmn в front matter)';

// frontMatterProblem quotes the bpmn value, so its rules are reused and the message names keys only.
function frontMatterMessage(sop) {
  const problem = frontMatterProblem(sop);
  if (!problem || !sop) return problem;
  const absent = REQUIRED_KEYS.filter((key) => !sop.meta[key]);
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

// Writes text to a new temporary file in the same directory and renames it over path. A link that appears
// at path meanwhile is replaced, not written through. Returns null or the error code; the temporary file is removed.
function writeAtomically(path, text) {
  const temp = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  let created = false;
  try {
    // 'wx' fails if the name already exists, so a link planted at the temporary name is never written through.
    const fd = openSync(temp, 'wx');
    created = true;
    try {
      writeFileSync(fd, text);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
    return null;
  } catch (error) {
    if (created) {
      try {
        unlinkSync(temp);
      } catch {
        // Nothing more can be done: the write error below is the one to report.
      }
    }
    return error.code ?? 'ошибка записи';
  }
}

// Returns { code, lines }: on code 0 the only line is the path of the written file.
function writeSnapshot(sopPath) {
  const fail = (message) => ({ code: 2, lines: [message] });
  if (!existsSync(sopPath)) return fail(`нет файла SOP: ${sopPath}`);
  const sopFile = readRegularFile(sopPath, MAX_MODEL_BYTES);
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
  // A link could lead the write outside the SOP directory, so it is refused and its target is not named.
  if (isSymlink(path)) return fail(`${path} - символическая ссылка, файл не перезаписан`);
  // A new file gets the format version; an existing file keeps its own format or the lack of it.
  let existing = { format: PROCESS_FORMAT, facts: [], questions: [] };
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
  const writeError = writeAtomically(path, `${JSON.stringify(content, null, 2)}\n`);
  if (writeError) return fail(`не удалось записать ${path} (${writeError})`);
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
