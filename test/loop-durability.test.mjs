/**
 * P0-2 循环持久性与状态完整性 — HK-01 回归测试（先红后绿）。
 * 覆盖：
 *  1) saveContextCheckpoint 唯一三元组 (project_id, conversation_id, source_digest) 冲突不抛 UNIQUE 崩溃，
 *     更新并保留最新 checkpoint_json（保住 harnessState 恢复点）；同 checkpoint_id 篡改 digest 仍抛 immutable；
 *  2) getLatestContextCheckpoint 同毫秒写入按 rowid DESC 确定性返回最新一条；
 *  3) persistLoopIteration 不可变校验移入 db.transaction 内；persistLoopRun/updateLoopRunStatus 事务化；
 *  4) agent-runner：subagent 不写入 copilot_messages/memory_vectors/user_facts/project_chat_summaries；
 *     run_terminal 先于 task-level fallback 发射；终态清理 pendingInputQueues；
 *     agent_context_compaction 请求绕过 drainUserInput/microcompact（不吞 steering 消息）；
 *  5) context-budget-step 摘要请求透传 profileId/baseUrl（保自定义/本地端点）。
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
const { createLoopLedger } = require(path.join(ROOT, 'server/db/loop-ledger.js'));
const { runContextBudgetStep } = require(path.join(ROOT, 'server/agent-tools/context-budget-step.js'));

function makeTempLedgerDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p02-'));
  const dbPath = path.join(dir, 'test.db');
  const db = new Database(dbPath);
  const migrationsDir = path.join(ROOT, 'src', 'migrations');
  for (const f of fs.readdirSync(migrationsDir).filter((x) => x.endsWith('.sql')).sort()) {
    db.exec(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
  }
  // context_checkpoints 当前在 server/db/schema.js 建表（与 migrations 双轨），按真实 schema 补齐
  db.exec(`CREATE TABLE IF NOT EXISTS context_checkpoints (
    checkpoint_id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    source_digest TEXT NOT NULL,
    checkpoint_json TEXT NOT NULL,
    supersedes TEXT,
    created_at TEXT NOT NULL
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_context_checkpoint_conversation ON context_checkpoints(project_id, conversation_id, created_at DESC)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_context_checkpoint_source ON context_checkpoints(project_id, conversation_id, source_digest)');
  return {
    db,
    ledger: createLoopLedger({ db }),
    cleanup() {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('P0-2 saveContextCheckpoint：同三元组不同 checkpointId 不抛 UNIQUE 且保留最新 harnessState', () => {
  const { ledger, cleanup } = makeTempLedgerDb();
  try {
    const first = ledger.saveContextCheckpoint({
      checkpointId: 'cp_1',
      projectId: 'proj_a',
      conversationId: 'conv_a',
      sourceDigest: 'digest_same',
      harnessState: { step: 1 },
      createdAt: '2026-12-23T00:00:00.000Z',
    });
    assert.equal(first.harnessState.step, 1);

    const second = ledger.saveContextCheckpoint({
      checkpointId: 'cp_2',
      projectId: 'proj_a',
      conversationId: 'conv_a',
      sourceDigest: 'digest_same',
      harnessState: { step: 2 },
      supersedes: 'cp_1',
      createdAt: '2026-12-23T00:00:00.000Z',
    });
    assert.equal(second.harnessState.step, 2);

    const latest = ledger.getLatestContextCheckpoint('proj_a', 'conv_a');
    assert.equal(latest.harnessState.step, 2);

    assert.throws(() => ledger.saveContextCheckpoint({
      checkpointId: 'cp_1',
      projectId: 'proj_a',
      conversationId: 'conv_a',
      sourceDigest: 'digest_changed',
      createdAt: '2026-12-23T00:00:01.000Z',
    }), /context_checkpoint_immutable/);
  } finally {
    cleanup();
  }
});

test('P0-2 getLatestContextCheckpoint：同毫秒时间戳按 rowid DESC 确定性取最新一条', () => {
  const { ledger, cleanup } = makeTempLedgerDb();
  try {
    const ts = '2026-12-23T01:00:00.000Z';
    ledger.saveContextCheckpoint({
      checkpointId: 'cp_ms_1',
      projectId: 'proj_b',
      conversationId: 'conv_b',
      sourceDigest: 'd1',
      harnessState: { seq: 1 },
      createdAt: ts,
    });
    ledger.saveContextCheckpoint({
      checkpointId: 'cp_ms_2',
      projectId: 'proj_b',
      conversationId: 'conv_b',
      sourceDigest: 'd2',
      harnessState: { seq: 2 },
      createdAt: ts,
    });
    const latest = ledger.getLatestContextCheckpoint('proj_b', 'conv_b');
    assert.equal(latest.checkpointId, 'cp_ms_2');
    assert.equal(latest.harnessState.seq, 2);
  } finally {
    cleanup();
  }
});

test('P0-2 loop-ledger：saveContextCheckpoint / persistLoopRun / updateLoopRunStatus / persistLoopIteration 均在事务内做检写', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server/db/loop-ledger.js'), 'utf8');
  assert.match(src, /function saveContextCheckpoint[\s\S]{0,400}db\.transaction/);
  assert.match(src, /function persistLoopRun[\s\S]{0,300}db\.transaction/);
  assert.match(src, /function updateLoopRunStatus[\s\S]{0,300}db\.transaction/);
  const iterMatch = src.match(/function persistLoopIteration[\s\S]{0,900}loop_iteration_immutable/);
  assert.ok(iterMatch && iterMatch[0].includes('db.transaction'), 'persistLoopIteration 的不可变 SELECT 必须在 db.transaction 内');
});

test('P0-2 agent-runner：subagent 禁写主会话与记忆；压缩调用绕过 steering；run_terminal 先于 fallback', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server/agent-runner.js'), 'utf8');
  assert.match(src, /kind\s*!==\s*'subagent'\s*&&\s*assistantText/, 'subagent 不得写入 copilot_messages / memory_vectors / user_facts / project_chat_summaries');
  assert.match(src, /agent_context_compaction/, 'resilientCallChatProvider 必须跳过压缩摘要请求的 steering/microcompact');
  const termIdx = src.indexOf("event: 'run_terminal'");
  const fbIdx = src.indexOf('maybeLaunchTaskLevelFallback(');
  assert.ok(termIdx > 0 && fbIdx > 0 && termIdx < fbIdx, 'run_terminal 必须先于 task-level fallback 发射');
  assert.match(src, /finally[\s\S]{0,300}drainUserInput\(taskId\)/, '终态必须清理残留 pendingInputQueues');
});

test('P0-2 context-budget-step：摘要调用透传 profileId 与 baseUrl', async () => {
  let capturedOptions = null;
  const messages = [
    { role: 'system', content: 'sys' },
    ...Array.from({ length: 12 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `msg-${i} ` + 'x'.repeat(2500),
    })),
  ];
  await runContextBudgetStep({
    messages,
    loopContextWindow: 4000,
    reqMaxTokens: 512,
    toolDefinitionsTokens: 0,
    modelName: 'local-model',
    profileId: 'prof_local_1',
    baseUrl: 'http://127.0.0.1:11434/v1',
    providerName: 'ollama',
    apiKey: '',
    userId: 'u1',
    activeConvId: 'c1',
    iter: 1,
    callChatProvider: async (_p, _k, _b, _t, _onEv, opts) => {
      capturedOptions = opts;
      return { choices: [{ message: { content: '摘要正文' } }] };
    },
  });
  assert.deepEqual(capturedOptions, { profileId: 'prof_local_1', baseUrl: 'http://127.0.0.1:11434/v1' });
});
