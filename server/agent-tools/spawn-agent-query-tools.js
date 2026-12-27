// spawn-agent query tools — extracted from spawn-agent-tools.js (2026-12-22 LARGE-FILE-OPT)
'use strict';
const { clampInteger } = require('../helpers/agent/workspace-tools-internals');
const agentTaskStore = require('../agent-task-store');
const agentTeam = require('../helpers/agent/agent-team');
const agentJournal = require('../helpers/agent/agent-journal');
const { getAssistantMessageByTaskId } = require('../helpers/storage/conversations');
const {
  MAX_TASK_CHARS,
  enqueueSteeringForChild,
  WAIT_POLL_INTERVAL_MS,
  SUMMARY_FILES_LIMIT,
  SUMMARY_TEXT_RETRY_MS,
  SUMMARY_TEXT_RETRY_INTERVAL_MS,
  TERMINAL_TASK_STATUSES,
  childTerminalBus,
  fail,
  truncateToTokenBudget
} = require('./spawn-agent-helpers');

/**
 * list_agents — 列出当前任务派生的全部子 agent（含终态）。
 */
async function list_agents(args, ctx) {
  const parentTaskId = ctx && ctx.taskId;
  if (!parentTaskId) return fail('no_parent', 'list_agents 只能在 agent 会话循环内调用。');
  const children = agentTaskStore.listChildAgentTasks(parentTaskId);
  // BLOCK-163 W3 P2（ORC-4）— 编排查询门面恢复投影（additive；既有字段零变化）
  const { summarizeChildAgents } = require('../domain/orchestration-query');
  const recovery = summarizeChildAgents(children);
  return {
    ok: true,
    recovery,
    agents: children.map((t) => ({
      agentId: t.taskId,
      status: t.status,
      agentStatus: t.agentStatus,
      task: String(t.params && t.params.messages && t.params.messages[0] && t.params.messages[0].content || '').slice(0, 120),
      // BLOCK-93 P1 — 角色透出（未指定角色的历史任务不带此字段）
      ...(t.params && t.params.role ? { role: t.params.role } : {}),
      createdAt: t.createdAt,
      finishedAt: t.finishedAt || undefined,
      error: t.error || undefined,
      // BLOCK-249（Q4a）— 结构化输出状态（无 schema 的成员不带该字段）
      ...(agentTeam.evaluateStructured(t) ? { structured: agentTeam.evaluateStructured(t) } : {}),
    })),
  };
}

/**
 * wait_agent — 阻塞等待指定子 agent 终态，返回 token 预算内摘要。
 * 只允许等待当前任务派生的子 agent（parentTaskId + userId 双重校验）。
 * @param {{agentId: string, timeout?: number}} args
 */
/**
 * read_agent_journal — BLOCK-249（Q4a）读取当前多代理运行的 journal（只读）。
 * 诊断前先读 journal：一行一个成员终态（血缘/角色/状态/耗时/结果头/结构化有效性）。
 */
async function read_agent_journal(args, ctx) {
  const selfTaskId = ctx && ctx.taskId;
  if (!selfTaskId) return fail('no_parent', 'read_agent_journal 只能在 agent 会话循环内调用。');
  const self = agentTaskStore.getAgentTask(selfTaskId);
  if (!self) return fail('task_not_found', '当前任务不存在。');
  // 子代理读自己所属的 leader 运行；主代理读写自己的运行。
  const leaderTaskId = (self.params && self.params.kind === 'subagent' && self.params.parentTaskId)
    ? self.params.parentTaskId
    : selfTaskId;
  const limit = clampInteger(args && args.limit, 50, 1, 200); // W8-15
  const result = agentJournal.readJournal(leaderTaskId, { limit });
  return {
    ok: true,
    leaderTaskId,
    exists: result.exists,
    entries: result.entries,
    truncated: result.truncated,
    corrupt: result.corrupt,
    ...(result.exists ? {} : { note: '该运行还没有 journal 条目（子代理尚未终态，或不是多代理运行）。' }),
  };
}

async function buildTerminalSummary(task) {
  const base = {
    task: String(task.params && task.params.messages && task.params.messages[0] && task.params.messages[0].content || '').slice(0, 120),
    // BLOCK-93 P1 — 角色随摘要回父（父上下文可感知子 agent 专职面）
    ...(task.params && task.params.role ? { role: task.params.role } : {}),
    error: task.error || undefined,
    filesChanged: Array.isArray(task.filesChanged) ? task.filesChanged.slice(0, SUMMARY_FILES_LIMIT) : [],
    filesChangedTruncated: Array.isArray(task.filesChanged) && task.filesChanged.length > SUMMARY_FILES_LIMIT,
  };
  if (task.status !== 'completed') return { ...base, assistantText: '', truncated: false };

  // done → assistant 消息落库存在毫秒级窗口，短暂重试；仍取不到则降级为无正文摘要
  let assistantMessage = getAssistantMessageByTaskId(task.taskId);
  const deadline = Date.now() + SUMMARY_TEXT_RETRY_MS;
  while (!assistantMessage && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, SUMMARY_TEXT_RETRY_INTERVAL_MS));
    assistantMessage = getAssistantMessageByTaskId(task.taskId);
  }
  const { text, truncated } = truncateToTokenBudget(assistantMessage && assistantMessage.content);
  return { ...base, assistantText: text, truncated };
}


/** 校验 agentId 属于当前任务的子 agent，返回子任务行或 fail 响应。 */
function findOwnChildOrFail(parentTaskId, agentId) {
  if (!agentId) {
    return { error: fail('invalid_arguments', '缺少 agentId。') };
  }
  const child = agentTaskStore.listChildAgentTasks(parentTaskId).find((t) => t.taskId === agentId);
  if (!child) {
    return { error: fail('not_your_agent', '该 agentId 不属于当前任务派生的子 agent（或不存在）。') };
  }
  return { child };
}

/**
 * interrupt_agent — 中断运行中的子 agent（cancel_requested，子 loop 在下一
 * 检查点让出；级联覆盖其派生链）。已终态时幂等返回。
 */
async function interrupt_agent(args, ctx) {
  const parentTaskId = ctx && ctx.taskId;
  const userId = ctx && ctx.userId;
  if (!parentTaskId || !userId) return fail('no_parent', 'interrupt_agent 只能在 agent 会话循环内调用。');
  const { child, error } = findOwnChildOrFail(parentTaskId, String((args && args.agentId) || '').trim());
  if (error) return error;

  if (TERMINAL_TASK_STATUSES.has(child.status)) {
    return { ok: true, agentId: child.taskId, alreadyTerminal: true, status: child.status };
  }
  const dbMod = require('../db');
  const { cancelledTaskIds } = agentTaskStore.cancelAgentTaskCascade(child.taskId, { dbMod });
  try {
    agentTaskStore.appendAgentTaskEventAuto(
      child.taskId, 'interrupt_requested',
      { by: 'parent', parentTaskId, at: new Date().toISOString() },
    );
  } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
  return {
    ok: true,
    agentId: child.taskId,
    agentStatus: 'cancel_requested',
    cancelledTaskIds,
    message: '中断请求已发出；子 agent 将在下一个取消检查点让出，wait_agent 会返回其终态摘要。',
  };
}

/**
 * send_message — 向子 agent 投递父消息。双通道（2026-09-23 实时化）：
 * ①运行中 → 复用 BLOCK-98 M4 输入插队队列，子 agent 下一个模型请求边界即看到
 *   （前缀「父智能体消息」）；送达回执 parent_message_delivered 落事件流。
 * ②终态前未被消费 → followup_task 续派时作为上下文注入（原队列语义兜底）。
 * parent_message 事件恒落事件流作审计与续派兜底，两通道经 refs 去重不重复。
 */
async function send_message(args, ctx) {
  const parentTaskId = ctx && ctx.taskId;
  const userId = ctx && ctx.userId;
  if (!parentTaskId || !userId) return fail('no_parent', 'send_message 只能在 agent 会话循环内调用。');
  const message = String((args && args.message) || '').trim();
  if (!message) return fail('invalid_arguments', 'message 不能为空。');
  if (message.length > MAX_TASK_CHARS) return fail('invalid_arguments', `message 过长（> ${MAX_TASK_CHARS} 字符）。`);
  const { child, error } = findOwnChildOrFail(parentTaskId, String((args && args.agentId) || '').trim());
  if (error) return error;

  if (TERMINAL_TASK_STATUSES.has(child.status)) {
    return fail('agent_terminal', '子 agent 已结束；请用 followup_task 追加任务（消息将随续派注入）。', { agentId: child.taskId, status: child.status });
  }
  let seq = 0;
  try {
    seq = agentTaskStore.appendAgentTaskEventAuto(
      child.taskId, 'parent_message',
      { message, from: 'parent', at: new Date().toISOString() },
    );
  } catch (e) {
    return fail('queue_failed', '消息入队失败: ' + (e && e.message ? e.message : String(e)));
  }
  // 实时 steering：入队失败不阻塞（事件流已在，退化为 followup 注入语义）
  const steered = enqueueSteeringForChild(child.taskId, message, seq, '【父智能体消息】');
  return {
    ok: true,
    agentId: child.taskId,
    queued: true,
    ...(steered ? { deliveredVia: 'steering' } : {}),
    note: steered
      ? '消息已实时送达：子 agent 将在下一个模型请求边界看到（前缀「父智能体消息」）；若其终态前未消费，仍随 followup_task 续派注入。'
      : '消息已入队（子 agent 事件流可见）；将在 followup_task 续派该子 agent 时作为上下文注入。',
  };
}

/** 等待单个 agent 到终态（事件驱动等待；被 wait_agent 与结构化重试复用）。 */
async function waitForAgentTerminal({ agentId, timeoutMs, ctx }) {
  const startedAt = Date.now();
  for (;;) {
    const task = agentTaskStore.getAgentTask(agentId);
    if (!task) return { ok: false, error: 'agent_not_found', agentId, message: '子 agent 不存在。' };
    if (TERMINAL_TASK_STATUSES.has(task.status)) {
      const summary = await buildTerminalSummary(task);
      return { ok: true, task, summary };
    }
    if (Date.now() - startedAt >= timeoutMs) {
      return {
        ok: false,
        error: 'wait_timeout',
        agentId,
        status: task.status,
        message: '等待超时，子 agent 仍在运行；可稍后再次调用 wait_agent，或用 list_agents 查看状态。',
      };
    }
    // 父 loop 被取消时立即让出，不空等；BLOCK-171 CP-1 — tool-call 级
    // 精确取消（tool-cancel 路由经注册表 abort signal）同效。
    if ((typeof ctx.isCancelled === 'function' && ctx.isCancelled())
      || (ctx.toolCancelSignal && ctx.toolCancelSignal.aborted)) {
      return { ok: false, error: 'cancelled', agentId, status: task.status, message: '父任务已请求取消。' };
    }
    // ORC-3 — 事件驱动等待：终态 emit 即醒；WAIT_POLL_INTERVAL_MS 片为兜底
    // 轮询（事件丢失/外部终态自愈）。先订阅后睡眠，无竞窗。
    const remaining = timeoutMs - (Date.now() - startedAt);
    await new Promise((resolve) => {
      const slice = Math.min(Math.max(WAIT_POLL_INTERVAL_MS, 2000), Math.max(remaining, 1));
      const timer = setTimeout(() => {
        childTerminalBus.off('terminal', onTerminal);
        resolve(false);
      }, slice);
      const onTerminal = (id) => {
        if (String(id) !== agentId) return;
        clearTimeout(timer);
        childTerminalBus.off('terminal', onTerminal);
        resolve(true);
      };
      childTerminalBus.on('terminal', onTerminal);
    });
  }
}

module.exports = {
  list_agents,
  read_agent_journal,
  buildTerminalSummary,
  waitForAgentTerminal,
  findOwnChildOrFail,
  interrupt_agent,
  send_message,
};
