/**
 * P0-3 单一 SQLite 句柄、零 ALTER 噪音与有序关停 — HK-01 回归测试（先红后绿）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('P0-3 connection.js：不再抢注 SIGINT/SIGTERM 直接 process.exit(0)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server/db/connection.js'), 'utf8');
  assert.doesNotMatch(src, /process\.once\(['"]SIGINT['"]/);
  assert.doesNotMatch(src, /process\.once\(['"]SIGTERM['"]/);
  assert.match(src, /process\.once\(['"]exit['"]/);
});

test('P0-3 agent-task-store：复用 connection.js 唯一 DB 句柄且二次加载零 duplicate column 警告', () => {
  const storeSrc = fs.readFileSync(path.join(ROOT, 'server/agent-task-store.js'), 'utf8');
  assert.match(storeSrc, /require\(['"]\.\/db\/connection['"]\)\.getDatabase\(\)/);
  assert.doesNotMatch(storeSrc, /openDatabase\(config\.dbPath/);
  assert.match(storeSrc, /PRAGMA table_info\(tasks\)/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p03-store-'));
  const dbFile = path.join(dir, 'petri.db');
  try {
    const script = `
      const s = require(${JSON.stringify(path.join(ROOT, 'server/agent-task-store.js'))});
      const c = require(${JSON.stringify(path.join(ROOT, 'server/db/connection.js'))});
      c.getDatabase().close();
      let closedObserved = false;
      try { s.getAgentTask('nonexistent'); } catch (e) { closedObserved = /not open/i.test(String(e && e.message)); }
      if (!closedObserved) process.exit(9);
    `;
    const env = { ...process.env, PETRI_DB_PATH: dbFile, PETRI_LOCAL_DATA_DIR: dir };
    // 首启建表 + 二次启：均不得打印 duplicate column name，且共用唯一句柄
    execFileSync(process.execPath, ['-e', script], { env, encoding: 'utf8' });
    const out2 = execFileSync(process.execPath, ['-e', script], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    assert.doesNotMatch(out2, /duplicate column name/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P0-3 exit-lifecycle：先排水 httpServer → 再跑 onShutdown → 再 checkpoint & db.close → exit(0)，且幂等', async () => {
  const { installBackendExitLifecycle } = require(path.join(ROOT, 'server/boot/exit-lifecycle.js'));
  const processRef = new EventEmitter();
  const order = [];
  const db = {
    pragma(q) { order.push(`pragma:${q}`); },
    close() { order.push('db.close'); },
  };
  const httpServer = {
    close(cb) { order.push('http.close'); if (cb) cb(); },
  };
  const exits = [];
  const { shutdown } = installBackendExitLifecycle({
    db,
    getHttpServer: () => httpServer,
    onShutdown: async (reason) => { order.push(`onShutdown:${reason}`); },
    processRef,
    state: { installed: false },
    log: () => {},
    logWarn: () => {},
    exit: (code) => { order.push(`exit:${code}`); exits.push(code); },
    scheduleTimeout: () => ({ unref() {} }),
  });
  assert.equal(typeof shutdown, 'function');
  shutdown('http_shutdown');
  // 并发再次触发必须幂等不重跑
  shutdown('SIGTERM');
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(order, [
    'http.close',
    'onShutdown:http_shutdown',
    'pragma:wal_checkpoint(TRUNCATE)',
    'db.close',
    'exit:0',
  ]);
  assert.deepEqual(exits, [0]);
});

test('P0-3 server-main 与 /_internal/shutdown：复用 exit-lifecycle 并清理 MCP 与后台进程', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'server/server-main.js'), 'utf8');
  const routeSrc = fs.readFileSync(path.join(ROOT, 'server/routes/index.js'), 'utf8');
  assert.match(mainSrc, /closeAll/);
  assert.match(mainSrc, /terminateAllBackgroundProcesses/);
  assert.match(mainSrc, /app\.locals\.gracefulShutdown/);
  assert.match(routeSrc, /req\.app\.locals\.gracefulShutdown|app\.locals\.gracefulShutdown/);
});
