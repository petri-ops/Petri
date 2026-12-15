/**
 * KERNEL-REPO-EXTRACT 门禁测试：Petri pin 与本地独立仓 petri-kernel 单源挂载一致。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('kernel-repo pin gate：pin schema、本地符号链接与冻结哈希一致', () => {
  const pin = JSON.parse(fs.readFileSync(path.join(ROOT, 'kernel-repo.pin.json'), 'utf8'));
  assert.equal(pin.schemaVersion, 1);
  assert.equal(pin.kind, 'kernel-repo-pin');
  assert.equal(pin.repo, '../petri-kernel');
  assert.match(pin.commit, /^[0-9a-f]{40}$/);
  assert.ok(pin.packages && Object.keys(pin.packages).length === 12);
  const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-repo-pin-gate.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.match(run.stdout, /\[kernel-repo-pin\] PASS/);
});
