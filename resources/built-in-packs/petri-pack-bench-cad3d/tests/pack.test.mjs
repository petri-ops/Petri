import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('petri-pack-bench-cad3d manifest + golden task + skill + result surface', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'pack.json'), 'utf8'));
  assert.equal(manifest.packId, 'petri-pack-bench-cad3d');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.schemaVersion, 2);
  assert.ok(Array.isArray(manifest.permissions));
  assert.ok(fs.existsSync(path.join(root, 'skills', 'cad3d-design-review', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(root, 'promptFragments', 'domain-guidance.md')));
  assert.ok(fs.existsSync(path.join(root, 'ui', 'result.html')));
  const task = JSON.parse(fs.readFileSync(path.join(root, 'golden', 'task.json'), 'utf8'));
  assert.ok(task.prompt.includes('[BENCH-CAD3D]'));
  assert.ok(Array.isArray(task.criteria) && task.criteria.length >= 2);
  for (const criterion of task.criteria) {
    if (criterion.path && criterion.path.startsWith('deliverables/')) sortCheck(criterion);
  }
});

function sortCheck(criterion) {
  assert.ok(criterion.kind);
}
