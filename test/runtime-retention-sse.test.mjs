/**
 * P2-3 — 运行时卫生：tool_jobs 留存先删 FS 再删 DB + 项目级目录清理、
 * /api/workspaces/:id/file 流式读取、event-bus 死 SSE 连接剔除契约测试。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import Database from 'better-sqlite3';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const { retentionSweep } = require(path.join(ROOT, 'server/helpers/task/tool-jobs-retention.js'));
const eventBus = require(path.join(ROOT, 'server/helpers/runtime/event-bus.js'));

test('P2-3① retentionSweep 支持项目级 resolveJobDir，且 FS 删除失败时保留 DB 行等待重试', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p2-3-ret-'));
  const db = new Database(':memory:');
  try {
    db.exec('CREATE TABLE tool_jobs (id TEXT PRIMARY KEY, project_id TEXT, status TEXT, created_at INTEGER, is_public INTEGER DEFAULT 0)');
    const oldTs = Date.now() - 100 * 86400000;
    const projJobDir = path.join(tmp, 'projA', 'results', 'jobs', 'j1');
    fs.mkdirSync(projJobDir, { recursive: true });
    fs.writeFileSync(path.join(projJobDir, 'out.txt'), 'data');

    db.prepare('INSERT INTO tool_jobs VALUES (?,?,?,?,0)').run('j1', 'projA', 'completed', oldTs);
    db.prepare('INSERT INTO tool_jobs VALUES (?,?,?,?,0)').run('j2', 'projB', 'completed', oldTs);

    const origRm = fs.rmSync;
    fs.rmSync = (target, opts) => {
      if (String(target).includes('j2')) throw new Error('EBUSY');
      return origRm(target, opts);
    };
    try {
      const report = retentionSweep({
        db,
        retentionDays: 30,
        jobsDir: path.join(tmp, 'global'),
        resolveJobDir: (row) => (row.project_id === 'projA' ? projJobDir : null),
      });
      assert.equal(report.deleted, 1);
      assert.deepEqual(report.ids, ['j1']);
      assert.equal(report.dirFailures, 1);
      assert.equal(fs.existsSync(projJobDir), false, '项目级目录应被清理');
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM tool_jobs WHERE id='j2'").get().n, 1, 'FS 失败时保留 DB 行避免孤儿');
    } finally {
      fs.rmSync = origRm;
    }
  } finally {
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P2-3② server/routes/files.js 使用 createReadStream 流式读取替代 readFileSync', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server/routes/files.js'), 'utf8');
  assert.doesNotMatch(src, /res\.send\(fs\.readFileSync\(target\)\)/);
  assert.match(src, /fs\.createReadStream\(target\)/);
});

test('P2-3③ event-bus 广播与心跳自动剔除死连接（防止 clients Set 无限泄漏）', async () => {
  const before = eventBus.clientCount();
  const throwingRes = {
    destroyed: false,
    writableEnded: false,
    write() { throw new Error('EPIPE'); },
  };
  const endedRes = {
    destroyed: false,
    writableEnded: true,
    write() {},
  };
  eventBus.registerClient(throwingRes);
  eventBus.registerClient(endedRes);
  assert.equal(eventBus.clientCount(), before + 2);
  eventBus.publishInvalidation('jobs', { ok: true });
  assert.equal(eventBus.clientCount(), before, 'write 失败或已结束的连接必须在广播时被剔除');

  let hbCalls = 0;
  const flakyRes = {
    destroyed: false,
    writableEnded: false,
    write() { hbCalls += 1; throw new Error('broken pipe'); },
  };
  eventBus.registerClient(flakyRes);
  const stop = eventBus.startHeartbeat(10);
  await new Promise((r) => setTimeout(r, 35));
  stop();
  assert.ok(hbCalls >= 1);
  assert.equal(eventBus.clientCount(), before, '心跳 write 抛错的连接必须被清理');
});
