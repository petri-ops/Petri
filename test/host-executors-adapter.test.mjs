/**
 * MAIN-REPO-EXTRACT E4 HK-01：@petri/host-executors 宿主 adapter 契约。
 * 覆盖：旧导出面保留、pin 登记、宿主注入（PETRI_* env → kit getConfig/env/sensitiveEnvKeys）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

test('E4 host-executors：Petri 侧薄 adapter 保留旧导出面', () => {
  const registry = require(path.join(ROOT, 'host/shared-backend/compat/executors/index.js'));
  for (const key of ['registerExecutor', 'getExecutor', 'hasExecutor', 'listExecutors']) {
    assert.equal(typeof registry[key], 'function', `executors/index 缺 ${key}`);
  }
  const { RExecutor } = require(path.join(ROOT, 'host/shared-backend/compat/executors/r-executor.js'));
  const { PythonExecutor } = require(path.join(ROOT, 'host/shared-backend/compat/executors/py-executor.js'));
  const { PyPool, createPool } = require(path.join(ROOT, 'host/shared-backend/compat/executors/py-pool.js'));
  assert.equal(typeof RExecutor, 'function');
  assert.equal(typeof PythonExecutor, 'function');
  assert.equal(typeof PyPool, 'function');
  assert.equal(typeof createPool, 'function');
  assert.equal(new RExecutor().name, 'r');
  assert.equal(new PythonExecutor().name, 'python');
});

test('E4 host-executors：host/packages/host-executors 符号链接 + pin 登记 preview 包', () => {
  const linkPath = path.join(ROOT, 'host/packages/host-executors');
  assert.equal(fs.lstatSync(linkPath).isSymbolicLink(), true);
  const pkg = readJson('host/packages/host-executors/package.json');
  assert.equal(pkg.name, '@petri/host-executors');
  assert.equal(pkg.private, true);
  const pin = readJson('host-sdk-repo.pin.json');
  assert.equal(pin.packages['@petri/host-executors'], pkg.version);
  assert.equal(pin.commit, require('node:child_process').execFileSync('git', ['-C', path.join(ROOT, pin.repo), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
});

test('E4 host-executors：宿主注入 config/env/sensitiveEnvKeys 经 adapter 到达 kit', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-e4-rhome-'));
  const rBinDir = path.join(tmp, 'bin');
  fs.mkdirSync(rBinDir, { recursive: true });
  const rName = require(path.join(ROOT, 'host/packages/host-executors/lib/runtime-paths.js')).getRuntimeBinName('r');
  fs.writeFileSync(path.join(rBinDir, rName), '#!/bin/sh\n', { mode: 0o755 });

  const prevRHome = process.env.PETRI_R_HOME;
  const prevPool = process.env.PY_POOL_SIZE;
  const prevToken = process.env.PETRI_LOCAL_REQUEST_TOKEN;
  process.env.PETRI_R_HOME = tmp;
  process.env.PY_POOL_SIZE = '3';
  process.env.PETRI_LOCAL_REQUEST_TOKEN = 'tok-e4';
  try {
    const { RExecutor } = require(path.join(ROOT, 'host/shared-backend/compat/executors/r-executor.js'));
    assert.equal(new RExecutor().binPath, path.join(rBinDir, rName));

    const kit = require(path.join(ROOT, 'host/packages/host-executors/index.js'));
    assert.equal(String(kit.getConfig().poolSize), '3');
    assert.equal(kit.getConfig().runTimeoutMs, '30000');

    const { sanitizeChildEnv } = require(path.join(ROOT, 'host/packages/host-executors/lib/child-env.js'));
    const { env, stripped } = sanitizeChildEnv();
    assert.equal(Object.prototype.hasOwnProperty.call(env, 'PETRI_LOCAL_REQUEST_TOKEN'), false);
    assert.ok(stripped.includes('PETRI_LOCAL_REQUEST_TOKEN'));
  } finally {
    if (prevRHome === undefined) delete process.env.PETRI_R_HOME; else process.env.PETRI_R_HOME = prevRHome;
    if (prevPool === undefined) delete process.env.PY_POOL_SIZE; else process.env.PY_POOL_SIZE = prevPool;
    if (prevToken === undefined) delete process.env.PETRI_LOCAL_REQUEST_TOKEN; else process.env.PETRI_LOCAL_REQUEST_TOKEN = prevToken;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
