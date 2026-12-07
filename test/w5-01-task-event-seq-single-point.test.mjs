/**
 * W5-01 — 事件流 seq 分配收归 store 单点（repair-roadmap-2026-12-07 §W5-01 · HK-01）。
 *
 * 缺陷（2026-12-06 审查实测）：子 agent 终态投递父任务流时，调用方用**子任务**流末 seq
 * 写**父任务**流（agent-runner child_finished 旧实现）——父流水位被子 seq 抬高，
 * 订阅者 afterSeq 水位之后的增量与终态查不出、审批请求走同一条流会挂起。
 *
 * 契约（appendAgentTaskEventAuto，seq 单点）：
 *  1) 父流 seq 连续（目标任务 MAX(seq)+1，不因源任务 seq 而跳变）；
 *  2) 水位正确：afterSeq=旧水位之后能查到新事件（不丢失）；
 *  3) 唯一索引兜底：显式 seq 碰撞写仍原子重分配（appendAgentTaskEvent 既有语义不回归）。
 * 测试形态：临时库 + migrations 自举（同 block109 先例），直连 store（同步 API）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require_ = createRequire(import.meta.url);

// DB 自举（临时库 + src/migrations 全量，PETRI_DB_PATH 须在 require store 前生效）
{
  const Database = require_(path.join(ROOT, 'core/petri-server/node_modules/better-sqlite3'));
  const tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'w5-01-seq-db-'));
  const db = new Database(path.join(tempDbDir, 'petri.db'));
  const migrationsDir = path.join(ROOT, 'src', 'migrations');
  for (const f of fs.readdirSync(migrationsDir).filter((x) => x.endsWith('.sql')).sort()) {
    db.exec(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
  }
  db.close();
  process.env.PETRI_DB_PATH = path.join(tempDbDir, 'petri.db');
  process.on('exit', () => {
    try { fs.rmSync(tempDbDir, { recursive: true, force: true }); } catch { /* Windows 句柄延迟释放 */ }
  });
}

const store = require_(path.join(ROOT, 'core/petri-server/agent-task-store.js'));

function seqsOf(taskId) {
  return store.getAgentTaskEventsSince(taskId, 0, 5000).map((e) => Number(e.seq)).sort((a, b) => a - b);
}

test('W5-01 契约 1：父流 seq 连续——appendAgentTaskEventAuto 按目标任务分配，不继承源任务 seq', () => {
  const parent = store.createAgentTask({ status: 'running', agentStatus: 'running', userId: 'u-w51', params: {} }).taskId;
  const child = store.createAgentTask({ status: 'running', agentStatus: 'running', userId: 'u-w51', params: { parentTaskId: parent } }).taskId;

  // 子流跑到 seq 7（模拟长子任务）；父流只有 seq 1
  for (let i = 1; i <= 7; i += 1) store.appendAgentTaskEvent(child, i, 'tool_call', { i });
  store.appendAgentTaskEvent(parent, 1, 'token_budget', { phase: 'start' });

  // 旧缺陷形态等价断言：若用子流末 seq+1（=8）写父流，父流水位跳到 8（seq 2..7 空洞）
  // ——本契约钉住新实现：auto 分配 = 父流 MAX+1 = 2。
  store.appendAgentTaskEventAuto(parent, 'child_finished', { event: 'child_finished', childTaskId: child });
  const parentSeqs = seqsOf(parent);
  assert.deepEqual(parentSeqs, [1, 2], `父流必须连续 [1,2]（实读 ${JSON.stringify(parentSeqs)}）`);

  // 契约 2：水位正确——旧水位 1 之后能查到 child_finished（不丢）
  const since = store.getAgentTaskEventsSince(parent, 1, 500);
  assert.equal(since.length, 1);
  assert.equal(since[0].eventType, 'child_finished');
  assert.equal(since[0].seq, 2);
});

test('W5-01 契约 3：显式 seq 碰撞写仍原子重分配（既有兜底不回归）', () => {
  const t = store.createAgentTask({ status: 'running', agentStatus: 'running', userId: 'u-w51', params: {} }).taskId;
  store.appendAgentTaskEvent(t, 1, 'tool_call', { a: 1 });
  store.appendAgentTaskEvent(t, 1, 'token_budget', { b: 2 }); // 碰撞 → 自动 max+1
  const seqs = seqsOf(t);
  assert.deepEqual(seqs, [1, 2], `碰撞写重分配后 seq 连续（实读 ${JSON.stringify(seqs)}）`);
});
