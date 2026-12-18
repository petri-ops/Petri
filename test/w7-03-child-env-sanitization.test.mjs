/**
 * W7-03 — 所有 R/Python/PTY 子进程必须剥离敏感环境变量（HK-01 红绿先行）。
 * 源码契约：执行器构造 env 时必须经 sanitizeChildEnv/childEnv，禁止 `{ ...process.env }` 裸继承。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const { sanitizeChildEnv } = require(path.join(ROOT, 'host/shared-backend/core/child-env-sanitizer.js'));

const EXECUTORS = [
  // MAIN-REPO-EXTRACT E4：执行器真源迁至 ../petri-host-sdk @petri/host-executors（Petri 侧为薄 adapter）。
  'host/packages/host-executors/lib/py-executor.js',
  'host/packages/host-executors/lib/r-executor.js',
  'host/packages/host-executors/lib/py-pool.js',
  'host/shared-backend/domain/r-libs-resolver.js',
  'src/ipc/terminal.js',
  'src/ipc/ssh-host.js',
  'host/server/mcp/ide-tools/terminal.js',
  'host/server/federation-terminal.js',
];

test('W7-03 R/Python 执行器：env 经 childEnv 剥离，不再裸继承 process.env', () => {
  for (const rel of EXECUTORS) {
    const src = read(rel);
    assert.match(src, /childEnv|sanitizeChildEnv/, `${rel} 必须走 sanitizeChildEnv`);
    assert.doesNotMatch(src, /\{\s*\.\.\.process\.env\s*\}/, `${rel} 不得裸继承 process.env`);
  }
});

test('W7-03 执行器封装：sanitize 后仍保留 R_HOME/PYTHONPATH/TERM 等运行必需变量', () => {
  const { env, stripped } = sanitizeChildEnv({
    PATH: '/usr/bin', R_HOME: '/r', PYTHONPATH: '/site', TERM: 'xterm',
    PETRI_LOCAL_REQUEST_TOKEN: 'tok', GITHUB_TOKEN: 'gh', MY_API_KEY: 'k',
  });
  assert.deepEqual(env, { PATH: '/usr/bin', R_HOME: '/r', PYTHONPATH: '/site', TERM: 'xterm' });
  assert.deepEqual(stripped.sort(), ['GITHUB_TOKEN', 'MY_API_KEY', 'PETRI_LOCAL_REQUEST_TOKEN']);
});
