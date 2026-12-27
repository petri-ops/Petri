// spawn-agent helpers — extracted from spawn-agent-tools.js (2026-12-22 LARGE-FILE-OPT)
'use strict';
const { EventEmitter } = require('events');
const { getAiSettings, getChatModelPreset } = require('../helpers/model/ai-settings');
const agentTaskStore = require('../agent-task-store');
const subagentProfiles = require('../helpers/config/subagent-profile');
const agentTeam = require('../helpers/agent/agent-team');
const { AGENT_TASK_EVENTS_ALL_LIMIT } = require('../helpers/agent/agent-task-event-limits');

const MAX_STRUCTURED_RETRIES = 2;
const MAX_TASK_CHARS = 8000;
const MAX_INSTRUCTIONS_CHARS = 4000;
const MAX_GOALS = 5;
const MAX_GOAL_CHARS = 200;
const WAIT_POLL_INTERVAL_MS = 1000;
const WAIT_DEFAULT_TIMEOUT_MS = 300000;
// BLOCK-109 P2 — 单父任务同时活跃子智能体上限（软：超出即软指引，非硬拒）。
// BLOCK-173 CP-8 — 上限用户可配：env PETRI_SPAWN_CONCURRENCY_LIMIT（1-8 钳制，
// 缺省 3=既有保守值）。解析函数化（测试契约直测）；语义仍是软指引非硬拒。
const effectiveSpawnConcurrency = subagentProfiles.effectiveSpawnConcurrency;

function resolveSpawnConcurrencyLimit() {
  // BLOCK-202 W3 — 先读设置面策略（文件），env PETRI_SPAWN_CONCURRENCY_LIMIT 仍优先；
  // 两者都没有时回落历史默认 3。钳制 1-8 与语义（软指引非硬拒）不变。
  return require('../helpers/runtime/runtime-policy').getSpawnConcurrency();
}

// BLOCK-173 CP-8 — 派生深度受控放开：env PETRI_SPAWN_MAX_DEPTH（≥1，缺省 1=
// 既有「子不可再生子」零行为变化）。深度=父链上的 spawn 代数；depth=2 时
// 子 agent（作为父）可再派孙代。放开语义：父链校验从「父必须 primary」放宽为
// 「父为 primary 或（子且当前代数 < maxDepth-1）」。
function resolveSpawnMaxDepth() {
  // BLOCK-202 W3 — 同上：设置面可配，env 优先，缺省 1（=子不可再生子的既有行为）。
  return require('../helpers/runtime/runtime-policy').getSpawnMaxDepth();
}
const WAIT_MIN_TIMEOUT_MS = 1000;
const WAIT_MAX_TIMEOUT_MS = 600000;
const SUMMARY_TOKEN_BUDGET = 4000;
const SUMMARY_FILES_LIMIT = 20;
// 终态落库与 assistant 消息落库之间存在毫秒级窗口：done 后短暂重试读摘要文本
const SUMMARY_TEXT_RETRY_MS = 2500;
const SUMMARY_TEXT_RETRY_INTERVAL_MS = 500;
// tasks.status 终态集（markAgentTaskDone 写 status='completed'；retry_pending 非终态）
const TERMINAL_TASK_STATUSES = new Set(['completed', 'failed', 'cancelled']);

// BLOCK-163 W3 P1（ORC-3）— 子 Agent 终态事件总线：wait_agent 事件驱动聚合
//（终态 emit 即醒，替代热 1s 轮询；轮询兜底片保留——事件丢失自愈）。
// 通知点=spawn_agent 派生链 settle 之后（runAgentLoop 的 mark 已在其内部完成）。
const childTerminalBus = new EventEmitter();
childTerminalBus.setMaxListeners(0);
function notifyChildTerminal(agentId) {
  try { childTerminalBus.emit('terminal', String(agentId)); } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
  // BLOCK-249（Q4a）— 子代理终态追加运行级 journal 一行（best-effort，不阻塞收口）。
  try {
    const task = agentTaskStore.getAgentTask(agentId);
    if (task) agentTeam.recordMemberJournal(task);
  } catch { /* journal 失败不影响终态通知 */ }
}

function fail(error, message, extra = {}) {
  return { ok: false, error, message, ...extra };
}

function clampWaitTimeoutMs(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return WAIT_DEFAULT_TIMEOUT_MS;
  return Math.min(WAIT_MAX_TIMEOUT_MS, Math.max(WAIT_MIN_TIMEOUT_MS, Math.round(n)));
}

// 摘要 token 预算：按最坏密度 1 token/char（CJK cl100k 近似上界）折算为字符上限。
// 刻意不对大文本跑 countTokens/tiktoken——单次 60k 字符编码即 ~4s，会阻塞事件循环；
// 字符上限保证摘要 ≤ budgetTokens（英文实际占用远低于上界），父上下文预算依然成立。
function truncateToTokenBudget(text, budgetTokens = SUMMARY_TOKEN_BUDGET) {
  const out = String(text || '');
  const budget = Math.max(1, Number(budgetTokens) || SUMMARY_TOKEN_BUDGET);
  if (!out.trim()) return { text: '', truncated: false };
  if (out.length <= budget) return { text: out, truncated: false };
  return { text: out.slice(0, budget) + '\n…（摘要已按 token 预算截断）', truncated: true };
}

// 显式 model 参数按 preset.model / preset.id 精确解析；解析不到一律 fail-closed，
// 绝不静默回退到其他模型（模型是子 agent 的能力契约，不是可协商项）。
function resolvePresetByModel(modelName) {
  const target = String(modelName || '').trim().toLowerCase();
  if (!target) return null;
  let profiles = [];
  let presets = [];
  try {
    const settings = getAiSettings() || {};
    profiles = Array.isArray(settings.model_profiles) ? settings.model_profiles : [];
    presets = Array.isArray(settings.chat_model_presets) ? settings.chat_model_presets : [];
  } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
  const pool = profiles.length > 0 ? profiles : presets;
  return (
    pool.find((p) => String(p && p.model || '').toLowerCase() === target) ||
    pool.find((p) => String(p && p.id || '').toLowerCase() === target) ||
    null
  );
}

// 与 chat.js subagent 分支同一模型解析链：显式 model → 继承父 model preset →
// 父任务参数精确合成（BLOCK-49 起 chat.js 落库 profileId/baseUrl）→ active preset
function resolveSpawnModelSettings({ explicitModel, parentParams }) {
  if (explicitModel) {
    const preset = resolvePresetByModel(explicitModel);
    if (!preset) return { error: `未找到模型「${explicitModel}」对应的已配置模型 preset，拒绝派生（fail-closed）` };
    return { preset };
  }
  const parentPreset = resolvePresetByModel(parentParams && parentParams.modelName);
  if (parentPreset) return { preset: parentPreset };
  if (parentParams && parentParams.providerName) {
    return {
      preset: {
        id: parentParams.profileId || parentParams.providerName,
        provider: parentParams.providerName,
        label: parentParams.providerLabel,
        model: parentParams.modelName,
        baseUrl: parentParams.baseUrl,
      },
    };
  }
  return { preset: getChatModelPreset() };
}

/** goals 归一校验（fail-closed）：未传=空；数组 1-5 条非空字符串、单条 ≤200 字符。 */
function normalizeGoals(raw) {
  if (raw === undefined || raw === null) return { ok: true, goals: [] };
  if (!Array.isArray(raw)) return { ok: false, fail: fail('invalid_arguments', 'goals 必须是字符串数组（可核对的目标清单）。') };
  const goals = raw.map((g) => String(g || '').trim()).filter(Boolean);
  if (goals.length === 0) return { ok: true, goals: [] };
  if (goals.length > MAX_GOALS) return { ok: false, fail: fail('invalid_arguments', `goals 最多 ${MAX_GOALS} 条（现 ${goals.length}）。`) };
  for (const g of goals) {
    if (g.length > MAX_GOAL_CHARS) return { ok: false, fail: fail('invalid_arguments', `单条目标过长（> ${MAX_GOAL_CHARS} 字符）：${g.slice(0, 30)}…`) };
  }
  return { ok: true, goals };
}

// BLOCK-120 — todoRefs 声明制归属（终态对账 v2）：todo id 与 todo-tools 的
// MAX_ID_LENGTH 同界（≤64 字符）；≤5 条。
const MAX_TODO_REFS = 5;
const MAX_TODO_REF_CHARS = 64;

/** todoRefs 形状归一（fail-closed 同 goals）：未传=空；数组 1-5 条非空字符串、单条 ≤64 字符。 */
function normalizeTodoRefs(raw) {
  if (raw === undefined || raw === null) return { ok: true, refs: [] };
  if (!Array.isArray(raw)) return { ok: false, fail: fail('invalid_arguments', 'todoRefs 必须是字符串数组（任务清单条目 id）。') };
  const refs = raw.map((r) => String(r || '').trim()).filter(Boolean);
  if (refs.length === 0) return { ok: true, refs: [] };
  if (refs.length > MAX_TODO_REFS) return { ok: false, fail: fail('invalid_arguments', `todoRefs 最多 ${MAX_TODO_REFS} 条（现 ${refs.length}）。`) };
  for (const r of refs) {
    if (r.length > MAX_TODO_REF_CHARS) return { ok: false, fail: fail('invalid_arguments', `单条 todoRef 过长（> ${MAX_TODO_REF_CHARS} 字符）：${r.slice(0, 30)}…`) };
  }
  return { ok: true, refs };
}

/**
 * 读当前任务运行最近一次 todo_write 快照的条目 id（对照校验用）。
 * 读法与 agent-runner 终态对账块同源（task_events tool_call(todo_write) 事件重放）。
 * 无清单返回 null（≠空清单：无清单时 refs 无从对照，全部按未登记处置）。
 */
function latestTodoIds(parentTaskId) {
  try {
    const events = agentTaskStore.getAgentTaskEventsSince(parentTaskId, 0, AGENT_TASK_EVENTS_ALL_LIMIT);
    // 整单幂等替换（todo-tools 契约）：最后一次 todo_write 即最新快照，正向扫到末尾
    let latestItems = null;
    for (const e of events) {
      if (e.eventType === 'tool_call' && e.payload && e.payload.name === 'todo_write'
        && e.payload.args && Array.isArray(e.payload.args.items)) {
        latestItems = e.payload.args.items;
      }
    }
    if (latestItems) {
      return latestItems.map((it) => String((it && it.id) || '')).filter(Boolean);
    }
  } catch { /* 快照读取失败=无从对照，按无清单处置 */ }
  return null;
}

/**
 * todoRefs 对照快照裁决（BLOCK-120 D-2）：有效 refs 保留；未登记 id 丢弃并回传
 * （不整单拒绝——typo 不应阻断派发；无清单时全部按未登记处置）。
 */
function resolveTodoRefs(rawRefs, parentTaskId) {
  const check = normalizeTodoRefs(rawRefs);
  if (!check.ok) return check;
  const knownIds = latestTodoIds(parentTaskId);
  const known = new Set(knownIds || []);
  const refs = check.refs.filter((r) => known.has(r));
  const ignored = check.refs.filter((r) => !known.has(r));
  return { ok: true, refs, ignored, hasSnapshot: knownIds !== null };
}

/**
 * collectUndeliveredParentMessages — 收集未被实时 steering 送达的父消息/留言
 * （followup 续派注入用）。parent_message 事件中剔除 parent_message_delivered
 * 回执 refs 已引用的条目：运行中已实时看到的消息续派时不再重复注入。
 */
function collectUndeliveredParentMessages(taskId) {
  const events = agentTaskStore.getAgentTaskEventsSince(taskId, 0, AGENT_TASK_EVENTS_ALL_LIMIT);
  const delivered = new Set();
  for (const e of events) {
    if (e.eventType !== 'parent_message_delivered') continue;
    const refs = e.payload && Array.isArray(e.payload.refs) ? e.payload.refs : [];
    for (const r of refs) delivered.add(Number(r));
  }
  return events
    .filter((e) => e.eventType === 'parent_message' && !delivered.has(Number(e.seq)))
    .map((e) => {
      // payload 形状双兼容：store 读取已解析为对象；字符串形状防御性保留
      try {
        const raw = typeof e.payload === 'string' ? JSON.parse(e.payload || '{}') : (e.payload || {});
        return String(raw.message || '').slice(0, 500);
      } catch { return ''; }
    })
    .filter(Boolean);
}

/**
 * enqueueSteeringForChild — 把父消息/用户留言推入运行中子 agent 的 M4 插队
 * 队列（实时送达：下一个模型请求边界注入）。best-effort：失败由调用方退化为
 * followup 注入语义，不阻塞消息落事件流。
 * @returns {boolean} 是否成功入队（=实时通道生效）
 */
function enqueueSteeringForChild(childTaskId, text, parentMessageSeq, prefix) {
  try {
    const agentResilience = require('../helpers/agent/agent-resilience');
    const enq = agentResilience.enqueueUserInput(
      childTaskId,
      `${prefix}${text}`,
      { preformatted: true, parentMessageSeq },
    );
    return Boolean(enq && enq.ok);
  } catch {
    return false;
  }
}

/**
 * queueUserMessage — 用户侧留言等价（BLOCK-65 P1-a）：agent 专属窗（用户操作）
 * 对运行中子 agent 留言。语义与 send_message 工具单源（持久化 parent_message
 * 事件 + 实时 steering 双通道，delivered refs 去重）；差异仅在归属校验——
 * 工具版要求调用方是父 loop ctx，本函数面向 HTTP 用户态（子任务真实存在即可）。
 */

module.exports = {
  collectUndeliveredParentMessages,
  enqueueSteeringForChild,
  MAX_STRUCTURED_RETRIES,
  MAX_TASK_CHARS,
  MAX_INSTRUCTIONS_CHARS,
  MAX_GOALS,
  MAX_GOAL_CHARS,
  WAIT_POLL_INTERVAL_MS,
  WAIT_DEFAULT_TIMEOUT_MS,
  effectiveSpawnConcurrency,
  resolveSpawnConcurrencyLimit,
  resolveSpawnMaxDepth,
  WAIT_MIN_TIMEOUT_MS,
  WAIT_MAX_TIMEOUT_MS,
  SUMMARY_TOKEN_BUDGET,
  SUMMARY_FILES_LIMIT,
  SUMMARY_TEXT_RETRY_MS,
  SUMMARY_TEXT_RETRY_INTERVAL_MS,
  TERMINAL_TASK_STATUSES,
  childTerminalBus,
  notifyChildTerminal,
  fail,
  clampWaitTimeoutMs,
  truncateToTokenBudget,
  resolvePresetByModel,
  resolveSpawnModelSettings,
  normalizeGoals,
  MAX_TODO_REFS,
  MAX_TODO_REF_CHARS,
  normalizeTodoRefs,
  latestTodoIds,
  resolveTodoRefs
};
