/**
 * LOOP-ITERATION-SEQUENCE-UNIQUE-2026-12-25 — loop_iterations (loop_run_id, sequence) 撞号兜底回归。
 *
 * 覆盖：
 *   1) 同 run 不同 iteration_id 撞 sequence → 事务内原子重分配 MAX(sequence)+1（action sequence 同步），
 *      同 iteration_id 同 hash 幂等重放，同 iteration_id 不同 hash 仍抛 loop_iteration_immutable；
 *   2) 取消后复用非终态 run（仍处于 running）从 1 重数 → 接续下一个可用序号不撞号；
 *   3) 双连接/双写入方抢写同一 (loop_run_id, sequence) → 全量落库、sequence 连续唯一；
 *   4) 负测：旧式裸 INSERT（无原子重分配）在同一表约束下必抛 UNIQUE constraint failed；
 *   5) 路由契约：POST /api/loop/iterate 的 targetSeq 校验与写入位于同一 db.transaction 内。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Database = require('better-sqlite3');
const { initSchema } = require(path.join(ROOT, 'server/db/schema.js'));
const { createLoopLedger } = require(path.join(ROOT, 'server/db/loop-ledger.js'));

function makeIsolatedDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-seq-unique-'));
  const dbPath = path.join(dir, 'petri.db');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  initSchema(db);
  const ledger = createLoopLedger({ db });
  return {
    dir,
    dbPath,
    db,
    ledger,
    close() {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function makeIteration(overrides = {}) {
  const id = overrides.iterationId || `iter-${Math.random().toString(36).slice(2, 10)}`;
  return {
    iterationId: id,
    loopRunId: overrides.loopRunId || 'run-1',
    sequence: overrides.sequence ?? 1,
    decision: overrides.decision || 'continue',
    decisionReasonCode: overrides.decisionReasonCode || 'ACTIVE_WORK',
    confidence: 0.8,
    notes: null,
    publicConclusion: overrides.publicConclusion || `step ${id}`,
    status: 'succeeded',
    hash: overrides.hash || `hash-${id}`,
    parentIterationHash: null,
    createdAt: new Date().toISOString(),
    proposedAction: overrides.proposedAction || null,
  };
}

function seedRun(ledger, loopRunId = 'run-1', status = 'running') {
  const now = new Date().toISOString();
  ledger.persistLoopRun({
    loopRunId,
    projectId: 'proj-1',
    conversationId: 'conv-side',
    automationMode: 'guided',
    loopStatus: status,
    hash: `run-hash-${loopRunId}`,
    createdAt: now,
    updatedAt: now,
  });
}

test('同 run 不同 iteration_id 撞 sequence 时原子重分配且不覆盖原行（含 action sequence 同步与幂等/不可变）', () => {
  const env = makeIsolatedDb();
  try {
    seedRun(env.ledger, 'run-collide');
    const first = env.ledger.persistLoopIteration(makeIteration({
      iterationId: 'iter-a',
      loopRunId: 'run-collide',
      sequence: 1,
      hash: 'hash-a',
    }));
    assert.equal(first.sequence, 1);

    const second = env.ledger.persistLoopIteration(makeIteration({
      iterationId: 'iter-b',
      loopRunId: 'run-collide',
      sequence: 1,
      hash: 'hash-b',
      proposedAction: {
        actionId: 'act-b',
        actionKey: 'key-b',
        actionType: 'tool_call',
        hash: 'ahash-b',
      },
    }));
    assert.equal(second.sequence, 2);
    assert.equal(env.ledger.getLoopIteration('iter-a').sequence, 1);
    assert.equal(env.ledger.getLoopAction('act-b').sequence, 2);

    // 幂等重放（同 iteration_id + 同 hash）不改号、不增行
    const replayed = env.ledger.persistLoopIteration(makeIteration({
      iterationId: 'iter-b',
      loopRunId: 'run-collide',
      sequence: 1,
      hash: 'hash-b',
    }));
    assert.equal(replayed.sequence, 2);
    assert.equal(env.ledger.listLoopIterations('run-collide').length, 2);

    // 不可变保护（同 iteration_id + 不同 hash）仍抛错
    assert.throws(
      () => env.ledger.persistLoopIteration(makeIteration({
        iterationId: 'iter-a',
        loopRunId: 'run-collide',
        sequence: 1,
        hash: 'hash-tampered',
      })),
      /loop_iteration_immutable/,
    );
  } finally {
    env.close();
  }
});

test('取消后复用非终态 run 从 1 重数时自动接续下一个可用 sequence', () => {
  const env = makeIsolatedDb();
  try {
    seedRun(env.ledger, 'run-resumed', 'running');
    env.ledger.persistLoopIteration(makeIteration({ iterationId: 'iter-1', loopRunId: 'run-resumed', sequence: 1 }));
    env.ledger.persistLoopIteration(makeIteration({ iterationId: 'iter-2', loopRunId: 'run-resumed', sequence: 2 }));

    const active = env.ledger.getActiveLoopRunForConversation('proj-1', 'conv-side');
    assert.equal(active.loopRunId, 'run-resumed');

    const resumed1 = env.ledger.persistLoopIteration(makeIteration({ iterationId: 'iter-3', loopRunId: active.loopRunId, sequence: 1 }));
    const resumed2 = env.ledger.persistLoopIteration(makeIteration({ iterationId: 'iter-4', loopRunId: active.loopRunId, sequence: 2 }));
    assert.equal(resumed1.sequence, 3);
    assert.equal(resumed2.sequence, 4);
    const seqs = env.ledger.listLoopIterations('run-resumed').map((r) => r.sequence).sort((a, b) => a - b);
    assert.deepEqual(seqs, [1, 2, 3, 4]);
  } finally {
    env.close();
  }
});

test('双写入方（两独立 SQLite 连接）交错抢写同 sequence 时全量落库且序号连续唯一', () => {
  const env = makeIsolatedDb();
  const db2 = new Database(env.dbPath);
  db2.pragma('journal_mode = WAL');
  db2.pragma('busy_timeout = 5000');
  const ledger2 = createLoopLedger({ db: db2 });
  try {
    seedRun(env.ledger, 'run-dual', 'running');
    const writes = [
      [env.ledger, 'w1-1', 1],
      [ledger2, 'w2-1', 1],
      [env.ledger, 'w1-2', 2],
      [ledger2, 'w2-2', 2],
      [env.ledger, 'w1-3', 3],
      [ledger2, 'w2-3', 3],
    ];
    for (const [writer, id, seq] of writes) {
      writer.persistLoopIteration(makeIteration({ iterationId: id, loopRunId: 'run-dual', sequence: seq }));
    }
    const all = env.ledger.listLoopIterations('run-dual', { limit: 20 });
    assert.equal(all.length, 6);
    const seqs = all.map((r) => r.sequence).sort((a, b) => a - b);
    assert.deepEqual(seqs, [1, 2, 3, 4, 5, 6]);
  } finally {
    db2.close();
    env.close();
  }
});

test('负测：恢复旧式裸 INSERT（无原子重分配）必抛 UNIQUE constraint failed', () => {
  const env = makeIsolatedDb();
  try {
    seedRun(env.ledger, 'run-neg', 'running');
    env.ledger.persistLoopIteration(makeIteration({ iterationId: 'neg-1', loopRunId: 'run-neg', sequence: 1 }));
    assert.throws(
      () => env.db.prepare(`
        INSERT INTO loop_iterations(
          iteration_id, loop_run_id, sequence,
          observed_state_digest, goal_gap_ids_json,
          decision, decision_reason_code, confidence, notes,
          public_conclusion, status, hash, parent_iteration_hash, created_at
        ) VALUES (?, ?, ?, NULL, '[]', 'continue', 'ACTIVE_WORK', 0.8, NULL, 'dup', 'succeeded', 'hash-neg-2', NULL, ?)
        ON CONFLICT(iteration_id) DO NOTHING
      `).run('neg-2', 'run-neg', 1, new Date().toISOString()),
      /UNIQUE constraint failed: loop_iterations\.loop_run_id, loop_iterations\.sequence/,
    );
  } finally {
    env.close();
  }
});

test('路由契约：POST /api/loop/iterate 的 targetSeq 校验与写入位于同一 db.transaction 内', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server/routes/harness/loop.js'), 'utf8');
  const txStart = src.indexOf('const txResult = db.transaction(() => {');
  const targetSeqIdx = src.indexOf('const targetSeq =');
  const persistIdx = src.indexOf('db.persistLoopIteration(builtIteration)');
  assert.ok(txStart > 0 && targetSeqIdx > txStart && persistIdx > targetSeqIdx);
});
