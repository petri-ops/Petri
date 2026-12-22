// agent-task read-model queries — extracted from agent-task-store.js (2026-12-22 LARGE-FILE-OPT)
'use strict';

function createAgentTaskReadModel({ db, stmts, getAgentTask, tryParse }) {
function getLatestPrimaryTaskForConversation(userId, conversationId) {
  if (!userId || !conversationId) return null;
  let row = null;
  try {
    row = stmts.latestPrimaryByConversation.get(userId, String(conversationId));
  } catch {
    return null;
  }
  return row ? getAgentTask(row.id) : null;
}

// BLOCK-248（Q3）— run 级统计（只读聚合）。token 只来自 `usage` 事件（每次模型调用一条），
// 工具失败 = tool_result 的 status 非 success（denied/timeout/cancelled 一并计入）；
// 耗时不由任务墙钟推算（未上报就是 null，前端显示"—"）。
function getAgentTaskTrajectoryStats(taskId) {
  if (!taskId) return null;
  const counts = {};
  let events = 0;
  try {
    for (const row of stmts.eventTypeCounts.all(taskId)) {
      const n = Number(row.n) || 0;
      counts[row.event_type] = n;
      events += n;
    }
  } catch {
    return null;
  }
  let promptTokens = 0;
  let completionTokens = 0;
  let cacheReadTokens = 0;
  let cacheCreationTokens = 0;
  const models = [];
  try {
    for (const row of stmts.eventPayloads.all(taskId, 'usage')) {
      const payload = tryParse(row.payload) || {};
      const prompt = Number(payload.promptTokens);
      const completion = Number(payload.completionTokens);
      const cacheRead = Number(payload.cacheReadTokens);
      const cacheCreation = Number(payload.cacheCreationTokens);
      if (Number.isFinite(prompt) && prompt >= 0) promptTokens += prompt;
      if (Number.isFinite(completion) && completion >= 0) completionTokens += completion;
      if (Number.isFinite(cacheRead) && cacheRead >= 0) cacheReadTokens += cacheRead;
      if (Number.isFinite(cacheCreation) && cacheCreation >= 0) cacheCreationTokens += cacheCreation;
      if (payload.model && !models.includes(String(payload.model))) models.push(String(payload.model));
    }
  } catch {
    /* 统计失败不阻塞轨迹读取：返回已聚合部分 */
  }
  let toolFailures = 0;
  try {
    for (const row of stmts.eventPayloads.all(taskId, 'tool_result')) {
      const payload = tryParse(row.payload) || {};
      const status = payload.toolResult && payload.toolResult.status;
      if (typeof status === 'string' && status && status !== 'success' && status !== 'awaiting_confirmation') {
        toolFailures += 1;
      }
    }
  } catch {
    /* 同上 */
  }
  return {
    events,
    toolCalls: counts.tool_call || 0,
    toolFailures,
    errors: counts.error || 0,
    compactions: counts.context_compacted || 0,
    promptTokens,
    completionTokens,
    cacheReadTokens,
    cacheCreationTokens,
    models,
  };
}

// BLOCK-109-CORE-ARCH P1.2（附录 A E2/E5）— 在途主任务清单（恢复的单一后端源）。
// 取代前端 localStorage petri_agent_task_* 扫描双轨：tasks.status='running' 即权威
// 在途真相（后端重启由 sweepInterruptedRunningTasks 清扫陈旧行），无 TTL 猜测。
// 子任务不在列（kind 过滤）；畸形 params 行按 json_valid 防御视为 primary
// （同 listRecentSubAgentTasks 的防御先例）。
function listInFlightPrimaryTasks(userId, conversationId) {
  const rows = db.prepare(`
    SELECT id AS taskId, status, created_at AS createdAt, params
    FROM tasks
    WHERE user_id = ? AND status = 'running'
      AND (json_valid(params) = 0
           OR COALESCE(json_extract(params, '$.kind'), 'primary') <> 'subagent')
    ORDER BY created_at DESC
  `).all(userId);
  const mapped = rows.map((row) => {
    let rowConversationId = null;
    try { rowConversationId = (JSON.parse(row.params) || {}).conversationId || null; } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
    return {
      taskId: row.taskId,
      status: row.status,
      createdAt: row.createdAt,
      conversationId: rowConversationId,
    };
  });
  if (!conversationId) return mapped;
  return mapped.filter((t) => t.conversationId === conversationId);
}

// BLOCK-109-CORE-ARCH P1（附录 A E3 裁决）— 终态 delta 合并（透明快照，非裸删）。
// 依据：①裸 delta 占 task_events 写入量 ~98.5%（BLOCK-106 实测）；②面板回放
// （subscribeAgentTask afterSeq=0 全量重放）依赖 delta 行承载流式正文/思考——
// 直接删除会丢失败运行的半截文本（P1.0 实测结论，plan 附录 A.3 补记）。
// 做法：按 iter 事件重建迭代边界，逐（迭代×类型）把 content/reasoning delta
// 合并为单条快照行（event_type 仍 'delta'、payload 形状不变 → 对回放器透明，
// 回放文本恒等），事务内删除被合并的原始行；结构 delta（tool_calls/未知形状）
// 与全部非 delta 事件原样保留。行数缩减 ≈ delta 行数 − 快照行数。
const DELTA_COALESCE_MIN_ROWS = 10;
function coalesceTaskDeltas(taskId) {
  const rows = db.prepare(
    'SELECT seq, event_type, payload FROM task_events WHERE task_id = ? ORDER BY seq'
  ).all(taskId);
  let deltaCount = 0;
  for (const r of rows) if (r.event_type === 'delta') deltaCount += 1;
  if (deltaCount < DELTA_COALESCE_MIN_ROWS) return { coalesced: 0, snapshots: 0 };

  const merged = new Map();
  const keepSeqs = new Set();
  let iteration = 0;
  for (const r of rows) {
    if (r.event_type === 'iter') { iteration += 1; continue; }
    if (r.event_type !== 'delta') continue;
    let kind = null;
    let text = '';
    try {
      const parsed = JSON.parse(r.payload);
      const delta = parsed && parsed.choices && parsed.choices[0] && parsed.choices[0].delta;
      if (!delta) { keepSeqs.add(r.seq); continue; }
      if (typeof delta.content === 'string' && delta.content.length > 0) {
        kind = 'content'; text = delta.content;
      } else if (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0) {
        kind = 'reasoning'; text = delta.reasoning_content;
      } else {
        keepSeqs.add(r.seq); // tool_calls 等结构 delta 与空 delta 原样保留
        continue;
      }
    } catch {
      keepSeqs.add(r.seq);
      continue;
    }
    const key = iteration + ':' + kind;
    merged.set(key, (merged.get(key) || '') + text);
  }
  if (merged.size === 0) return { coalesced: 0, snapshots: 0 };

  const maxSeqRow = db.prepare('SELECT MAX(seq) AS m FROM task_events WHERE task_id = ?').get(taskId);
  let nextSeq = (maxSeqRow && maxSeqRow.m ? maxSeqRow.m : 0) + 1;
  const insertSnapshot = db.prepare(
    "INSERT INTO task_events (task_id, seq, event_type, payload, created_at) VALUES (?, ?, 'delta', ?, ?)"
  );
  const deleteCoalesced = db.prepare(
    'DELETE FROM task_events WHERE task_id = ? AND event_type = \'delta\' AND seq = ?'
  );
  const run = db.transaction(() => {
    const keys = [...merged.keys()].sort((a, b) => {
      const [ai, ak] = a.split(':');
      const [bi, bk] = b.split(':');
      return (Number(ai) - Number(bi)) || (ak === bk ? 0 : ak === 'reasoning' ? -1 : 1);
    });
    for (const key of keys) {
      const [, kind] = key.split(':');
      const payload = kind === 'content'
        ? { choices: [{ delta: { content: merged.get(key) } }] }
        : { choices: [{ delta: { reasoning_content: merged.get(key) } }] };
      insertSnapshot.run(taskId, nextSeq, JSON.stringify(payload), new Date().toISOString());
      nextSeq += 1;
    }
    let coalesced = 0;
    for (const r of rows) {
      if (r.event_type !== 'delta' || keepSeqs.has(r.seq)) continue;
      deleteCoalesced.run(taskId, r.seq);
      coalesced += 1;
    }
    return { coalesced, snapshots: keys.length };
  });
  return run();
}


function countRunningAgentTasks(userId) {
  const rows = stmts.listRunning.all();
  let primary = 0;
  let subagent = 0;
  for (const row of rows) {
    if (userId && row.user_id && row.user_id !== userId) continue;
    let kind = 'primary';
    try {
      const params = JSON.parse(row.params || '{}');
      if (params && params.kind === 'subagent') kind = 'subagent';
    } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
    if (kind === 'subagent') subagent += 1;
    else primary += 1;
  }
  return { primary, subagent };
}

// BLOCK-49: list_agents 数据源——当前任务派生的全部子 agent（含终态，按派生序）
function listChildAgentTasks(parentTaskId) {
  if (!parentTaskId) return [];
  return stmts.listAll.all().map((row) => ({
    taskId: row.id,
    params: tryParse(row.params),
    status: row.status,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    error: row.error,
    userId: row.user_id || null,
    agentStatus: row.agent_status || null,
    filesChanged: tryParse(row.files_changed_json) || [],
  })).filter((task) => task.params?.kind === 'subagent' && task.params?.parentTaskId === parentTaskId);
}

// BLOCK-65 P2-c：agent 俯瞰面板数据源——该用户最近 N 个子 agent 任务
// （跨会话；只读投影 tasks 表，零第二真相）。
// UI-405 实机抓真修正：kind 过滤必须下推 SQL——曾整表 LIMIT 后再 JS 过滤
// subagent，主任务占满最近窗口时子 agent 任务被挤出俯瞰面板（🟡清偿）。
// json_valid 防御畸形 params 行（json_extract 对非法 JSON 会抛错）。
function listRecentSubAgentTasks(userId, limit = 50) {
  if (!userId) return [];
  const rows = db.prepare(
    `SELECT * FROM tasks
     WHERE user_id = ? AND json_valid(params) = 1 AND json_extract(params, '$.kind') = 'subagent'
     ORDER BY created_at DESC LIMIT ?`
  ).all(userId, Math.max(1, Math.min(200, limit)));
  return rows.map((row) => ({
    taskId: row.id,
    params: tryParse(row.params),
    status: row.status,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    error: row.error,
    userId: row.user_id || null,
    agentStatus: row.agent_status || null,
    filesChanged: tryParse(row.files_changed_json) || [],
  }));
}


  return { getLatestPrimaryTaskForConversation, getAgentTaskTrajectoryStats, listInFlightPrimaryTasks, coalesceTaskDeltas, countRunningAgentTasks, listChildAgentTasks, listRecentSubAgentTasks };
}

module.exports = { createAgentTaskReadModel };
