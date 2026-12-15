#!/usr/bin/env node
// sop-check: mechanical consistency check of a SOP document against its BPMN JSON model.
// Usage: node sop-check.mjs <path to SOP.md>
// Exit codes: 0 - consistent, 1 - mismatches found, 2 - SOP, front matter or model cannot be read.
// Format contract: skills/SOP/references/sop-template.md, section "Машинно-читаемые части".
import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const TASK_TYPES = new Set([
  'task', 'userTask', 'manualTask', 'serviceTask', 'scriptTask', 'sendTask', 'receiveTask', 'businessRuleTask',
]);
const KNOWN_TYPES = new Set([
  ...TASK_TYPES, 'subProcess', 'pool', 'startEvent', 'endEvent', 'intermediateThrowEvent', 'intermediateCatchEvent',
  'boundaryEvent', 'exclusiveGateway', 'inclusiveGateway', 'parallelGateway', 'textAnnotation', 'association',
]);
const REQUIRED_KEYS = ['bpmn', 'bpmn_sha256'];

// What each checked SOP section must contain. Sections are found by title, the number is for messages.
const CHECKS = [
  { kind: 'tasks', no: 8, title: 'Порядок выполнения процесса',
    missing: 'нет заголовка задачи', unknown: 'такой задачи нет в модели' },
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

// True when the model has pools and none of them has the given process_id.
function poolMissing(model, processId) {
  const pools = (model.process ?? []).filter((node) => node.type === 'pool');
  return Boolean(processId) && pools.length > 0 && !pools.some((pool) => pool.process_id === processId);
}

// Reads front matter and the ids the SOP refers to in sections 8, 9 and 11. Returns null without front matter.
export function parseSop(text) {
  const lines = text.replace(/^﻿/, '').replace(/\r\n/g, '\n').split('\n');
  const end = lines[0] === '---' ? lines.indexOf('---', 1) : -1;
  if (end < 0) return null;
  const meta = {};
  for (const line of lines.slice(1, end)) {
    const match = line.match(/^([\w-]+):\s*(.*)$/);
    if (match) meta[match[1]] = match[2].trim();
  }
  const refs = { tasks: [], decisions: [], ends: [] };
  let kind = null;
  for (const line of lines.slice(end + 1)) {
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

function frontMatterProblem(sop) {
  if (!sop) return 'нет front matter: файл должен начинаться со строки --- и блока ключ: значение';
  const absent = REQUIRED_KEYS.filter((key) => !sop.meta[key]);
  return absent.length ? `в front matter нет ключей: ${absent.join(', ')}` : null;
}

function sha256(text) {
  return createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
}

// Compares SOP text with model text. Returns { code, lines, warnings }.
export function checkText(sopText, modelText) {
  const sop = parseSop(sopText);
  const problem = frontMatterProblem(sop);
  if (problem) return { code: 2, lines: [problem], warnings: [] };
  let model;
  try {
    model = JSON.parse(modelText.replace(/^﻿/, ''));
  } catch (error) {
    return { code: 2, lines: [`модель не разбирается как JSON: ${error.message}`], warnings: [] };
  }
  const warnings = [];
  const processId = sop.meta.process_id || null;
  const ids = collectModel(model, (message) => warnings.push(message), processId);
  const lines = [];
  if (poolMissing(model, processId)) lines.push(`в модели нет пула с process_id ${processId} (ключ process_id в front matter)`);

  const hash = sha256(modelText);
  if (hash !== sop.meta.bpmn_sha256) {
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
    const found = new Set(sop.refs[check.kind]);
    for (const id of ids[check.kind]) if (!found.has(id)) lines.push(`раздел ${check.no}: ${check.missing} ${id}`);
    for (const id of found) if (!ids[check.kind].has(id)) lines.push(`раздел ${check.no}: ${id} - ${check.unknown}`);
  }
  return { code: lines.length ? 1 : 0, lines, warnings };
}

// Reads the SOP and the model it points to (path relative to the SOP file).
export function checkFile(sopPath) {
  const fail = (message) => ({ code: 2, lines: [message], warnings: [] });
  if (!existsSync(sopPath)) return fail(`нет файла SOP: ${sopPath}`);
  const sopText = readFileSync(sopPath, 'utf8');
  const sop = parseSop(sopText);
  const problem = frontMatterProblem(sop);
  if (problem) return fail(`${sopPath}: ${problem}`);
  const modelPath = resolve(dirname(sopPath), sop.meta.bpmn);
  if (!existsSync(modelPath)) return fail(`нет файла модели ${modelPath} (ключ bpmn в front matter ${sopPath})`);
  return checkText(sopText, readFileSync(modelPath, 'utf8'));
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (isMain) {
  const sopPath = process.argv[2];
  const { code, lines, warnings } = sopPath
    ? checkFile(sopPath)
    : { code: 2, lines: ['использование: node sop-check.mjs <путь к SOP.md>'], warnings: [] };
  for (const warning of warnings) console.error(warning);
  if (code === 2) console.error(lines.join('\n'));
  else console.log(code === 0 ? 'OK' : lines.join('\n'));
  process.exitCode = code;
}
