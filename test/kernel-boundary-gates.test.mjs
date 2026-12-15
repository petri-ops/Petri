/**
 * 统一边界门禁测试入口：内核零宿主依赖 + adapter 注入边界（正例 + 注入负例）。
 * S6–S9 中重复的边界门禁用例已合并到本文件。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('统一边界入口：kernel 74+ / adapter 38+ / host SDK 34+ 文件均 0 违规', () => {
  const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-gates.mjs'), '--json'], {
    cwd: ROOT, encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const result = JSON.parse(run.stdout);
  assert.equal(result.ok, true);
  assert.equal(result.kernel.summary.violations.length, 0);
  assert.equal(result.adapters.summary.violations.length, 0);
  assert.equal(result.host.summary.violations.length, 0);
  assert.ok(result.kernel.summary.filesScanned >= 74);
  assert.ok(result.adapters.summary.filesScanned >= 38);
  assert.ok(result.host.summary.filesScanned >= 34);
});

test('adapter 边界负例：注入宿主 db/express require 必须 FAIL', () => {
  const script = path.join(ROOT, 'scripts/kernel-adapters-boundary-check.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-kadapters-boundary-'));
  try {
    fs.writeFileSync(path.join(tmp, 'bad.js'), "const db = require('../../../petri-server/db');\nconst express = require('express');\n");
    const bad = spawnSync(process.execPath, [script, '--json', `--root=${tmp}`], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(bad.status, 1);
    const parsed = JSON.parse(bad.stdout);
    assert.ok(parsed.violations.some((v) => v.includes('petri-server')));
    assert.ok(parsed.violations.some((v) => v.includes('express')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('统一入口导出可编程调用，且与子进程结果一致', () => {
  const mod = require(path.join(ROOT, 'scripts/kernel-boundary-gates.mjs'));
  const result = mod.runBoundaryGates();
  assert.equal(result.ok, true);
  assert.ok(result.filesScanned.kernel >= 74);
  assert.ok(result.filesScanned.adapters >= 38);
  assert.ok(result.filesScanned.host >= 34);
});
