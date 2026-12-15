import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSnapshot } from './sop-check.mjs';
import { SECTIONS, filterLevel } from './sop-impact.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const exampleDir = join(here, '..', 'references', 'example');
const exampleModel = readFileSync(join(exampleDir, 'refund_process.json'), 'utf8');
const exampleCompanion = readFileSync(join(exampleDir, 'refund_process.process.json'), 'utf8');

test('sections: the table keeps the rows of the spec', () => {
  assert.deepEqual(SECTIONS.task, [8, 12]);
  assert.deepEqual(SECTIONS.lane, [5, 8, 12]);
  assert.deepEqual(SECTIONS.gateway, [8, 9]);
  assert.deepEqual(SECTIONS.boundary, [10]);
  assert.deepEqual(SECTIONS.timer, [10, 12]);
  assert.deepEqual(SECTIONS.data_inputs, [7, 8]);
  assert.deepEqual(SECTIONS.data_outputs, [8, 11]);
  assert.deepEqual(SECTIONS.pool, [1]);
});

test('level 1 drops sections 3, 4, 6, 10, 12, 13, 14', () => {
  assert.deepEqual(filterLevel([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], 1), [1, 2, 5, 7, 8, 9, 11, 15]);
  assert.deepEqual(filterLevel([5, 8, 12], 1), [5, 8]);
});

test('level 2 keeps every section', () => {
  assert.deepEqual(filterLevel([5, 8, 12], 2), [5, 8, 12]);
  assert.deepEqual(filterLevel([10], 2), [10]);
});

test('nothing left after the level filter gives section 8', () => {
  assert.deepEqual(filterLevel([10, 12], 1), [8]);
  assert.deepEqual(filterLevel([6], 1), [8]);
  assert.deepEqual(filterLevel([], 2), [8]);
});
