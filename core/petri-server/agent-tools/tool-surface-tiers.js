'use strict';

/**
 * tool-surface-tiers.js — UPG-P0-04 工具契约分层标注（不改模型可见 schema、不删工具）。
 *
 * 目的：把「哪些工具是 Golden Path / 评测核心集（golden-core）、哪些是领域包能力
 * （domain-pack）、哪些是兼容遗留（compat-legacy）」变成单一、可机械校验的真源。
 * 124 个工具全部保留；删除须 owner 裁决（见 DELETION_CANDIDATES），本模块只标注。
 *
 * 分层依据（2026-12-15 现读）：
 *   - golden-core：system/desktop prompt 点名（27）∪ 本机 dev DB 窗内调用（37）∪
 *     eval/验收显式 tool_used（7）∪ agent 编排/目标/技能/提问内核（补齐 10）。
 *   - compat-legacy：dev DB 0 调用、无工具层测试、无 eval/prompt 消费，且依赖 legacy 表
 *     或无包提供能力（当前仅 generate_methods、verify_state）。
 *   - domain-pack：其余工具（按域/包归属；含 RS 18 件、model3d 12、computer 9、generate 4 等）。
 *
 * 注意：本模块不进入 TOOL_DEFS / provider 投影，不增加模型上下文任何字符。
 * 证据与逐条依据：acceptance/upgrade-2026-12-14/UPG-P0-04-TOOL-TRIAGE.json + .md。
 */

const TIERS = Object.freeze({
  GOLDEN_CORE: 'golden-core',
  DOMAIN_PACK: 'domain-pack',
  COMPAT_LEGACY: 'compat-legacy',
});

// prompt 点名（docs / system-prompt.js / desktop-agent-prompt.js / agent-runner.js 静态扫描 27）
const PROMPT_NAMED = Object.freeze([
  'send_message', 'followup_task', 'spawn_agent', 'wait_agent', 'query', 'read_page', 'search',
  'read_image', 'knowledge_search', 'result_studio_context', 'result_edit_plan_in_context',
  'process_status', 'process_stop', 'system_info', 'plan', 'todo_write', 'run_tool',
  'result_summary', 'skill_get', 'workspace_list', 'workspace_find', 'workspace_search',
  'workspace_read', 'workspace_write', 'workspace_replace', 'workspace_exec', 'workspace_exec_background',
]);

// 本机 dev DB task_events(tool_call) 2026-11-18T05:36:41Z→2026-12-14T16:41:24Z 窗内有调用（37）
const DEV_CALLED = Object.freeze([
  'workspace_exec', 'workspace_read', 'workspace_write', 'workspace_replace', 'read_image',
  'todo_write', 'workspace_search', 'workspace_list', 'workspace_find', 'model3d_validate',
  'run_tool', 'model3d_propose', 'model3d_render', 'system_info', 'generate.model3d', 'search',
  'generate.image', 'generate.video', 'spawn_agent', 'process_status', 'list_agents',
  'skill_discover', 'wait_agent', 'workspace_exec_background', 'web_search', 'model3d_export',
  'model3d_recipe', 'svg_inspect', 'skill_get', 'model3d_inspect', 'query', 'web_fetch',
  'ask_user_question', 'read_video', 'model3d_asset', 'computer_authorize', 'read_agent_journal',
]);

// acceptance/** 显式 tool_used（7）
const EVAL_USED = Object.freeze([
  'browser_act', 'browser_connect', 'spawn_agent', 'web_fetch', 'workspace_exec', 'workspace_read', 'workspace_write',
]);

// 内核必备（agent 编排/目标/技能/提问；prompt 或评测链路直接依赖）
const CORE_EXTRA = Object.freeze([
  'list_agents', 'interrupt_agent', 'skill_discover', 'skill_preflight',
  'create_goal', 'get_goal', 'update_goal', 'ask_user_question', 'read_agent_journal',
]);

const GOLDEN_CORE_TOOLS = Object.freeze([
  ...new Set([...PROMPT_NAMED, ...DEV_CALLED, ...EVAL_USED, ...CORE_EXTRA]),
]);

const COMPAT_LEGACY_TOOLS = Object.freeze(['generate_methods', 'verify_state']);

// 物理 pack 归属（按 tool-defs 域模块；非 pack 域落 core）。generate 域物理在 packs/media。
const PACK_BY_DOMAIN = Object.freeze({
  'result-studio': 'result-studio',
  model3d: 'model3d',
  computer: 'computer',
  generate: 'media',
  svg: 'svg',
  godot: 'godot',
});
const DEFAULT_PACK = 'core';
// 定义在 session 域、handler 实际位于 packs/result-studio 的 2 件（仅标注 handlerPack）。
const HANDLER_PACK_OVERRIDES = Object.freeze({
  result_summary: 'result-studio',
  result_annotations_list: 'result-studio',
});

/**
 * 删除候选（仅证据；本包不删，等 owner 裁决）。
 * 每条含：tool、证据、风险、建议 / ownerDecision 状态。
 */
const DELETION_CANDIDATES = Object.freeze([
  Object.freeze({
    tool: 'generate_methods',
    tier: TIERS.COMPAT_LEGACY,
    evidence: 'dev 窗 0/1887 调用；无 handler/工具层测试；eval/flow/验收 0 调用；当前 prompt 0 提及；仅依赖 legacy analyses（dev DB 0 行）与无包提供的 provides.methods',
    risk: '中：历史 analysis 用户/result-studio 域 18→17；基线/标签/fixture/文档连带',
    recommendation: '第一删除候选；先标 compat-legacy，待 W8-20/W10-06 方向裁决',
    ownerDecision: 'pending',
  }),
  Object.freeze({
    tool: 'verify_state',
    tier: TIERS.COMPAT_LEGACY,
    evidence: 'dev 窗 0 调用；测试 0；eval/flow/验收 0 调用；当前 prompt 0 提及（W10-08 已删其指令）；handler 仍查 legacy analyses/datasets/copilot_plans',
    risk: '中：旧会话/自定义 prompt 可能调用；session 域 14→13；涉及 5 种 kind 的 legacy schema 语义',
    recommendation: '第二删除候选；先标 compat-legacy，确认无外部依赖后再删',
    ownerDecision: 'pending',
  }),
]);

function tierOf(name) {
  if (COMPAT_LEGACY_TOOLS.includes(name)) return TIERS.COMPAT_LEGACY;
  if (GOLDEN_CORE_TOOLS.includes(name)) return TIERS.GOLDEN_CORE;
  return TIERS.DOMAIN_PACK;
}

function packOf(domainName) {
  return PACK_BY_DOMAIN[domainName] || DEFAULT_PACK;
}

module.exports = {
  TIERS,
  PROMPT_NAMED,
  DEV_CALLED,
  EVAL_USED,
  CORE_EXTRA,
  GOLDEN_CORE_TOOLS,
  COMPAT_LEGACY_TOOLS,
  PACK_BY_DOMAIN,
  DEFAULT_PACK,
  HANDLER_PACK_OVERRIDES,
  DELETION_CANDIDATES,
  tierOf,
  packOf,
};
