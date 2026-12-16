#!/usr/bin/env node
// sop-check: mechanical consistency check of a SOP document against its BPMN JSON model.
// Usage: node sop-check.mjs <path to SOP.md>
// Exit codes: 0 - consistent, 1 - mismatches found (SOP or process.json),
// 2 - SOP, front matter, model or an existing process.json cannot be read (SOP, model and process.json are
// limited to 5 MB each), or process.json is a symlink.
// Format contract: skills/SOP/references/sop-template.md, section "Машинно-читаемые части".
// The process.json companion next to the SOP is checked when present.
// Its format contract: skills/SOP/references/process-spec.md.
import { readFileSync, existsSync, statSync, lstatSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname, win32 } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export const TASK_TYPES = new Set([
  'task', 'userTask', 'manualTask', 'serviceTask', 'scriptTask', 'sendTask', 'receiveTask', 'businessRuleTask',
]);
const KNOWN_TYPES = new Set([
  ...TASK_TYPES, 'subProcess', 'pool', 'startEvent', 'endEvent', 'intermediateThrowEvent', 'intermediateCatchEvent',
  'boundaryEvent', 'exclusiveGateway', 'inclusiveGateway', 'parallelGateway', 'textAnnotation', 'association',
  'dataObject', 'dataStore',
]);
export const REQUIRED_KEYS = ['process_id', 'bpmn', 'bpmn_sha256'];
export const MAX_MODEL_BYTES = 5 * 1024 * 1024;
export const PROCESS_FORMAT = 'sop-process-spec/1';
const SNAPSHOT_PARTS = ['pool', 'lanes', 'participants', 'elements', 'message_flows'];
// Ids from process.json and the model reach the output only in this form, other ids are replaced.
export const SAFE_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const UNSAFE_ID = '<id не по шаблону>';
const FACT_KEYS = ['id', 'about', 'kind', 'value', 'status', 'source'];
const QUESTION_KEYS = ['id', 'block', 'about', 'text', 'closes', 'status'];
const FACT_KINDS = new Set(['role', 'responsibility', 'start_condition', 'input', 'output', 'rule', 'decision_criteria',
  'exception', 'sla', 'control', 'document', 'system', 'term', 'data']);
const FACT_STATUSES = new Set(['владелец', 'проверить']);
const QUESTION_STATUSES = new Set(['open', 'answered', 'skipped']);

// What each checked SOP section must contain. Sections are found by title, the number is for messages.
const CHECKS = [
  { kind: 'tasks', no: 8, title: 'Порядок выполнения процесса',
    missing: 'нет заголовка задачи', unknown: 'такой задачи нет в модели', repeated: 'повторный заголовок задачи' },
  { kind: 'decisions', no: 9, title: 'Условия принятия решений',
    missing: 'нет строки развилки', unknown: 'такой развилки нет в модели' },
  { kind: 'ends', no: 11, title: 'Результаты процесса',
    missing: 'нет строки конечного события', unknown: 'такого конечного события нет в модели' },
];

// Collects task, decision and end-event ids from a model in the bpmn MCP server JSON format.
// With processId, only the pool whose process_id matches is walked; a model without pools is walked whole.
export function collectModel(model, warn = (message) => console.error(message), processId = null) {
  const ids = { tasks: new Set(), decisions: new Set(), ends: new Set() };
  const walk = (nodes = []) => {
    for (const node of nodes) {
      const { type, id } = node;
      if (!KNOWN_TYPES.has(type)) {
        warn(`предупреждение: неизвестный тип узла ${type} (id ${id}), узел пропущен`);
        continue;
      }
      const collapsed = type === 'subProcess' && node.expanded === false;
      if (TASK_TYPES.has(type) || collapsed) ids.tasks.add(id);
      if (type === 'endEvent') ids.ends.add(id);
      if ((type === 'exclusiveGateway' || type === 'inclusiveGateway') && node.branches?.some((b) => b.condition)) {
        ids.decisions.add(id);
      }
      // A collapsed subProcess is described by one line and its own model, so its contents are not walked.
      if (type === 'pool' || (type === 'subProcess' && !collapsed)) walk(node.process);
      // parallelGateway branches are plain arrays, exclusive and inclusive ones are { condition, path }.
      for (const branch of node.branches ?? []) walk(Array.isArray(branch) ? branch : branch.path);
      for (const boundary of node.boundary_events ?? []) walk([boundary, ...(boundary.path ?? [])]);
    }
  };
  const top = model.process ?? [];
  const hasPools = top.some((node) => node.type === 'pool');
  walk(processId && hasPools ? top.filter((node) => node.type === 'pool' && node.process_id === processId) : top);
  return ids;
}

// Artifacts that are not process elements: they stay out of the snapshot and out of sequences.
const SNAPSHOT_SKIPPED = new Set(['textAnnotation', 'association']);
// Data nodes sit in a process next to flow nodes: they are elements of the snapshot but not part of a sequence.
const DATA_TYPES = new Set(['dataObject', 'dataStore']);

// Builds an object with keys in the given order, leaving out undefined, empty strings and empty arrays.
// false and null are kept: cancel_activity: false and previous: null carry meaning.
function compact(entries) {
  const result = {};
  for (const [key, value] of entries) {
    if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) continue;
    result[key] = value;
  }
  return result;
}

// A node is an entry with a string type. Other entries (null, no type) are skipped with their contents,
// as collectModel skips unknown nodes, and do not count as the previous or first node of a sequence.
const isNode = (node) => typeof node?.type === 'string';

// Snapshot of the pool whose process_id matches: the model part a SOP is written from.
// Pure and deterministic: key order is fixed by this code, elements come in document order.
// Returns null when the model has no such pool.
export function buildSnapshot(model, processId) {
  const top = (model?.process ?? []).filter(isNode);
  const pool = top.find((node) => node.type === 'pool' && node.process_id === processId);
  if (!pool) return null;
  const elements = [];
  const inSequence = (node) => isNode(node) && !SNAPSHOT_SKIPPED.has(node.type) && !DATA_TYPES.has(node.type);
  const firstOf = (path = []) => path.find(inSequence)?.id;
  const hasData = (node) => TASK_TYPES.has(node.type) || node.type === 'subProcess';
  // place is { container, previous } for a node of a sequence and { attached_to } for a boundary event.
  const element = (node, place) => compact([
    ['id', node.id], ['type', node.type], ['label', node.label], ['lane', node.lane_id],
    ['container', place.container], ['previous', place.previous],
    ['event', node.type.endsWith('Event') ? node.eventDefinition : undefined],
    ['branches', node.branches?.map((branch) => Array.isArray(branch)
      ? compact([['first', firstOf(branch)]])
      : compact([['condition', branch.condition], ['first', firstOf(branch.path)]]))],
    ['attached_to', place.attached_to], ['cancel_activity', node.cancel_activity],
    ['timer', node.timer && Object.fromEntries(Object.keys(node.timer).sort().map((key) => [key, node.timer[key]]))],
    ['next', node.next],
    ['data_inputs', hasData(node) && node.data_inputs ? [...node.data_inputs] : undefined],
    ['data_outputs', hasData(node) && node.data_outputs ? [...node.data_outputs] : undefined],
  ]);
  // Walks one sequence: every flow node in it gets the container id and the id of the node before it.
  // The order of nested walks is the one of collectModel: the node, its contents, branches, boundary events.
  const walk = (nodes = [], container) => {
    let previous = null;
    for (const node of nodes) {
      if (!isNode(node) || SNAPSHOT_SKIPPED.has(node.type)) continue;
      if (DATA_TYPES.has(node.type)) {
        elements.push(element(node, { container }));
        continue;
      }
      elements.push(element(node, { container, previous }));
      previous = node.id;
      const collapsed = node.type === 'subProcess' && node.expanded === false;
      if (node.type === 'subProcess' && !collapsed) walk(node.process, node.id);
      for (const branch of node.branches ?? []) walk(Array.isArray(branch) ? branch : branch.path, node.id);
      for (const boundary of (node.boundary_events ?? []).filter(isNode)) {
        elements.push(element(boundary, { attached_to: node.id }));
        walk(boundary.path, boundary.id);
      }
    }
  };
  walk(pool.process, pool.id);
  const own = new Set([pool.id, ...elements.map((element) => element.id)]);
  const pools = top.filter((node) => node.type === 'pool');
  return {
    pool: compact([['id', pool.id], ['label', pool.label], ['process_id', pool.process_id]]),
    lanes: (pool.lanes ?? []).map((lane) => compact([['id', lane.id], ['label', lane.label]])),
    participants: pools.filter((other) => other !== pool)
      .map((other) => compact([['id', other.id], ['label', other.label]])),
    elements,
    message_flows: pools.flatMap((each) => each.message_flows ?? [])
      .filter((flow) => own.has(flow.source_ref) || own.has(flow.target_ref))
      .map((flow) => compact([
        ['id', flow.id], ['source_ref', flow.source_ref], ['target_ref', flow.target_ref], ['label', flow.label],
      ])),
  };
}

// True when the model has pools and none of them has the given process_id.
function poolMissing(model, processId) {
  const pools = model.process.filter((node) => node.type === 'pool');
  return pools.length > 0 && !pools.some((pool) => pool.process_id === processId);
}

// Reads front matter and the ids the SOP refers to in sections 8, 9 and 11. Returns null without front matter.
// Lines inside fenced code blocks (```) are not parsed, headings included.
export function parseSop(text) {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  const end = lines[0] === '---' ? lines.indexOf('---', 1) : -1;
  if (end < 0) return null;
  const meta = {};
  for (const line of lines.slice(1, end)) {
    const match = line.match(/^([\w-]+):\s*(.*)$/);
    if (match) meta[match[1]] = match[2].trim();
  }
  const refs = { tasks: [], decisions: [], ends: [] };
  let kind = null;
  let fenced = false;
  for (const line of lines.slice(end + 1)) {
    if (/^ {0,3}```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    if (line.startsWith('## ')) {
      const title = line.match(/^## +\d+\.\s+(.+?)\s*$/)?.[1];
      kind = CHECKS.find((check) => check.title === title)?.kind ?? null;
      continue;
    }
    const match = kind === 'tasks' ? line.match(/^### +`?([^\s`]+)`?/) : kind && line.match(/^`([^`]+)`/);
    if (match) refs[kind].push(match[1]);
  }
  return { meta, refs };
}

function isAbsolutePath(path) {
  return win32.isAbsolute(path) || /^[A-Za-z]:/.test(path);
}

export function frontMatterProblem(sop) {
  if (!sop) return 'нет front matter: файл должен начинаться со строки --- и блока ключ: значение';
  const absent = REQUIRED_KEYS.filter((key) => !sop.meta[key]);
  if (absent.length) return `в front matter нет ключей: ${absent.join(', ')}`;
  const { bpmn } = sop.meta;
  if (isAbsolutePath(bpmn) || !bpmn.endsWith('.json')) {
    return `ключ bpmn в front matter должен быть относительным путём к файлу .json, а не ${bpmn}`;
  }
  return null;
}

export function sha256(text) {
  return createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
}

// Compares SOP text with model text. Returns { code, lines, warnings }.
export function checkText(sopText, modelText) {
  const fail = (message) => ({ code: 2, lines: [message], warnings: [] });
  const sop = parseSop(sopText);
  const problem = frontMatterProblem(sop);
  if (problem) return fail(problem);
  let model;
  try {
    model = JSON.parse(modelText.replace(/^\uFEFF/, ''));
  } catch {
    // The parser message quotes the file content, so it is not printed.
    return fail('модель не разбирается как JSON');
  }
  if (!model || typeof model !== 'object' || !Array.isArray(model.process)) {
    return fail('в модели нет массива process: ожидается объект вида {"process": [...]}');
  }
  const warnings = [];
  const processId = sop.meta.process_id;
  const ids = collectModel(model, (message) => warnings.push(message), processId);
  const lines = [];
  if (poolMissing(model, processId)) lines.push(`в модели нет пула с process_id ${processId} (ключ process_id в front matter)`);

  const hash = sha256(modelText);
  if (hash !== sop.meta.bpmn_sha256.toLowerCase()) {
    const modelIds = new Set([...ids.tasks, ...ids.decisions, ...ids.ends]);
    const sopIds = new Set(Object.values(sop.refs).flat());
    const added = [...modelIds].filter((id) => !sopIds.has(id));
    const removed = [...sopIds].filter((id) => !modelIds.has(id));
    lines.push(
      `SOP устарел: bpmn_sha256 в front matter не совпадает с моделью (у модели ${hash})`,
      `добавлены в модели: ${added.join(', ') || 'нет'}`,
      `пропали из модели: ${removed.join(', ') || 'нет'}`,
    );
  }
  for (const check of CHECKS) {
    const refs = sop.refs[check.kind];
    if (check.repeated) {
      const repeated = new Set(refs.filter((id, index) => refs.indexOf(id) !== index));
      for (const id of repeated) lines.push(`раздел ${check.no}: ${check.repeated} ${id}`);
    }
    const found = new Set(refs);
    for (const id of ids[check.kind]) if (!found.has(id)) lines.push(`раздел ${check.no}: ${check.missing} ${id}`);
    for (const id of found) if (!ids[check.kind].has(id)) lines.push(`раздел ${check.no}: ${id} - ${check.unknown}`);
  }
  return { code: lines.length ? 1 : 0, lines, warnings };
}

// Reads a regular file of at most maxBytes. Returns { text } or { problem } without throwing.
export function readRegularFile(path, maxBytes = Infinity) {
  try {
    const stat = statSync(path);
    if (!stat.isFile()) return { problem: `${path} - не обычный файл` };
    if (stat.size > maxBytes) return { problem: `${path} больше ${maxBytes / 1024 / 1024} МБ` };
    return { text: readFileSync(path, 'utf8') };
  } catch (error) {
    return { problem: `не удалось прочитать ${path} (${error.code ?? 'ошибка чтения'})` };
  }
}

// True when the path is a symbolic link, a dangling one included. The link is never followed,
// so its target is not read and not named. Errors other than a missing path are thrown.
export function isSymlink(path) {
  return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
}

// The process.json path comes from the SOP path only, never from file content.
export function processJsonPath(sopPath) {
  return sopPath.endsWith('.md') ? `${sopPath.slice(0, -'.md'.length)}.process.json` : `${sopPath}.process.json`;
}

function safeId(id) {
  return typeof id === 'string' && SAFE_ID.test(id) ? id : UNSAFE_ID;
}

// Compares the snapshot stored in process.json with the snapshot of the current model (null without the pool).
// Lines name parts and element ids only. Key order does not matter, array order does.
function snapshotLines(stored, built) {
  const head = 'process.json: снимок расходится с моделью:';
  if (!built) return [`${head} часть pool`];
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return [`${head} часть snapshot`];
  const lines = [];
  for (const part of SNAPSHOT_PARTS) {
    if (isDeepStrictEqual(stored[part], built[part])) continue;
    const diff = part === 'elements' && Array.isArray(stored.elements)
      ? elementLines(stored.elements, built.elements)
      : [];
    lines.push(...(diff.length ? diff.map((line) => `${head} ${line}`) : [`${head} часть ${part}`]));
  }
  if (Object.keys(stored).some((key) => !SNAPSHOT_PARTS.includes(key))) lines.push(`${head} лишние части снимка`);
  return lines;
}

// Ids of elements added to the model, gone from it and changed. Entries without a string id are not listed:
// when nothing is listed the caller names the whole part (reordered, repeated or malformed elements).
function elementLines(stored, built) {
  const byId = (elements) => {
    const map = new Map();
    for (const element of elements) {
      const id = element && typeof element === 'object' ? element.id : undefined;
      if (typeof id === 'string' && !map.has(id)) map.set(id, element);
    }
    return map;
  };
  const was = byId(stored);
  const now = byId(built);
  const added = [...now.keys()].filter((id) => !was.has(id));
  const removed = [...was.keys()].filter((id) => !now.has(id));
  const changed = [...now.keys()].filter((id) => was.has(id) && !isDeepStrictEqual(was.get(id), now.get(id)));
  const list = (ids) => ids.map(safeId).join(', ');
  return [
    added.length && `добавлены в модели: ${list(added)}`,
    removed.length && `пропали из модели: ${list(removed)}`,
    changed.length && `изменены: ${list(changed)}`,
  ].filter(Boolean);
}

function hasKey(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

// A calendar date written as ГГГГ-ММ-ДД.
function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Valid about values: process and the ids of elements and lanes of a snapshot. A malformed snapshot
// (or none, when the model has no pool of the SOP) adds no ids.
function aboutIds(snapshot) {
  const ids = new Set(['process']);
  for (const part of ['elements', 'lanes']) {
    const items = snapshot !== null && typeof snapshot === 'object' ? snapshot[part] : undefined;
    if (!Array.isArray(items)) continue;
    for (const item of items) if (typeof item?.id === 'string') ids.add(item.id);
  }
  return ids;
}

// Checks level, facts and questions of process.json. One line per violation, named by the id of the fact
// or question (its place in the array when the id is missing or not safe) and key names, never by values.
function contentLines(content, about) {
  const lines = [];
  if (!hasKey(content, 'level')) lines.push('process.json: нет ключа level');
  else if (content.level !== 1 && content.level !== 2) lines.push('process.json: level не 1 и не 2');
  const answered = new Set((Array.isArray(content.questions) ? content.questions : [])
    .filter((question) => question?.status === 'answered' && typeof question.id === 'string')
    .map((question) => question.id));
  // Each rule runs only when its key is present: a missing key is already one line.
  const checkFact = (fact, line) => {
    if (hasKey(fact, 'kind') && !FACT_KINDS.has(fact.kind)) line('kind не из перечисления');
    if (hasKey(fact, 'status') && !FACT_STATUSES.has(fact.status)) line('status не из перечисления');
    if (fact.status === 'владелец' && hasKey(fact, 'source') && !answered.has(fact.source)) {
      line('source не ссылается на вопрос со статусом answered');
    }
  };
  const checkQuestion = (question, line) => {
    const { block, status } = question;
    if (hasKey(question, 'block') && !(Number.isInteger(block) && block >= 1 && block <= 6)) {
      line('block не целое от 1 до 6');
    }
    if (hasKey(question, 'status') && !QUESTION_STATUSES.has(status)) line('status не из перечисления');
    for (const key of ['answer', 'date']) {
      if (status === 'open' && hasKey(question, key)) line(`у open есть ключ ${key}`);
      if ((status === 'answered' || status === 'skipped') && !hasKey(question, key)) line(`нет ключа ${key}`);
    }
    if ((status === 'answered' || status === 'skipped') && hasKey(question, 'date') && !isDate(question.date)) {
      line('date не в формате ГГГГ-ММ-ДД');
    }
  };
  const lists = [
    { name: 'facts', prefix: 'F', keys: FACT_KEYS, check: checkFact },
    { name: 'questions', prefix: 'Q', keys: QUESTION_KEYS, check: checkQuestion },
  ];
  for (const { name, prefix, keys, check } of lists) {
    const items = content[name];
    if (!Array.isArray(items)) {
      lines.push(`process.json: ${name} не массив`);
      continue;
    }
    const pattern = new RegExp(`^${prefix}[1-9][0-9]*$`);
    const seen = new Set();
    const repeated = new Set();
    items.forEach((item, index) => {
      const object = item !== null && typeof item === 'object' && !Array.isArray(item);
      let label = `${name}[${index}]`;
      if (object && hasKey(item, 'id')) label = safeId(item.id) === UNSAFE_ID ? `${label} ${UNSAFE_ID}` : item.id;
      const line = (problem) => lines.push(`process.json: ${label} - ${problem}`);
      if (!object) return line('не объект');
      for (const key of keys) if (!hasKey(item, key)) line(`нет ключа ${key}`);
      if (hasKey(item, 'id')) {
        // An id longer than the safe pattern allows is never printed, so it does not follow F<n> or Q<n> either.
        if (!pattern.test(item.id) || safeId(item.id) === UNSAFE_ID) line(`id не по шаблону ${prefix}<n>`);
        else if (seen.has(item.id)) repeated.add(item.id);
        else seen.add(item.id);
      }
      if (hasKey(item, 'about') && !about.has(item.about)) line('about не process и не id элемента или дорожки снимка');
      check(item, line);
    });
    for (const id of repeated) lines.push(`process.json: ${id} - id повторяется`);
  }
  return lines;
}

// Checks the process.json companion of a SOP against its front matter (meta) and model text.
// Returns { code, lines, warnings }.
// Messages name the path, key names, part names and ids only, never values from the file.
function checkCompanion(path, meta, modelText) {
  if (isSymlink(path)) return { code: 2, lines: [`${path} - символическая ссылка`], warnings: [] };
  if (!existsSync(path)) {
    return { code: 0, lines: [], warnings: [`предупреждение: нет ${path}, снимок, факты и вопросы не проверены`] };
  }
  const fail = (message) => ({ code: 2, lines: [message], warnings: [] });
  const file = readRegularFile(path, MAX_MODEL_BYTES);
  if (file.problem) return fail(file.problem);
  let content;
  try {
    content = JSON.parse(file.text.replace(/^\uFEFF/, ''));
  } catch {
    // The parser message quotes the file content, so it is not printed.
    return fail(`${path} не разбирается как JSON`);
  }
  if (!content || typeof content !== 'object' || Array.isArray(content)) return fail(`${path}: ожидается объект JSON`);
  if (content.format !== PROCESS_FORMAT) return fail(`${path}: неизвестный format, ожидается ${PROCESS_FORMAT}`);
  const lines = [];
  const same = (key) => typeof content[key] === 'string' && (key === 'bpmn_sha256'
    ? content[key].toLowerCase() === meta[key].toLowerCase()
    : content[key] === meta[key]);
  for (const key of REQUIRED_KEYS) if (!same(key)) lines.push(`process.json отстаёт от SOP: ${key}`);
  // With an outdated model hash the SOP is already reported, and the old snapshot is the base for the next one.
  // about is checked against the snapshot of the current model, or against the stored one when the hash is old.
  let snapshot = content.snapshot;
  if (sha256(modelText) === meta.bpmn_sha256.toLowerCase()) {
    const model = JSON.parse(modelText.replace(/^\uFEFF/, ''));
    snapshot = buildSnapshot(model, meta.process_id);
    lines.push(...snapshotLines(content.snapshot, snapshot));
  }
  lines.push(...contentLines(content, aboutIds(snapshot)));
  return { code: lines.length ? 1 : 0, lines, warnings: [] };
}

// Reads the SOP and the model it points to (path relative to the SOP file).
export function checkFile(sopPath) {
  const fail = (message) => ({ code: 2, lines: [message], warnings: [] });
  if (!existsSync(sopPath)) return fail(`нет файла SOP: ${sopPath}`);
  const sopFile = readRegularFile(sopPath, MAX_MODEL_BYTES);
  if (sopFile.problem) return fail(`SOP: ${sopFile.problem}`);
  const sop = parseSop(sopFile.text);
  const problem = frontMatterProblem(sop);
  if (problem) return fail(`${sopPath}: ${problem}`);
  const modelPath = resolve(dirname(sopPath), sop.meta.bpmn);
  if (!existsSync(modelPath)) return fail(`нет файла модели ${modelPath} (ключ bpmn в front matter ${sopPath})`);
  const modelFile = readRegularFile(modelPath, MAX_MODEL_BYTES);
  if (modelFile.problem) return fail(`модель: ${modelFile.problem} (ключ bpmn в front matter ${sopPath})`);
  const result = checkText(sopFile.text, modelFile.text);
  if (result.code === 2) return result;
  const companion = checkCompanion(processJsonPath(sopPath), sop.meta, modelFile.text);
  if (companion.code === 2) return { ...companion, warnings: result.warnings };
  const lines = [...result.lines, ...companion.lines];
  return { code: lines.length ? 1 : 0, lines, warnings: [...result.warnings, ...companion.warnings] };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (isMain) {
  const sopPath = process.argv[2];
  let result;
  try {
    result = sopPath
      ? checkFile(sopPath)
      : { code: 2, lines: ['использование: node sop-check.mjs <путь к SOP.md>'], warnings: [] };
  } catch (error) {
    // A model with an unexpected node structure ends up here. The stack is not useful to the reader.
    result = { code: 2, lines: [`${sopPath}: SOP или модель не читаются (${error.name})`], warnings: [] };
  }
  const { code, lines, warnings } = result;
  for (const warning of warnings) console.error(warning);
  if (code === 2) console.error(lines.join('\n'));
  else console.log(code === 0 ? 'OK' : lines.join('\n'));
  process.exitCode = code;
}
