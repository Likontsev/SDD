#!/usr/bin/env node
// process-snapshot: writes the snapshot of the BPMN model next to a SOP as <name>.process.json.
// Usage: node process-snapshot.mjs <path to SOP.md>
// Exit codes: 0 - file written, 2 - SOP, front matter or model cannot be read.
// Messages name paths given on the command line and key names, never values from the files.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { buildSnapshot, parseSop } from './sop-check.mjs';

// The process.json path comes from the SOP path only, never from file content.
function processJsonPath(sopPath) {
  return sopPath.endsWith('.md') ? `${sopPath.slice(0, -'.md'.length)}.process.json` : `${sopPath}.process.json`;
}

function writeSnapshot(sopPath) {
  const sop = parseSop(readFileSync(sopPath, 'utf8'));
  const model = JSON.parse(readFileSync(resolve(dirname(sopPath), sop.meta.bpmn), 'utf8').replace(/^﻿/, ''));
  const { process_id: processId, bpmn, bpmn_sha256: bpmnSha256 } = sop.meta;
  const content = {
    process_id: processId, bpmn, bpmn_sha256: bpmnSha256,
    snapshot: buildSnapshot(model, processId), facts: [], questions: [],
  };
  const path = processJsonPath(sopPath);
  writeFileSync(path, `${JSON.stringify(content, null, 2)}\n`);
  return { code: 0, lines: [path] };
}

const sopPath = process.argv[2];
let result;
try {
  result = writeSnapshot(sopPath);
} catch (error) {
  // A model with an unexpected node structure ends up here. The stack is not useful to the reader.
  result = { code: 2, lines: [`${sopPath}: SOP или модель не читаются (${error.name})`] };
}
if (result.code === 0) console.log(result.lines.join('\n'));
else console.error(result.lines.join('\n'));
process.exitCode = result.code;
