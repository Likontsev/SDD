#!/usr/bin/env node
// sop-impact: what changed between the model snapshot stored in process.json and the current model,
// and which SOP sections, facts and questions the changes touch.
// Usage: node sop-impact.mjs <path to SOP.md> [--model <path to .json>] [--base <path to .json>]
// The model is the file of the bpmn key in the SOP front matter, or the file given with --model.
// With --base (only together with --model) the base model is also compared with the model as a whole, every pool
// included, and each node whose form differs gets a line "модель | <kind> | <id>" after the snapshot lines:
// изменён for its own fields, состав when only the set or order of its nested nodes changed.
// Exit codes: 0 - the snapshots are deep-equal and, with --base, the models too, "Изменений нет" in stdout;
// 1 - the report in stdout; 2 - the command line cannot be used, or the SOP, its front matter, process.json or its
// snapshot, the model or the base cannot be read (each limited to 5 MB), process.json or the base is a symlink,
// process.json is of another format or the model has no pool with the process_id of the SOP; the message in stderr.
// Model hashes are not compared: only the snapshots and, with --base, the node forms decide.
// Messages name the paths given on the command line, the process.json path derived from the SOP path, key names
// and ids, never values from the files.
// Contract: spec/SPEC-sop-sync.md, section "Скрипт `sop-impact`"; snapshot format: skills/SOP/references/process-spec.md.
// Report lines name ids, field and part names, types, section numbers, fact and question ids and statuses only:
// labels and texts of the model and process.json are untrusted data and never reach the output.
// Importing the module runs nothing: the CLI runs only when this file is the script node was started with.
import { realpathSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import {
  buildSnapshot, parseSop, frontMatterProblem, readRegularFile, processJsonPath, isSymlink, MAX_MODEL_BYTES, REQUIRED_KEYS,
  PROCESS_FORMAT, SAFE_ID, TASK_TYPES,
} from './sop-check.mjs';

// Ids reach the output only in the SAFE_ID form, as in sop-check; another id is replaced by its place in the array.

// SOP sections a change touches. Element kinds (task, gateway, boundary, start, end, data) apply to an added
// or removed element and to its label and type; the other keys are snapshot fields and parts.
export const SECTIONS = {
  task: [8, 12],
  lane: [5, 8, 12],
  previous: [8],
  container: [8],
  gateway: [8, 9],
  boundary: [10],
  timer: [10, 12],
  start: [6],
  end: [11],
  data_inputs: [7, 8],
  data_outputs: [8, 11],
  data: [7, 8],
  branches: [8, 9],
  event: [10],
  attached_to: [10],
  cancel_activity: [10],
  next: [10],
  pool: [1],
  lanes: [5],
  participants: [5],
  message_in: [7],
  message_out: [11],
};

// Sections a level 1 SOP does not have (sop-template.md, "Уровни документирования").
const NOT_ON_LEVEL_1 = new Set([3, 4, 6, 10, 12, 13, 14]);

// Drops the sections the documentation level has no place for. With nothing left the change is still
// reviewed in section 8, the operations of the process.
export function filterLevel(sections, level) {
  const kept = level === 1 ? sections.filter((section) => !NOT_ON_LEVEL_1.has(section)) : [...sections];
  return kept.length ? kept : [8];
}

// Keys of an element in snapshot order (process-spec.md, "Поля элемента"). Only these keys are compared and
// named: a stored snapshot is read from disk, and a key outside this list never reaches the output.
const ELEMENT_KEYS = ['id', 'type', 'label', 'lane', 'container', 'previous', 'event', 'branches', 'attached_to',
  'cancel_activity', 'timer', 'next', 'data_inputs', 'data_outputs'];
// The other parts of a snapshot: their keys in snapshot order and the type a report line names
// for an added or removed entry, which has no type of its own.
const PARTS = [
  { part: 'pool', keys: ['id', 'label', 'process_id'], type: 'pool' },
  { part: 'lanes', keys: ['id', 'label'], type: 'lane' },
  { part: 'participants', keys: ['id', 'label'], type: 'participant' },
  { part: 'message_flows', keys: ['id', 'source_ref', 'target_ref', 'label'], type: 'messageFlow' },
];

// Row of the section table for an element type; null for a type the table has no row for.
// A subprocess shares the row of a task; the TASK_TYPES of sop-check do not hold it.
function elementKind(type) {
  if (TASK_TYPES.has(type) || type === 'subProcess') return 'task';
  if (typeof type === 'string' && type.endsWith('Gateway')) return 'gateway';
  if (type === 'boundaryEvent') return 'boundary';
  if (type === 'startEvent') return 'start';
  if (type === 'endEvent') return 'end';
  if (type === 'dataObject' || type === 'dataStore') return 'data';
  return null;
}

const kindSections = (type) => SECTIONS[elementKind(type)] ?? [];
const sorted = (sections) => [...new Set(sections)].sort((a, b) => a - b);

// Entries of a snapshot part keyed by id. The pool is a part of one entry. Entries that are not objects or
// have no string id are skipped, a repeated id keeps its first entry: a stored snapshot may be malformed.
function entries(snapshot, part) {
  const value = snapshot !== null && typeof snapshot === 'object' ? snapshot[part] : undefined;
  const list = part === 'pool' ? [value] : Array.isArray(value) ? value : [];
  const map = new Map();
  list.forEach((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return;
    if (typeof entry.id === 'string' && !map.has(entry.id)) map.set(entry.id, { entry, index });
  });
  return map;
}

// Changes of one part: entries of the new snapshot (added and changed) in its order, then the removed ones
// in the order of the old snapshot. Values are compared regardless of key order (timer, branches).
function partChanges(was, now, keys, describe) {
  const changes = [];
  for (const [id, current] of now) {
    const previous = was.get(id);
    if (!previous) {
      changes.push(describe('добавлен', id, current));
      continue;
    }
    const fields = keys.filter((key) => !isDeepStrictEqual(previous.entry[key], current.entry[key]));
    if (fields.length) changes.push(describe('изменён', id, current, fields, previous));
  }
  for (const [id, previous] of was) if (!now.has(id)) changes.push(describe('удалён', id, previous));
  return changes;
}

// Ids that belong to the pool of a snapshot: the pool itself and its elements.
function ownIds(snapshot) {
  return new Set([...entries(snapshot, 'pool').keys(), ...entries(snapshot, 'elements').keys()]);
}

// Section of a message flow by direction: into the pool or one of its elements - 7, out of it - 11.
function flowSections(flow, own) {
  return [
    ...(own.has(flow.target_ref) ? SECTIONS.message_in : []),
    ...(own.has(flow.source_ref) ? SECTIONS.message_out : []),
  ];
}

// Compares two snapshots in the process-spec.md format. Returns changes in report order:
// { kind, id, type, sections } for an added or removed entry, { kind, id, fields, sections } for a changed one.
// Ids of pool, lanes, participants and message flows are prefixed with the part name.
// An entry whose id does not match the safe pattern also gets place, its position in the array.
export function diffSnapshots(before, after) {
  const placed = (change, part, id, index) => (SAFE_ID.test(id)
    ? change
    : { ...change, place: part === 'pool' ? 'pool' : `${part}[${index}]` });
  const changes = partChanges(entries(before, 'elements'), entries(after, 'elements'), ELEMENT_KEYS,
    (kind, id, current, fields, previous) => {
      if (!fields) {
        const type = current.entry.type;
        return placed({ kind, id, type, sections: sorted(kindSections(type)) }, 'elements', id, current.index);
      }
      const sections = fields.flatMap((field) => {
        if (field === 'label') return kindSections(current.entry.type);
        if (field === 'type') return [...kindSections(previous.entry.type), ...kindSections(current.entry.type)];
        return SECTIONS[field] ?? [];
      });
      return placed({ kind, id, fields, sections: sorted(sections) }, 'elements', id, current.index);
    });
  const ownBefore = ownIds(before);
  const ownAfter = ownIds(after);
  for (const { part, keys, type } of PARTS) {
    changes.push(...partChanges(entries(before, part), entries(after, part), keys,
      (kind, id, current, fields, previous) => {
        let sections = SECTIONS[part];
        if (part === 'message_flows') {
          sections = kind === 'удалён' ? flowSections(current.entry, ownBefore) : flowSections(current.entry, ownAfter);
          if (previous) sections = [...sections, ...flowSections(previous.entry, ownBefore)];
        }
        const change = fields
          ? { kind, id: `${part}:${id}`, fields, sections: sorted(sections) }
          : { kind, id: `${part}:${id}`, type, sections: sorted(sections) };
        return placed(change, part, id, current.index);
      }));
  }
  return changes;
}

// Lines for facts and open questions about a changed or removed element or lane, the ids about may hold
// (process-spec.md, "Допустимые about"). A fact of the owner is to be agreed, a fact to check and an open
// question are to be reviewed; answered and skipped questions give nothing. Facts come first, then questions,
// each by number; an id that is not F<n> or Q<n> goes after them in array order.
// Returns { kind, id, status, about, change }; an unsafe fact or question id adds place, an unsafe about
// adds aboutPlace, the place of the change.
export function relatedEntries(changes, facts, questions) {
  // Changed and removed ids a fact or question can be about: elements as they are, lanes without the prefix.
  // Element ids are BPMN ids and have no colon, so a prefixed id is always a part.
  const touched = new Map();
  for (const change of changes) {
    const part = /^(pool|lanes|participants|message_flows):/.exec(change.id);
    if (change.kind === 'добавлен' || (part && part[1] !== 'lanes')) continue;
    const id = part ? change.id.slice(part[0].length) : change.id;
    if (id !== 'process' && !touched.has(id)) touched.set(id, change);
  }
  const lists = [
    { name: 'facts', items: facts, pattern: /^F([1-9][0-9]*)$/,
      rows: { владелец: 'согласовать', проверить: 'пересмотреть' } },
    { name: 'questions', items: questions, pattern: /^Q([1-9][0-9]*)$/, rows: { open: 'пересмотреть' } },
  ];
  return lists.flatMap(({ name, items, pattern, rows }) => {
    const found = [];
    (Array.isArray(items) ? items : []).forEach((item, index) => {
      if (item === null || typeof item !== 'object') return;
      const change = touched.get(item.about);
      const kind = Object.hasOwn(rows, item.status) ? rows[item.status] : undefined;
      if (!change || !kind) return;
      const entry = { kind, id: item.id, status: item.status, about: item.about, change: change.kind };
      if (typeof item.id !== 'string' || !SAFE_ID.test(item.id)) entry.place = `${name}[${index}]`;
      if (change.place) entry.aboutPlace = change.place;
      const match = typeof item.id === 'string' ? pattern.exec(item.id) : null;
      const number = match ? Number(match[1]) : Infinity;
      found.push({ entry, number, index });
    });
    found.sort((a, b) => (a.number === b.number ? a.index - b.index : a.number - b.number));
    return found.map(({ entry }) => entry);
  });
}

// Section numbers of a line, as in the spec: "раздел 8" for one, "разделы 5, 8, 12" for several.
function sectionsText(sections) {
  return sections.length === 1 ? `раздел ${sections[0]}` : `разделы ${sections.join(', ')}`;
}

// Report lines in the form of the spec: one per change, then one per fact or question entry.
// Sections are filtered by the documentation level (1 or 2, from process.json). Only safe ids, field names
// from the snapshot key lists, types matching the safe pattern and constant statuses are printed.
export function formatReport(changes, entries, level) {
  const type = (value) => (typeof value === 'string' && SAFE_ID.test(value) ? value : '<тип не по шаблону>');
  return [
    ...changes.map((change) => [
      change.kind,
      change.place ?? change.id,
      change.fields ? change.fields.join(', ') : type(change.type),
      sectionsText(filterLevel(change.sections, level)),
    ].join(' | ')),
    ...entries.map((entry) => [
      entry.kind,
      entry.place ?? entry.id,
      entry.status,
      `about ${entry.aboutPlace ?? entry.about} (${entry.change})`,
    ].join(' | ')),
  ];
}

const isNode = (value) => value !== null && typeof value === 'object' && typeof value.id === 'string';

// Stands for a nested node held directly by a key in the form of own fields. It is not JSON, so no value
// of a field has the same form.
const NESTED_NODE = '#node';

// Canonical JSON of a model node with keys sorted. The full form replaces every nested object with a string id
// (a nested node) by that id. The form of own fields (own = true) leaves nested nodes out: an array drops them,
// a node held directly by a key becomes NESTED_NODE. Nested objects without an id (branches, timer) are kept
// under the same rules in both forms. Built as a string, so a key such as __proto__ is kept as any other key.
function nodeForm(value, own, top = true) {
  if (Array.isArray(value)) {
    const items = own ? value.filter((item) => !isNode(item)) : value;
    return `[${items.map((item) => nodeForm(item, own, false)).join(',')}]`;
  }
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (!top && typeof value.id === 'string') return own ? NESTED_NODE : JSON.stringify(value.id);
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${nodeForm(value[key], own, false)}`).join(',')}}`;
}

// Nodes of a whole model, every pool included: each object with a string id, in the order of a depth-first walk.
// Returns a Map from id to { form, own, repeated }: the full form, the form of own fields and whether the id
// is repeated; a repeated id keeps the place of its first node.
function modelNodes(model) {
  const nodes = new Map();
  const visit = (value) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    if (typeof value.id === 'string') {
      const seen = nodes.get(value.id);
      if (seen) seen.repeated = true;
      else nodes.set(value.id, { form: nodeForm(value, false), own: nodeForm(value, true), repeated: false });
    }
    Object.values(value).forEach(visit);
  };
  visit(model);
  return nodes;
}

// Compares two whole models node by node. Returns { kind, id } in report order: nodes of the new model whose own
// fields differ (изменён), whose own fields are equal but the full form differs, that is only the set or order
// of nested nodes changed (состав), or that the old one lacks (добавлен), in the order of the new model, then
// the nodes the new model lacks (удалён) in the order of the old one. An id repeated in either model is one повтор
// at its first place and is not compared.
export function diffModels(before, after) {
  const was = modelNodes(before);
  const now = modelNodes(after);
  const changes = [];
  for (const [id, current] of now) {
    const previous = was.get(id);
    if (current.repeated || previous?.repeated) changes.push({ kind: 'повтор', id });
    else if (!previous) changes.push({ kind: 'добавлен', id });
    else if (previous.own !== current.own) changes.push({ kind: 'изменён', id });
    else if (previous.form !== current.form) changes.push({ kind: 'состав', id });
  }
  for (const [id, previous] of was) {
    if (!now.has(id)) changes.push({ kind: previous.repeated ? 'повтор' : 'удалён', id });
  }
  return changes;
}

// Lines of the model comparison: the kind and the id only, an id outside the safe pattern replaced.
export function formatModelReport(changes) {
  return changes.map(({ kind, id }) => `модель | ${kind} | ${SAFE_ID.test(id) ? id : '<id не по шаблону>'}`);
}

const USAGE = 'использование: node sop-impact.mjs <путь к SOP.md> [--model <путь к .json>] [--base <путь к .json>];'
  + ' --base только вместе с --model';

// Reads the command line: one SOP path, at most one --model and at most one --base with their values, in any order;
// --base only with --model. Returns { sopPath, modelPath, basePath } or null; an unknown argument is not echoed,
// the usage line is enough.
function parseArgs(args) {
  let sopPath;
  let modelPath;
  let basePath;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--model' || arg === '--base') {
      if ((arg === '--model' ? modelPath : basePath) !== undefined || index + 1 >= args.length) return null;
      index += 1;
      if (arg === '--model') modelPath = args[index];
      else basePath = args[index];
    } else if (arg.startsWith('-') || sopPath !== undefined) {
      return null;
    } else {
      sopPath = arg;
    }
  }
  if (sopPath === undefined || (basePath !== undefined && modelPath === undefined)) return null;
  return { sopPath, modelPath, basePath };
}

const MODEL = '(ключ bpmn в front matter)';

// frontMatterProblem quotes the bpmn value, so its rules are reused and the message names keys only.
function frontMatterMessage(sop) {
  const problem = frontMatterProblem(sop);
  if (!problem || !sop) return problem;
  if (REQUIRED_KEYS.some((key) => !sop.meta[key])) return problem;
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

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Reads process.json next to the SOP: the stored snapshot is the base of the comparison.
// Returns { content } or { problem }. A link is refused before anything else, so its target is never named.
function readCompanion(sopPath) {
  const path = processJsonPath(sopPath);
  if (isSymlink(path)) return { problem: `${path} - символическая ссылка` };
  if (!existsSync(path)) return { problem: `нет ${path}: базы для сравнения нет` };
  const file = readRegularFile(path, MAX_MODEL_BYTES);
  if (file.problem) return { problem: file.problem };
  const parsed = parseJson(file.text);
  if (!parsed) return { problem: `${path} не разбирается как JSON` };
  if (!isObject(parsed.value)) return { problem: `${path}: ожидается объект JSON` };
  if (parsed.value.format !== PROCESS_FORMAT) {
    return { problem: `${path}: неизвестный format, ожидается ${PROCESS_FORMAT}` };
  }
  if (!isObject(parsed.value.snapshot)) return { problem: `${path}: нет snapshot, ожидается объект` };
  return { content: parsed.value };
}

// Reads the model: the file given with --model, named as given, or the file of the bpmn key. That path is a value
// of the SOP, so its messages name the key instead. Returns { model } or { problem }.
function readModel(sopPath, bpmn, modelPath) {
  const fromFrontMatter = modelPath === undefined;
  const path = fromFrontMatter ? resolve(dirname(sopPath), bpmn) : modelPath;
  const fail = (problem) => ({
    problem: fromFrontMatter ? `${sopPath}: ${problem.split(path).join('модель')} ${MODEL}` : problem,
  });
  if (!existsSync(path)) return fail(fromFrontMatter ? 'нет файла модели' : `нет файла модели ${path}`);
  const file = readRegularFile(path, MAX_MODEL_BYTES);
  if (file.problem) return fail(file.problem);
  const parsed = parseJson(file.text);
  if (!parsed) return fail(`${path} не разбирается как JSON`);
  if (!isObject(parsed.value) || !Array.isArray(parsed.value.process)) {
    return fail('в модели нет массива process: ожидается объект вида {"process": [...]}');
  }
  return { model: parsed.value };
}

// Reads the base model given with --base, named as given; a link is refused and its target never named.
// Returns { model } or { problem }.
function readBase(basePath) {
  if (isSymlink(basePath)) return { problem: `${basePath} - символическая ссылка` };
  return readModel(undefined, undefined, basePath);
}

// The stored snapshot differs from the new one where no report line looks (a repeated id, a key outside the
// snapshot key lists): code 0 is kept for equal snapshots only, and nothing of the difference is named.
const SNAPSHOT_CHANGED = 'снимок | изменён | -';

// Reads the SOP, the stored snapshot and the model and compares them; with basePath also compares the base model
// with the model as a whole. Returns { code, lines }.
function impact({ sopPath, modelPath, basePath }) {
  const fail = (message) => ({ code: 2, lines: [message] });
  if (!existsSync(sopPath)) return fail(`нет файла SOP: ${sopPath}`);
  const sopFile = readRegularFile(sopPath, MAX_MODEL_BYTES);
  if (sopFile.problem) return fail(`SOP: ${sopFile.problem}`);
  const sop = parseSop(sopFile.text);
  const problem = frontMatterMessage(sop);
  if (problem) return fail(`${sopPath}: ${problem}`);
  const companion = readCompanion(sopPath);
  if (companion.problem) return fail(companion.problem);
  const { content } = companion;
  const model = readModel(sopPath, sop.meta.bpmn, modelPath);
  if (model.problem) return fail(model.problem);
  const base = basePath === undefined ? undefined : readBase(basePath);
  if (base?.problem) return fail(base.problem);
  const snapshot = buildSnapshot(model.model, sop.meta.process_id);
  if (!snapshot) return fail(`${sopPath}: в модели нет пула с process_id из front matter`);
  const changes = diffSnapshots(content.snapshot, snapshot);
  let lines;
  if (changes.length) {
    lines = formatReport(changes, relatedEntries(changes, content.facts, content.questions), content.level);
  } else {
    lines = isDeepStrictEqual(content.snapshot, snapshot) ? [] : [SNAPSHOT_CHANGED];
  }
  if (base) lines.push(...formatModelReport(diffModels(base.model, model.model)));
  return lines.length ? { code: 1, lines } : { code: 0, lines: ['Изменений нет'] };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  let result;
  try {
    result = args ? impact(args) : { code: 2, lines: [USAGE] };
  } catch (error) {
    // A model with an unexpected node structure ends up here. The stack is not useful to the reader.
    result = { code: 2, lines: [`${args.sopPath}: SOP, process.json или модель не читаются (${error.name})`] };
  }
  if (result.code === 2) console.error(result.lines.join('\n'));
  else console.log(result.lines.join('\n'));
  process.exitCode = result.code;
}
