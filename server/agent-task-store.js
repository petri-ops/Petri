/**
 * SQLite persistence for background Agent loops and their SSE event stream.
 *
 * The `tasks` table name is retained for existing desktop databases, but this
 * module deliberately exposes no scientific-analysis queue API. Analysis
 * execution belongs to run_tool -> tool_job -> artifact truth.
 */

const eventBus = require('./helpers/event-bus');
const Database = require('better-sqlite3');
const config = require('./config');
const logger = require('./logger');
const { createAgentTaskMaintenance } = require('./agent-task-maintenance');
const { createAgentTaskLifecycle } = require('./agent-task-lifecycle');
const { recordFunnelEvent } = require('./helpers/observability/funnel-log');
// W5-04（repair-roadmap-2026-12-07）— 进程归属身份：boot 清扫只处理「他实例」遗留行，
// 本实例行由进程内循环负责终态。PETRI_INSTANCE_ID 缺席（测试/裸加载）时每进程随机，
// 多进程互不误杀的判据依然成立。
const INSTANCE_ID = process.env.PETRI_INSTANCE_ID || require('crypto').randomUUID();
// BLOCK-10 PHASE 1.1 (E-019 full): busy_timeout is centralized in
// server/libcore/config-helper so db.js + agent-task-store.js +
// branch-db.js + result-db.js can never drift. Defaults to 10000ms;
// server boot can override via setDbConfig({ busyTimeoutMs }).
const { getBusyTimeout } = require('../libs/libcore/config-helper');
const {
  RETRY_POLICY,
  detectErrorType,
  isRetryableError,
  getRetryPolicy,
  canRetry,
  getNextRetryDelay,
  getNextRetryTime,
  getRetryStats,
  resetRetryStats
} = require('./agent-task-retry');
const { createAgentTaskReadModel } = require('./agent-task-read-model');

// W5-15（repair-roadmap-2026-12-07）：第二条连接不再绕过连接策略单源——此前
// 裸 new Database + 两条手写 pragma（缺 mmap_size/wal_autocheckpoint/synchronous），
// 与 connection.js 主连接策略漂移。改走 db-connection-policy.openDatabase 单源工厂
//（busy_timeout 注入保持 config-helper 读数），pragma 与主连接逐条一致。
const db = (() => {
  const { openDatabase } = require('../libs/libcore/db-connection-policy');
  return openDatabase(config.dbPath, { ctor: Database, busyTimeoutMs: getBusyTimeout() });
})();

db.exec(`
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    params TEXT DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'running',
    created_at TEXT NOT NULL,
    finished_at TEXT,
    error TEXT,
    -- BLOCK-10 S-006: user_id is intended NOT NULL but is kept nullable in
    -- CREATE TABLE for backwards compatibility with existing dev DBs. New
    -- writes must populate user_id (see INSERT/UPDATE statements below).
    user_id TEXT,
    agent_status TEXT,
    retry_count INTEGER DEFAULT 0,
    retry_error_type TEXT,
    next_retry_at TEXT,
    max_retries INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS task_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Existing databases may predate the Agent-loop columns and retry columns,
// and predate the indexes that reference those columns. We must ALTER first
// (so the columns exist) before any CREATE INDEX that touches them, and
// tolerate each statement failing on already-present schema/columns.
for (const statement of [
  'ALTER TABLE tasks ADD COLUMN user_id TEXT',
  'ALTER TABLE tasks ADD COLUMN agent_status TEXT',
  'ALTER TABLE tasks ADD COLUMN retry_count INTEGER DEFAULT 0',
  'ALTER TABLE tasks ADD COLUMN retry_error_type TEXT',
  'ALTER TABLE tasks ADD COLUMN next_retry_at TEXT',
  'ALTER TABLE tasks ADD COLUMN max_retries INTEGER DEFAULT 0',
  // BLOCK-31 P1: 会话级改动归属——任务终态持久化权威 filesChanged 清单（JSON 数组）
  'ALTER TABLE tasks ADD COLUMN files_changed_json TEXT',
  // BLOCK-38 P1: 中断续跑——服务重启清扫把 running agent_loop 任务标 failed 时写显式中断时间戳，
  // resume 端点仅接受 interrupted_at 非空的任务（非中断失败走既有 retry_pending 链路）
  'ALTER TABLE tasks ADD COLUMN interrupted_at TEXT',
  // W5-04（2026-12-07）：进程归属实例戳——boot 清扫只处理「他实例」遗留行（同机第二进程
  // 不再误杀第一进程的运行中任务）；NULL=迁移前存量行，保守不扫。
  'ALTER TABLE tasks ADD COLUMN owner_instance TEXT',
  'CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status)',
  'CREATE INDEX IF NOT EXISTS idx_tasks_created ON tasks(created_at)',
  'CREATE INDEX IF NOT EXISTS idx_tasks_owner ON tasks(type, status, owner_instance)',
  'CREATE INDEX IF NOT EXISTS idx_tasks_next_retry ON tasks(next_retry_at) WHERE status = \'retry_pending\'',
  'CREATE INDEX IF NOT EXISTS idx_task_events_task_seq ON task_events(task_id, seq)',
  // BLOCK-106 P2 — 保留清扫按 created_at 删除，此前无索引 → 计划为 SCAN（236,087 行
  // 实测 35ms，成本随表线性增长）。与 idx_tasks_created 同一手法补齐。
  'CREATE INDEX IF NOT EXISTS idx_task_events_created ON task_events(created_at)',
]) {
  try {
    db.exec(statement);
  } catch (err) {
    // Statement-level failure must not abort module load. A failing ALTER
    // means the column already exists; a failing CREATE INDEX means the
    // column it depends on is still missing. Log so the failure is visible
    // instead of silently swallowed.
    logger.warn(`[agent-task-store] schema step skipped: ${statement} (${err && err.message})`);
  }
}

// BLOCK-450（M2-4-db 清偿）：存量 (task_id, seq) 碰撞自愈 + 唯一不变量落位。
// 当次事实（2026-11-15 dev 库实测）：4 组跨事件类型碰撞——根因=appendAgentTaskEvent
// 的 seq 由调用方读-算-写，双写者竞态。策略：
//   ① 启动时行数守恒事务内重排（零删除：碰撞成员按 created_at,rowid 序保留首个，
//      其余逐行让位到当时 max+1；计数不守恒即回滚 fail-closed）——幂等，无碰撞 0 变更；
//   ② uq_task_events_task_seq(task_id, seq) 唯一索引落位（新库直接成立，存量库重排后成立）；
//   ③ 运行时碰撞（竞态窗口）由 appendAgentTaskEvent 原子 max+1 重分配兜底（见下）。
function renumberTaskEventSeqCollisions() {
  const countRows = db.prepare('SELECT COUNT(*) AS c FROM task_events');
  const before = countRows.get().c;
  const groups = db.prepare(
    'SELECT task_id, seq FROM task_events GROUP BY task_id, seq HAVING COUNT(*) > 1'
  ).all();
  if (groups.length === 0) return { groups: 0, moved: 0 };
  let moved = 0;
  const nextSeqStmt = db.prepare('SELECT COALESCE(MAX(seq),0)+1 AS n FROM task_events WHERE task_id = ?');
  const updStmt = db.prepare('UPDATE task_events SET seq = ? WHERE rowid = ?');
  const membersStmt = db.prepare(
    // 注意：task_events.id 是 rowid 别名（INTEGER PRIMARY KEY）——SELECT rowid 返回的
    // 列名为 id，必须显式 AS rowid 否则取到 undefined（BLOCK-450 首版实测抓真）。
    'SELECT id AS rowid, created_at FROM task_events WHERE task_id = ? AND seq = ? ORDER BY created_at, rowid'
  );
  const tx = db.transaction(() => {
    // 全程常量属性键（无计算成员访问）——分域 lint 棘轮只减不增（L-88）。
    for (const { task_id, seq } of groups) {
      const members = membersStmt.all(task_id, seq);
      for (const { rowid } of members.slice(1)) {
        const r = updStmt.run(nextSeqStmt.get(task_id).n, rowid);
        if (r.changes !== 1) {
          // 实际未命中行=重排失真风险，fail-closed 回滚，不让计数虚报「已移动」。
          throw new Error(`TASK_EVENTS_RENUMBER_UPDATE_MISSED task=${task_id} seq=${seq} rowid=${rowid}`);
        }
        moved += 1;
      }
    }
    const after = countRows.get().c;
    if (after !== before) {
      throw new Error(`TASK_EVENTS_RENUMBER_COUNT_DRIFT before=${before} after=${after}`);
    }
  });
  tx();
  return { groups: groups.length, moved };
}

let renumberOutcome = { groups: 0, moved: 0 };
try {
  renumberOutcome = renumberTaskEventSeqCollisions();
  if (renumberOutcome.moved > 0) {
    logger.warn(`[agent-task-store] task_events seq 碰撞重排：${renumberOutcome.groups} 组 / 移动 ${renumberOutcome.moved} 行（零删除，行数守恒）`);
  }
} catch (err) {
  // 数据自愈失败=数据完整性风险，fail-closed 阻断启动（事务已回滚），不静默带伤运行。
  logger.error(`[agent-task-store] task_events seq 碰撞重排失败（fail-closed）：${err && err.message}`);
  throw err;
}
try {
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_task_events_task_seq ON task_events(task_id, seq)');
} catch (err) {
  // 索引缺席不阻断启动（历史通道语义），但契约测试与 gate 会暴露——诚实可见。
  logger.warn(`[agent-task-store] uq_task_events_task_seq 创建失败：${err && err.message}`);
}

// BLOCK-102 P4 — task_events 保留清扫：该表此前无界增长（sweeper PR-001 明确
// 排除，归属本模块）。30 天窗口保守值；递归 setTimeout + unref（不绊关闭），
// 失败 warn 不毒化后续轮次。
//
// BLOCK-106 P2 契约纠正：`created_at` 实际是 **JS ISO 串**（insertEvent 传
// `new Date().toISOString()`，形如 `2026-09-07T13:53:33.759Z`），不是本模块
// 旧注释所称的 SQLite `datetime('now')` 格式（`2026-09-07 13:53:33`，空格分隔）。
// 原谓词拿 SQLite 侧字符串比 ISO 侧字符串，字典序在第 10 位分岔（`T`=0x54 vs
// 空格=0x20），cutoff 当日 00:00 至该时刻之间的行会被判为「更新」而漏删（保守多留
// ≤24h，不会早删——2026-09-20 实测该表 236,087 行全为 ISO 形态，无混合行）。
// 现改为 JS 侧算好 ISO cutoff 作参数传入：同一格式比较，语义精确，且可直接走
// idx_task_events_created 范围扫描。
const {
  TASK_EVENTS_RETENTION_DAYS,
  sweepOldTaskEvents,
  scheduleTaskEventsRetention,
  sweepInterruptedRunningTasks,
} = createAgentTaskMaintenance({ db, logger, INSTANCE_ID });
sweepInterruptedRunningTasks(db);
scheduleTaskEventsRetention(db);
scheduleTaskEventsRetention(db);

const stmts = {
  insert: db.prepare(`
    INSERT INTO tasks (id, type, params, status, created_at, user_id, agent_status, owner_instance)
    VALUES (?, 'agent_loop', ?, 'running', ?, ?, 'running', ?)
  `),
  // W5-04 归属对账面：本进程 running 行清单（对账器跳过本实例活任务用）
  listRunningForInstance: db.prepare(`
    SELECT id, created_at FROM tasks
    WHERE type = 'agent_loop' AND status = 'running' AND owner_instance = ?
  `),
  get: db.prepare(
    `SELECT id, params, status, created_at, finished_at, error, user_id, agent_status,
            retry_count, retry_error_type, next_retry_at, max_retries, files_changed_json, interrupted_at
     FROM tasks WHERE id = ? AND type = 'agent_loop'`
  ),
  // BLOCK-38 P1: 可续跑任务查询——只有启动清扫显式标记 interrupted_at 的 failed 任务可续跑
  getResumable: db.prepare(
    `SELECT id, params, status, created_at, finished_at, error, user_id, agent_status,
            retry_count, retry_error_type, next_retry_at, max_retries, files_changed_json, interrupted_at
     FROM tasks
     WHERE id = ? AND type = 'agent_loop' AND interrupted_at IS NOT NULL AND status = 'failed'`
  ),
  insertEvent: db.prepare(`
    INSERT INTO task_events (task_id, seq, event_type, payload, created_at)
    VALUES (?, ?, ?, ?, ?)
  `),
  // BLOCK-450：原子 seq 分配——分配内嵌同一条写入语句（同一 SQLite 写事务），
  // 供 appendAgentTaskEvent 的唯一约束碰撞兜底重试使用。
  insertEventAtomic: db.prepare(`
    INSERT INTO task_events (task_id, seq, event_type, payload, created_at)
    VALUES (?, (SELECT COALESCE(MAX(seq),0)+1 FROM task_events WHERE task_id = ?), ?, ?, ?)
  `),
  listEvents: db.prepare(
    `SELECT seq, event_type, payload, created_at FROM task_events
     WHERE task_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?`
  ),
  listEventsBefore: db.prepare(
    `SELECT seq, event_type, payload, created_at FROM task_events
     WHERE task_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?`
  ),
  listRecentEvents: db.prepare(
    `SELECT seq, event_type, payload, created_at FROM task_events
     WHERE task_id = ? ORDER BY seq DESC LIMIT ?`
  ),
  hasEventBefore: db.prepare(
    `SELECT 1 AS x FROM task_events WHERE task_id = ? AND seq < ? LIMIT 1`
  ),
  listRunning: db.prepare(
    `SELECT id, params, status, created_at, finished_at, error, user_id, agent_status,
            retry_count, retry_error_type, next_retry_at, max_retries
     FROM tasks WHERE type = 'agent_loop' AND status = 'running'`
  ),
  // BLOCK-49: 全量子 agent 查询（含终态）——list_agents 工具数据源；
  // created_at 有索引（insert 顺序），parentTaskId 过滤在 JS 侧做 params 解析，
  // 与 getRunningChildAgentTasks 同一手法（params 为 JSON 文本，走 json_extract
  // 会因历史脏数据形态差异漏行）。
  listAll: db.prepare(
    `SELECT id, params, status, created_at, finished_at, error, user_id, agent_status,
            retry_count, retry_error_type, next_retry_at, max_retries, files_changed_json, interrupted_at
     FROM tasks WHERE type = 'agent_loop' ORDER BY created_at ASC`
  ),
  listRetryPending: db.prepare(
    `SELECT id, params, status, created_at, finished_at, error, user_id, agent_status,
            retry_count, retry_error_type, next_retry_at, max_retries
     FROM tasks WHERE type = 'agent_loop' AND status = 'retry_pending'
     AND next_retry_at <= ? ORDER BY next_retry_at ASC`
  ),
  // BLOCK-40 P1: 会话改动权威清单水合数据源——按会话查询已终态 agent_loop
  // 任务（params 为 JSON，conversationId 走 json_extract；排除 running/
  // retry_pending，未终态任务的 files_changed_json 尚未聚合，不构成权威清单）。
  listByConversation: db.prepare(
    `SELECT id, status, created_at, finished_at, files_changed_json
     FROM tasks
     WHERE type = 'agent_loop'
       AND status NOT IN ('running', 'retry_pending')
       AND json_extract(params, '$.conversationId') = ?
     ORDER BY COALESCE(finished_at, created_at) ASC`
  ),
  updateStatus: db.prepare(
    `UPDATE tasks SET agent_status = ?, status = ?, error = ?, finished_at = ?,
     files_changed_json = COALESCE(?, files_changed_json)
     WHERE id = ? AND type = 'agent_loop'`
  ),
  setFilesChanged: db.prepare(
    `UPDATE tasks SET files_changed_json = ?
     WHERE id = ? AND type = 'agent_loop'`
  ),
  requestCancel: db.prepare(
    `UPDATE tasks SET agent_status = 'cancel_requested'
     WHERE id = ? AND type = 'agent_loop' AND status = 'running'`
  ),
  updateRetryInfo: db.prepare(
    `UPDATE tasks
     SET retry_count = ?, retry_error_type = ?, next_retry_at = ?, max_retries = ?,
         status = 'retry_pending', agent_status = 'retry_pending', error = ?
     WHERE id = ? AND type = 'agent_loop'`
  ),
  clearRetryInfo: db.prepare(
    `UPDATE tasks
     SET retry_count = 0, retry_error_type = NULL, next_retry_at = NULL, max_retries = 0
     WHERE id = ? AND type = 'agent_loop'`
  ),
  // BLOCK-248（Q3）— 执行轨迹：最近主任务 + 统计聚合（只读，不做逐消息分摊）。
  latestPrimaryByConversation: db.prepare(
    `SELECT id FROM tasks
     WHERE user_id = ? AND type = 'agent_loop'
       AND json_valid(params) = 1
       AND json_extract(params, '$.conversationId') = ?
       AND COALESCE(json_extract(params, '$.kind'), 'primary') <> 'subagent'
     ORDER BY created_at DESC LIMIT 1`
  ),
  eventTypeCounts: db.prepare(
    `SELECT event_type, COUNT(*) AS n FROM task_events WHERE task_id = ? GROUP BY event_type`
  ),
  eventPayloads: db.prepare(
    `SELECT payload FROM task_events WHERE task_id = ? AND event_type = ? ORDER BY seq ASC`
  ),
  // BLOCK-249（Q4a）— 团队投影/暂停：最近事件时间、agent_status 翻转、合成事件 seq。
  lastEventAt: db.prepare(
    `SELECT MAX(created_at) AS at FROM task_events WHERE task_id = ?`
  ),
  maxEventSeq: db.prepare(
    `SELECT MAX(seq) AS m FROM task_events WHERE task_id = ?`
  ),
  setAgentStatus: db.prepare(
    `UPDATE tasks SET agent_status = ? WHERE id = ? AND type = 'agent_loop'`
  ),
};

function insertAgentTask({ taskId, userId, params, ownerInstance = '' }) {
  stmts.insert.run(
    taskId,
    JSON.stringify(params || {}),
    new Date().toISOString(),
    userId || null,
    // W5-04：落创建者实例戳——boot 清扫与他实例对账的归属判据（测试可注入历史实例）。
    ownerInstance || INSTANCE_ID
  );
  return getAgentTask(taskId);
}

// PHASE 2.2b-compatible friendly alias: auto-generates taskId (uuid v4),
// accepts the looser shape used by routes/ai-agent/chat.js
// ({ status, agentStatus, userId, params }). Returns the inserted task
// snapshot so callers can grab the generated taskId without a follow-up read.
function createAgentTask(opts = {}) {
  const { userId, params, status, agentStatus } = opts;
  const taskId = require('crypto').randomUUID();
  const result = insertAgentTask({ taskId, userId, params });
  try { eventBus.publishInvalidation('jobs', { taskId, state: 'created' }); } catch { /* 通知失败不阻塞落库 */ }
  if (result && (status || agentStatus)) {
    // insertAgentTask already wrote status='running' / agent_status='running'
    // via the prepared statement defaults; if a caller passes different
    // status fields we surface them on the returned snapshot so the caller
    // can decide what to do (most callers ignore — kept lean by default).
    return { ...result, requestedStatus: status, requestedAgentStatus: agentStatus };
  }
  return result;
}

function mapTaskRow(row) {
  return {
    taskId: row.id,
    params: tryParse(row.params),
    status: row.status,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    error: row.error,
    userId: row.user_id || null,
    agentStatus: row.agent_status || null,
    retryCount: row.retry_count || 0,
    retryErrorType: row.retry_error_type || null,
    nextRetryAt: row.next_retry_at || null,
    maxRetries: row.max_retries || 0,
    // BLOCK-31 P1: 权威任务改动文件清单（终态时由 agent-runner 聚合写入）
    filesChanged: tryParse(row.files_changed_json) || [],
    // BLOCK-38 P1: 中断时间戳（非空 = 服务重启清扫标记，可续跑）
    interruptedAt: row.interrupted_at || null,
    // Route compatibility while the persisted SQLite columns remain snake_case.
    user_id: row.user_id || null,
    agent_status: row.agent_status || null,
  };
}

function getAgentTask(taskId) {
  const row = stmts.get.get(taskId);
  if (!row) return null;
  return mapTaskRow(row);
}

// BLOCK-38 P1: 可续跑任务——仅 interrupted_at 非空的 failed 任务；不存在返回 null。
function getResumableTask(taskId) {
  const row = stmts.getResumable.get(taskId);
  if (!row) return null;
  return mapTaskRow(row);
}

// BLOCK-162 P1 — 进程内任务事件总线（additive）：appendAgentTaskEvent 落库成功
// 后 emit，网关 WS 订阅者据此即时推送（推送延迟地板 500ms DB 轮询 → 0）。
// 语义边界：总线只是「尽快知道」信号，不是投递保证——兜底仍走
// getAgentTaskEventsSince 水位轮询（2s），漏帧由轮询补齐、前端单调 seq 去重。
const taskEventBus = new (require('node:events').EventEmitter)();
taskEventBus.setMaxListeners(50);

function appendAgentTaskEvent(taskId, seq, eventType, payload) {
  const payloadStr = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const createdAt = new Date().toISOString();
  let writtenSeq = seq;
  try {
    stmts.insertEvent.run(taskId, seq, eventType, payloadStr, createdAt);
  } catch (err) {
    // BLOCK-450：seq 读-算-写竞态兜底——uq_task_events_task_seq 唯一约束拒绝碰撞写时，
    // 原子 max+1 重分配重试一次（better-sqlite3 同步单连接，重试窗口内无并发插入）。
    // 调用方 API 零变化；重分配为 warn 留痕（事件仍以实际落库 seq 为准）。
    const isUniqueViolation = err && (
      err.code === 'SQLITE_CONSTRAINT_UNIQUE'
      || (String(err.message || '').includes('UNIQUE constraint failed') && String(err.message || '').includes('task_events'))
    );
    if (!isUniqueViolation) throw err;
    stmts.insertEventAtomic.run(taskId, taskId, eventType, payloadStr, createdAt);
    writtenSeq = db.prepare('SELECT MAX(seq) AS s FROM task_events WHERE task_id = ?').get(taskId).s;
    logger.warn(`[agent-task-store] task_events seq 碰撞（task=${taskId} 请求 seq=${seq}）→ 原子重分配为 ${writtenSeq}（event=${eventType}）`);
  }
  taskEventBus.emit('event', { taskId, seq: writtenSeq, eventType, payload });
}

/** W5-01（2026-12-07）——seq 分配收归 store 单点。
 * 缺陷：跨任务写入（子 agent 终态投递父流）此前在调用方用「源任务」的末 seq 写「目标任务」流
 * （agent-runner child_finished），父流水位被子 seq 抬高 → 订阅者 afterSeq 水位之后的
 * 增量与终态查不出、审批请求挂起（审查实测）。本变体在 store 内按**目标任务**
 * MAX(seq)+1 单点分配，唯一索引兜底重试语义与 appendAgentTaskEvent 一致。 */
function appendAgentTaskEventAuto(taskId, eventType, payload) {
  const row = db.prepare('SELECT COALESCE(MAX(seq),0)+1 AS n FROM task_events WHERE task_id = ?').get(String(taskId));
  const result = appendAgentTaskEvent(taskId, row ? row.n : 1, eventType, payload);
  return result === undefined ? (row ? row.n : 1) : result; // W8-14 — 返回实际 seq（steering 去重需要）
}

function mapEventRow(row) {
  return {
    seq: row.seq,
    eventType: row.event_type,
    payload: tryParse(row.payload),
    createdAt: row.created_at,
  };
}

function getAgentTaskEventsSince(taskId, afterSeq, limit = 500) {
  return stmts.listEvents.all(taskId, afterSeq, limit).map(mapEventRow);
}

// BLOCK-248（Q3）— 轨迹分页：默认取**最新**一页（长任务要跟随尾部，不能只看开头）；
// `beforeSeq` 取更早一页（前端"加载更早"）。返回升序，query 侧用 DESC 反查后 reverse。
function getRecentAgentTaskEvents(taskId, limit = 500) {
  return stmts.listRecentEvents.all(taskId, limit).map(mapEventRow).reverse();
}

function getAgentTaskEventsBefore(taskId, beforeSeq, limit = 500) {
  return stmts.listEventsBefore.all(taskId, beforeSeq, limit).map(mapEventRow).reverse();
}

function hasAgentTaskEventBefore(taskId, seq) {
  if (!Number.isFinite(Number(seq))) return false;
  try {
    return Boolean(stmts.hasEventBefore.get(taskId, Number(seq)));
  } catch {
    return false;
  }
}

// BLOCK-249（Q4a）— 团队成员最近事件时间（roster「团队活动」列）。
function getAgentTaskLastEventAt(taskId) {
  if (!taskId) return null;
  try {
    const row = stmts.lastEventAt.get(String(taskId));
    return row && row.at ? String(row.at) : null;
  } catch {
    return null;
  }
}

/** 暂停/恢复只翻 agent_status（status 仍 running）；非 running 任务拒绝。 */
function setAgentTaskPaused(taskId, paused) {
  const task = getAgentTask(taskId);
  if (!task) return { ok: false, error: 'not_found' };
  if (paused) {
    if (task.status !== 'running') return { ok: false, error: 'not_running', status: task.status };
    stmts.setAgentStatus.run('paused', String(taskId));
    return { ok: true, agentStatus: 'paused' };
  }
  if (task.agentStatus !== 'paused') return { ok: false, error: 'not_paused', agentStatus: task.agentStatus };
  stmts.setAgentStatus.run('running', String(taskId));
  return { ok: true, agentStatus: 'running' };
}

/** 合成一条运行事件（暂停/恢复等控制面事件）——走同一 task_events 通道。 */
function appendSyntheticAgentEvent(taskId, eventType, payload = {}) {
  try {
    const row = stmts.maxEventSeq.get(String(taskId));
    const seq = (row && Number.isFinite(Number(row.m)) ? Number(row.m) : 0) + 1;
    appendAgentTaskEvent(String(taskId), seq, eventType, {
      event: eventType,
      at: new Date().toISOString(),
      ...payload,
    });
    return { ok: true, seq };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
}

// BLOCK-248（Q3）— 轨迹默认锚点：该会话最近的一条主任务（子代理任务不在列）。
// 畸形 params 行无法归属会话，按"不可证明即不选"跳过（不猜）。
function serializeFilesChanged(filesChanged) {
  if (!Array.isArray(filesChanged) || filesChanged.length === 0) return null;
  try {
    return JSON.stringify(filesChanged);
  } catch {
    return null;
  }
}

// BLOCK-31 P1: filesChanged 为可选权威清单（agent-files-changed.js 聚合产物），
// 传空/缺省时保留列中原值（COALESCE）。
function markAgentTaskDone(taskId, filesChanged) {
  try { require('../vendor/kernel/agent/agent-pause.js').clear(String(taskId)); } catch { /* best-effort */ }
  stmts.updateStatus.run(
    'done',
    'completed',
    null,
    new Date().toISOString(),
    serializeFilesChanged(filesChanged),
    taskId
  );
  // W5-08：落库成功后再通知——此前通知先于落库，订阅者读后看到 stale 'running'。
  try { eventBus.publishInvalidation('jobs', { taskId, state: 'completed' }); } catch { /* 通知失败不阻塞落库 */ }
  // BLOCK-186：agent 任务成功终态落本地漏斗台账（TTFS 关键锚点；每次成功记一行，
  // computeTTFS 取 app_started 之后最早一行，重复成功无害）。best-effort 永不阻塞落库。
  recordFunnelEvent('first_job_succeeded');
}

function markAgentTaskFailed(taskId, error, filesChanged) {
  try { require('../vendor/kernel/agent/agent-pause.js').clear(String(taskId)); } catch { /* best-effort */ }
  stmts.updateStatus.run(
    'failed',
    'failed',
    String(error || 'Agent 任务失败'),
    new Date().toISOString(),
    serializeFilesChanged(filesChanged),
    taskId
  );
  // W5-08：落库成功后再通知（读后通知一致性）。
  try { eventBus.publishInvalidation('jobs', { taskId, state: 'failed' }); } catch { /* 通知失败不阻塞落库 */ }
}

function requestAgentTaskCancel(taskId) {
  const result = stmts.requestCancel.run(taskId);
  return result.changes > 0;
}

function getRunningChildAgentTasks(parentTaskId) {
  if (!parentTaskId) return [];
  return stmts.listRunning.all().map((row) => ({
    taskId: row.id,
    params: tryParse(row.params),
    status: row.status,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    error: row.error,
    userId: row.user_id || null,
    agentStatus: row.agent_status || null,
    retryCount: row.retry_count || 0,
    retryErrorType: row.retry_error_type || null,
    nextRetryAt: row.next_retry_at || null,
    maxRetries: row.max_retries || 0,
  })).filter((task) => task.params?.kind === 'subagent' && task.params?.parentTaskId === parentTaskId);
}

// BLOCK-223 — 退出摘要只读面：运行中的主任务与子代理计数。
// 主/子分流按 params.kind（与 listInFlightPrimaryTasks 的 JSON 语义一致；
// 解析失败按 primary 计，避免坏 params 静默漏计）。
const {
  getLatestPrimaryTaskForConversation,
  getAgentTaskTrajectoryStats,
  listInFlightPrimaryTasks,
  coalesceTaskDeltas,
  countRunningAgentTasks,
  listChildAgentTasks,
  listRecentSubAgentTasks
} = createAgentTaskReadModel({ db, stmts, getAgentTask, tryParse });
const {
  cancelAgentTaskCascade,
  isAgentTaskCancellationRequested,
  markAgentTaskCancelled,
  getRetryableTasks,
  resetTaskForRetry,
  shouldRetryTask,
  listConversationChanges,
} = createAgentTaskLifecycle({ stmts, getAgentTask, requestAgentTaskCancel, getRunningChildAgentTasks, serializeFilesChanged, tryParse, RETRY_POLICY, eventBus });


function tryParse(value) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

module.exports = {
  insertAgentTask,
  createAgentTask,
  getAgentTask,
  getResumableTask,
  listConversationChanges,
  sweepInterruptedRunningTasks,
  // BLOCK-106 P2 — 导出供定向测试注入 dbMod/now（保留清扫语义与 ISO cutoff 契约）
  sweepOldTaskEvents,
  TASK_EVENTS_RETENTION_DAYS,
  appendAgentTaskEvent,
  appendAgentTaskEventAuto,
  taskEventBus, // BLOCK-162 P1 — 进程内事件总线（网关 WS 即时推送源）
  getAgentTaskEventsSince,
  getRecentAgentTaskEvents,
  getAgentTaskEventsBefore,
  hasAgentTaskEventBefore,
  getAgentTaskLastEventAt,
  setAgentTaskPaused,
  appendSyntheticAgentEvent,
  getLatestPrimaryTaskForConversation,
  getAgentTaskTrajectoryStats,
  coalesceTaskDeltas,
  listInFlightPrimaryTasks,
  getRunningChildAgentTasks,
  countRunningAgentTasks,
  listChildAgentTasks,
  listRecentSubAgentTasks,
  markAgentTaskDone,
  markAgentTaskFailed,
  requestAgentTaskCancel,
  cancelAgentTaskCascade,
  isAgentTaskCancellationRequested,
  markAgentTaskCancelled,
  // Retry strategy exports
  RETRY_POLICY,
  detectErrorType,
  isRetryableError,
  getRetryPolicy,
  canRetry,
  getNextRetryDelay,
  getNextRetryTime,
  getRetryableTasks,
  resetTaskForRetry,
  shouldRetryTask,
  getRetryStats,
  resetRetryStats,
  // W8-05 — 读模型 seam：消费方经此命名空间访问聚合/统计函数，
  // 存储层函数保持独立导出；后续物理拆文件只需改这里一行。
  readModel: {
    getAgentTaskTrajectoryStats,
    coalesceTaskDeltas,
    getLatestPrimaryTaskForConversation,
    getRetryStats,
  },
};
