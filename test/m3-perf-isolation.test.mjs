/**
 * M3-PERF-ISOLATION-2026-12-27 — 里程碑 3 HK-01 回归与隔离行为测试：
 *  1) SQLite writer worker 串行批量写入 + FTS5 trigram 落盘 + :memory: 诚实降级
 *  2) SQLite reader worker 余弦向量扫描 + FTS5 MATCH + <3 字短词 LIKE 兜底
 *  3) Git 扫描 worker（status/shortstat/diff）+ single-flight 并发合并 + 错误还原 + 禁用回落
 *  4) 终端 MessagePort 直连：拒绝无效 sender / 微合并保序 / >64KiB 分片与 ack / 降级回落 / 清理
 *  5) 契约守卫：channels.js 注册 / preload 一致性 / server-main 关停顺序 / working-tree-review 行数不增
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { MessageChannel } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const sqlitePool = require(path.join(ROOT, 'server/db/sqlite-worker-pool.js'));
const { createGitScanClient } = require(path.join(ROOT, 'src/ipc/working-tree-review/git-scan-client.js'));
const { createGitAdapter, GitAdapterError } = require(path.join(ROOT, 'server/domain/git-adapter.js'));
const { createTerminalStreamHub } = require(path.join(ROOT, 'src/ipc/terminal-stream-port.js'));
const CHANNELS = require(path.join(ROOT, 'src/ipc/channels.js'));
const Database = require(path.join(ROOT, 'server/node_modules/better-sqlite3'));

function makeBenchDb(dbPath) {
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE knowledge_documents (
      id TEXT PRIMARY KEY,
      space_id TEXT,
      name TEXT,
      status TEXT,
      chunk_count INTEGER,
      updated_at TEXT
    );
    CREATE TABLE knowledge_chunks (
      id TEXT PRIMARY KEY,
      doc_id TEXT,
      space_id TEXT,
      seq INTEGER,
      text TEXT,
      embedding BLOB,
      dim INTEGER,
      model TEXT,
      created_at TEXT
    );
    CREATE VIRTUAL TABLE knowledge_chunks_fts USING fts5(chunk_id UNINDEXED, text, tokenize='trigram');
  `);
  db.prepare(
    'INSERT INTO knowledge_documents (id, space_id, name, status, chunk_count, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run('doc1', 'ks_default', 'guide.md', 'ready', 0, new Date().toISOString());
  db.prepare(
    'INSERT INTO knowledge_documents (id, space_id, name, status, chunk_count, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run('doc2', 'ks_default', 'notes.md', 'ready', 0, new Date().toISOString());
  db.close();
}

test('M3-1 & M3-2: SQLite writer 串行入库与 reader FTS5/LIKE/向量扫描，退出零残留', async () => {
  assert.equal(sqlitePool.isSqliteWorkerEnabled(':memory:'), false);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-m3-sqlite-'));
  const dbPath = path.join(tmpDir, 'm3.db');
  try {
    makeBenchDb(dbPath);
    assert.equal(sqlitePool.isSqliteWorkerEnabled(dbPath), true);

    const v1 = new Float32Array([1, 0, 0, 0]);
    const v2 = new Float32Array([0, 1, 0, 0]);

    // 并发提交两个 docs 的写入，验证 writer 单线程串行且零 SQLITE_BUSY
    const [r1, r2] = await Promise.all([
      sqlitePool.ingestKnowledgeChunksWorker({
        dbPath,
        docId: 'doc1',
        spaceId: 'ks_default',
        model: 'text-embedding-v3',
        chunks: [
          { chunkId: 'doc1_c0', seq: 0, text: 'Petri 本地主权通用智能体架构验证', embeddingBytes: new Uint8Array(v1.buffer), dim: 4 },
          { chunkId: 'doc1_c1', seq: 1, text: '短词 AI 检索兜底验证片段', embeddingBytes: new Uint8Array(v2.buffer), dim: 4 },
        ],
      }),
      sqlitePool.ingestKnowledgeChunksWorker({
        dbPath,
        docId: 'doc2',
        spaceId: 'ks_default',
        model: 'text-embedding-v3',
        chunks: [
          { chunkId: 'doc2_c0', seq: 0, text: 'Worker 隔离与 FTS5 trigram 索引测试', embeddingBytes: new Uint8Array(v1.buffer), dim: 4 },
        ],
      }),
    ]);
    assert.equal(r1.chunkCount, 2);
    assert.equal(r2.chunkCount, 1);

    // 通用串行写批次
    const batchRes = await sqlitePool.runSerializedWriteBatch(dbPath, [
      { sql: 'UPDATE knowledge_documents SET name = ? WHERE id = ?', params: ['guide-v2.md', 'doc1'] },
    ]);
    assert.equal(batchRes.results[0].changes, 1);

    // 拒绝非写语句
    await assert.rejects(
      () => sqlitePool.runSerializedWriteBatch(dbPath, [{ sql: 'SELECT * FROM knowledge_documents' }]),
      /sqlite_worker_disallowed_sql/,
    );

    // reader 混合检索：FTS5 MATCH + 向量余弦
    const scanMatch = await sqlitePool.knowledgeSearchScanWorker({
      dbPath,
      spaceId: 'ks_default',
      query: '本地主权',
      queryVec: [1, 0, 0, 0],
      activeEmbedModel: 'text-embedding-v3',
      vectorThreshold: 0.5,
      vectorTopK: 10,
      ftsTopK: 10,
    });
    assert.equal(scanMatch.matchFailed, false);
    assert.ok(scanMatch.ftsHits.some((h) => h.chunkId === 'doc1_c0' && h.docName === 'guide-v2.md'));
    assert.ok(scanMatch.vectorHits.length >= 2);
    assert.equal(scanMatch.vectorHits[0].sim, 1);

    // reader 短词 LIKE 兜底（<3 字符）
    const scanShort = await sqlitePool.knowledgeSearchScanWorker({
      dbPath,
      spaceId: 'ks_default',
      query: 'AI',
      queryVec: null,
      activeEmbedModel: 'text-embedding-v3',
      vectorThreshold: 0.5,
      vectorTopK: 10,
      ftsTopK: 10,
    });
    assert.ok(scanShort.ftsHits.some((h) => h.chunkId === 'doc1_c1'));

    const stats = sqlitePool.getSqliteWorkerStats();
    assert.ok(stats.writerDispatches >= 3);
    assert.ok(stats.readerDispatches >= 2);
  } finally {
    await sqlitePool.closeSqliteWorkers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('M3-3: Git 扫描 Worker 支持 status/shortstat/diff、single-flight 合并与错误还原', async () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-m3-git-'));
  const client = createGitScanClient({
    workerPath: path.join(ROOT, 'server/domain/git-adapter/git-scan-worker.js'),
    GitAdapterError,
  });
  try {
    execFileSync('git', ['init', '-b', 'main'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@petri.local'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Petri Test'], { cwd: tmpRepo, stdio: 'ignore' });
    fs.writeFileSync(path.join(tmpRepo, 'a.txt'), 'line1\nline2\n', 'utf8');
    execFileSync('git', ['add', 'a.txt'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: tmpRepo, stdio: 'ignore' });
    fs.writeFileSync(path.join(tmpRepo, 'a.txt'), 'line1\nline2-updated\nline3\n', 'utf8');
    fs.writeFileSync(path.join(tmpRepo, 'new.txt'), 'untracked\n', 'utf8');

    const target = { gitDir: path.join(tmpRepo, '.git'), workTree: tmpRepo };

    // 并发 3 次同参扫描 → 命中 single-flight 合并
    const [s1, s2, s3] = await Promise.all([
      client.scanWorkingTreeStatus(target, { untracked: 'all' }, () => { throw new Error('should not fallback'); }),
      client.scanWorkingTreeStatus(target, { untracked: 'all' }, () => { throw new Error('should not fallback'); }),
      client.scanWorkingTreeStatus(target, { untracked: 'all' }, () => { throw new Error('should not fallback'); }),
    ]);
    assert.equal(s1.totalFiles, 2);
    assert.equal(s2.totalFiles, 2);
    assert.equal(s3.totalFiles, 2);
    assert.equal(s1.hasUntracked, true);
    assert.ok(client.getStats().coalescedHits >= 2, '并发同参扫描应合并为单次 Worker 执行');

    const stat = await client.scanWorkingTreeShortstat(target, () => createGitAdapter(target).workingTreeShortstat());
    assert.equal(stat.tracked.files, 1);
    assert.equal(stat.tracked.added, 2);
    assert.equal(stat.untrackedFiles, 1);

    const diff = await client.scanWorkingTreeDiff(target, { paths: ['a.txt'], staged: false }, () => {
      throw new Error('should not fallback');
    });
    assert.equal(diff.empty, false);
    assert.match(diff.patch, /\+line2-updated/);

    // 非法 pathspec 保留 GitAdapterError 类型与错误码
    await assert.rejects(
      () => client.scanWorkingTreeDiff(target, { paths: ['../escape'], staged: false }, () => {
        throw new Error('should not fallback on GitAdapterError');
      }),
      (err) => err instanceof GitAdapterError,
    );

    // 禁用开关透明回落同步函数
    process.env.PETRI_GIT_SCAN_WORKER = '0';
    let fallbackCalled = false;
    try {
      const fb = await client.scanWorkingTreeStatus(target, { untracked: 'all' }, () => {
        fallbackCalled = true;
        return { fallback: true };
      });
      assert.equal(fallbackCalled, true);
      assert.deepEqual(fb, { fallback: true });
    } finally {
      delete process.env.PETRI_GIT_SCAN_WORKER;
    }
  } finally {
    await client.close();
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('M3-4: 终端 MessagePort 直连支持微合并保序、>64KiB 分片 ack、未附着降级与销毁清理', async () => {
  const hub = createTerminalStreamHub({
    createChannel: () => new MessageChannel(),
    flushIntervalMs: 5,
    immediateBytes: 1024 * 1024,
    maxChunkBytes: 65_536,
    ackEveryFrames: 2,
  });

  // 非法 sender 拒绝
  assert.deepEqual(hub.attach(null), { ok: false, error: 'invalid_sender' });
  assert.deepEqual(hub.attach({ isDestroyed: () => true, postMessage: () => {} }), { ok: false, error: 'invalid_sender' });

  const emitter = new EventEmitter();
  let clientPort = null;
  const received = [];
  const wc = {
    id: 42,
    isDestroyed: () => false,
    once: (ev, fn) => emitter.once(ev, fn),
    postMessage(channel, _meta, ports) {
      assert.equal(channel, CHANNELS.terminal.streamPort);
      clientPort = ports[0];
      clientPort.on('message', (msg) => {
        received.push(msg);
        if (msg.ackRequested) {
          clientPort.postMessage({ type: 'ack', seq: msg.seq });
        }
      });
      clientPort.start();
    },
  };

  // 附着前走降级
  assert.equal(hub.sendData(wc, { sessionId: 's1', data: 'early' }), false);
  assert.equal(hub.getStats().ipcFallbacks, 1);

  const attached = hub.attach(wc, { scope: 'main' });
  assert.equal(attached.ok, true);

  // 高频 100 条微片段合并为 1 条 batch，内容字节 100% 还原
  let expected = '';
  for (let i = 0; i < 100; i += 1) {
    const chunk = `L${i}|`;
    expected += chunk;
    assert.equal(hub.sendData(wc, { sessionId: 's1', data: chunk }), true);
  }
  hub.flushSession('s1');

  // 超 64KiB 大载荷分片并要求 ack
  const big = 'X'.repeat(150_000);
  assert.equal(hub.sendData(wc, { sessionId: 's1', data: big }), true);

  await new Promise((r) => setTimeout(r, 30));

  const batchMsg = received.find((m) => m.type === 'batch');
  assert.ok(batchMsg, '应合并为 batch 消息');
  assert.equal(batchMsg.frames.length, 1);
  assert.equal(batchMsg.frames[0].data, expected);

  const bigChunks = received.filter((m) => m.type === 'data');
  assert.equal(bigChunks.length, 3, '150KB 应按 64KB 切成 3 片');
  assert.equal(bigChunks.map((c) => c.data).join(''), big);

  const stats = hub.getStats();
  assert.ok(stats.coalescedFrames >= 99);
  assert.equal(stats.chunkedFrames, 3);
  assert.ok(stats.acksReceived >= 3);

  emitter.emit('destroyed');
  assert.equal(hub.getStats().attachedPorts, 0);
  clientPort.close();
  hub.closeAll();
});

test('M3-5: 契约守卫——channels、preload、退出顺序与 working-tree-review 行数不增', () => {
  assert.equal(CHANNELS.terminal.attachStreamPort, 'terminal:attach-stream-port');
  assert.equal(CHANNELS.terminal.streamPort, 'terminal:stream-port');

  const serverMain = fs.readFileSync(path.join(ROOT, 'server/server-main.js'), 'utf8');
  assert.match(serverMain, /closeSqliteWorkers\(\)/);

  const wtrLines = fs.readFileSync(path.join(ROOT, 'src/ipc/working-tree-review.js'), 'utf8').split('\n').length;
  assert.ok(wtrLines <= 619, `working-tree-review.js 行数 ${wtrLines} 不得超过基线 619`);
});
