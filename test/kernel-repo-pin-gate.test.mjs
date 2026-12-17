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

test('kernel-repo pin gate：三仓 pin schema、包级符号链接与冻结哈希一致', () => {
  const pin = JSON.parse(fs.readFileSync(path.join(ROOT, 'kernel-repo.pin.json'), 'utf8'));
  assert.equal(pin.schemaVersion, 1);
  assert.equal(pin.kind, 'kernel-repo-pin');
  assert.equal(pin.repo, '../petri-kernel');
  assert.match(pin.commit, /^[0-9a-f]{40}$/);
  assert.ok(pin.packages && Object.keys(pin.packages).length === 6);
  const hostPin = JSON.parse(fs.readFileSync(path.join(ROOT, 'host-sdk-repo.pin.json'), 'utf8'));
  assert.equal(hostPin.schemaVersion, 1);
  assert.equal(hostPin.kind, 'host-sdk-repo-pin');
  assert.equal(hostPin.repo, '../petri-host-sdk');
  assert.match(hostPin.commit, /^[0-9a-f]{40}$/);
  assert.ok(hostPin.packages && Object.keys(hostPin.packages).length === 7);
  assert.equal(hostPin.packages['@petri/host-executors'], '0.1.0-preview.0');
  const runtimeKitPin = JSON.parse(fs.readFileSync(path.join(ROOT, 'runtime-kit-repo.pin.json'), 'utf8'));
  assert.equal(runtimeKitPin.schemaVersion, 1);
  assert.equal(runtimeKitPin.kind, 'runtime-kit-repo-pin');
  assert.equal(runtimeKitPin.repo, '../petri-runtime-kit');
  assert.match(runtimeKitPin.commit, /^[0-9a-f]{40}$/);
  assert.ok(runtimeKitPin.packages && Object.keys(runtimeKitPin.packages).length === 1);
  const linkDir = path.join(ROOT, 'host', 'packages');
  assert.equal(fs.lstatSync(linkDir).isDirectory(), true);
  // 包级符号链接总数 = 所有 *-repo.pin.json 声明的包数之和（kernel 6 + host-sdk 7 + runtime-kit 1
  // + pack-kit 1 + shell-kit 2 + skill-kit 1 = 18；新独立仓建 pin 后自动计入）。
  const pinFiles = fs.readdirSync(ROOT).filter((name) => name.endsWith('-repo.pin.json'));
  const declared = pinFiles.reduce((sum, name) => {
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, name), 'utf8'));
    return sum + Object.keys(data.packages || {}).length;
  }, 0);
  assert.equal(fs.readdirSync(linkDir).filter((name) => fs.lstatSync(path.join(linkDir, name)).isSymbolicLink()).length, declared);
  const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-repo-pin-gate.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.match(run.stdout, /\[kernel-repo-pin\] PASS/);
});
