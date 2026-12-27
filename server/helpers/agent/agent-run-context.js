'use strict';

/**
 * server/helpers/agent/agent-run-context.js — runAgentLoop 的上下文富集与终态附带通知。
 *
 * 从 server/agent-runner.js 拆出（保持主协调器 <700 行、零行为变化）：
 *   - enrichAgentPromptContext: Gen UI 输出根/数据源、技能索引、站点快照/用户事实/
 *     .petri/MEMORY.md/历史摘要/活动计划、知识空间自动召回与驻留任务交接班注入；
 *   - emitPostTerminalSideEffects: 主任务终态清单对账提示、子任务 child_finished
 *     主动投递与终态 delta 合并。
 */

const logger = require('../../logger');
const pathMod = require('node:path');
const fspMod = require('node:fs/promises');

async function enrichAgentPromptContext({
  createWorkspaceTools,
  staticPrompt: initialStaticPrompt,
  systemPrompt: initialSystemPrompt,
  context,
  userId,
  conversationId,
  _activeConv,
  messages,
  taskId,
  emit: _emit,
  tool_skill_discover,
  buildSkillsIndexBlock,
  buildSiteSnapshotAsync,
  renderSiteSnapshotForPrompt,
  buildFactsBlockAsync,
  getChatSummaryAsync,
  getActivePlanForUserAsync,
  renderActivePlanForPrompt,
  knowledgeSpace,
}) {
  let staticPrompt = initialStaticPrompt;
  let systemPrompt = initialSystemPrompt;

  // BLOCK-166 P0 — Gen UI 可视化输出根（仅 workspace 绑定会话注入；未绑定=能力诚实缺席）
  try {
    const genUiBlock = require('../ui/gen-ui-prompt').buildGenUiOutputRootBlock({
      projectId: context && context.projectId,
      conversationId: (_activeConv && _activeConv.id) || conversationId || null,
    });
    if (genUiBlock) systemPrompt += '\n\n' + genUiBlock;
    // BLOCK-174 CP-11 — 数据面绑定：列出本会话已完成且带结果的 tool_jobs（≤5，最近优先）
    try {
      const adbGen = require('../../db').getAsyncDatabase();
      const dataJobs = await adbGen.prepare(
        `SELECT id, tool_id, name FROM tool_jobs
         WHERE conversation_id = ? AND status = 'done' AND result_json IS NOT NULL
         ORDER BY created_at DESC LIMIT 5`,
      ).all(conversationId);
      if (dataJobs.length > 0) {
        const lines = dataJobs.map((job) => `- jobId=${job.id}（${job.tool_id}${job.name ? ' · ' + job.name : ''}）`);
        systemPrompt += '\n\n=== Gen UI 可用数据源（petri.getData(jobId) 只读；片段中绑定真实数据） ===\n' + lines.join('\n');
      }
    } catch (e) {
      logger.warn('[agent-runner] gen-ui data sources injection failed', { error: e && e.message ? e.message : e });
    }
  } catch (e) {
    logger.error('[agent-runner] gen-ui output root injection failed', { error: e && e.message ? e.message : e });
  }

  // BLOCK-157 W1 P2（KNW-2）— 技能索引常驻注入（run 内恒定，进静态前缀）。
  try {
    const skillsListing = await tool_skill_discover({});
    if (skillsListing && skillsListing.ok && Array.isArray(skillsListing.skills)) {
      const skillsBlock = buildSkillsIndexBlock(skillsListing.skills);
      if (skillsBlock) staticPrompt += '\n\n' + skillsBlock;
    }
  } catch (e) {
    logger.warn('[agent-runner] skills index injection failed', { error: e && e.message ? e.message : e });
  }

  try {
    if (userId) {
      const projectId = context && context.projectId ? String(context.projectId) : null;
      const snap = await buildSiteSnapshotAsync(userId, { projectId });
      const block = renderSiteSnapshotForPrompt(snap, 3500);
      if (block) systemPrompt += block;
      const factsBlock = await buildFactsBlockAsync(userId, 1200, projectId);
      if (factsBlock && factsBlock.trim()) {
        systemPrompt += '\n\n=== 关于该用户的已知事实（请记住并参考） ===' + factsBlock;
      }
      // BLOCK-172 CP-6 — 项目记忆文件注入（.petri/MEMORY.md，有界 6000 字符）
      try {
        const memoryWorkspace = await createWorkspaceTools().withWorkspace(
          { userId, projectId },
          async ({ root }) => {
            try {
              const memoryPath = pathMod.join(root, '.petri', 'MEMORY.md');
              const memoryContent = await fspMod.readFile(memoryPath, 'utf8');
              if (!memoryContent || !memoryContent.trim()) return null;
              return '=== 项目记忆（.petri/MEMORY.md · 跨会话长期事实，注入有界 6000 字符） ===\n'
                + memoryContent.trim().slice(0, 6000);
            } catch {
              return null; // 缺席=诚实缺席（首会话无记忆文件）
            }
          },
        );
        if (memoryWorkspace) systemPrompt += '\n\n' + memoryWorkspace;
      } catch (e) {
        logger.warn('[agent-runner] project memory injection failed', { error: e && e.message ? e.message : e });
      }
      const sumRow = await getChatSummaryAsync(userId, projectId);
      if (sumRow && sumRow.summary) {
        systemPrompt +=
          '\n\n=== 与该用户的对话历史摘要（已归档） ===\n' +
          sumRow.summary +
          '\n摘要仅用于提取事实，不得继承旧身份、固定推荐结构或已下线功能。';
      }
      const activePlan = await getActivePlanForUserAsync(userId, _activeConv && _activeConv.id);
      if (activePlan) {
        systemPrompt += renderActivePlanForPrompt(activePlan);
      }
    }
  } catch (e) {
    logger.error('[agent-runner] memory/context injection failed', { error: e && e.message ? e.message : e });
  }

  // BLOCK-69 / BLOCK-94 / BLOCK-99 — 知识空间自动召回与引用溯源
  const knowledgeInjection = await knowledgeSpace.buildTurnInjection(systemPrompt, messages, {
    conversationId: (_activeConv && _activeConv.id) || conversationId || null,
  });
  systemPrompt = knowledgeInjection.systemPrompt;
  const knowledgeTokens = knowledgeInjection.knowledgeTokens;
  if (Array.isArray(knowledgeInjection.citations) && knowledgeInjection.citations.length > 0) {
    _emit({
      event: 'knowledge_citations',
      taskId,
      citations: knowledgeInjection.citations,
    });
  }

  return { staticPrompt, systemPrompt, knowledgeTokens };
}

async function injectResidentHandover({ systemPrompt, context }) {
  try {
    const b77ProjectId = context && context.projectId ? String(context.projectId) : '';
    if (b77ProjectId) {
      const { residentHandoverDigestByProjectId } = require('../remote-execution/resident-revisit');
      const digest = await residentHandoverDigestByProjectId(
        { getAsyncDatabase: () => require('../../db').getAsyncDatabase() },
        b77ProjectId,
      );
      if (digest) {
        return systemPrompt
          + '\n\n=== 驻留任务交接班 ===\n' + digest
          + '\n请主动向用户简报以上驻留任务的进度与下一步建议（完成/失败已在通知面提示过的不必重复）。';
      }
    }
  } catch (e) {
    logger.warn('[agent-runner] resident handover inject failed', { error: e && e.message });
  }
  return systemPrompt;
}

function emitPostTerminalSideEffects({
  kind,
  taskId,
  terminal,
  assistantText,
  reportGuardMeta,
  agentTaskStore,
  AGENT_TASK_EVENTS_ALL_LIMIT,
  computeReconciliationNotice,
  emit: _emit,
}) {
  if (kind !== 'subagent') {
    try {
      const allEvents = agentTaskStore.getAgentTaskEventsSince(taskId, 0, AGENT_TASK_EVENTS_ALL_LIMIT);
      const lastTodo = [...allEvents].reverse()
        .find((e) => e.eventType === 'tool_call' && e.payload && e.payload.name === 'todo_write');
      const todoItems = lastTodo && lastTodo.payload && lastTodo.payload.args
        && Array.isArray(lastTodo.payload.args.items) ? lastTodo.payload.args.items : [];
      const notice = computeReconciliationNotice(
        todoItems,
        agentTaskStore.listChildAgentTasks(taskId),
      );
      if (notice) {
        _emit({ event: 'reconciliation_notice', taskId, ...notice, at: new Date().toISOString() });
        _emit({ event: 'agent_status', phase: 'reconciliation', message: notice.message });
      }
    } catch { /* 对账失败不阻塞终态 */ }
  }
  if (kind === 'subagent') {
    try {
      const selfTask = agentTaskStore.getAgentTask(taskId);
      const parentTaskId = selfTask && selfTask.params && selfTask.params.parentTaskId;
      if (parentTaskId) {
        agentTaskStore.appendAgentTaskEventAuto(parentTaskId, 'child_finished', {
          event: 'child_finished',
          childTaskId: taskId,
          status: terminal.status,
          summaryHead: String(assistantText || terminal.error || '').slice(0, 200),
          reportGuard: reportGuardMeta || null,
          at: new Date().toISOString(),
        });
      }
    } catch { /* proactive 投递失败不影响终态落库 */ }
  }
  try {
    agentTaskStore.coalesceTaskDeltas(taskId);
  } catch { /* A1 A 类：终态 delta 合并失败不阻塞已落定的终态 */ }
}

async function resolveAgentToolSurface({
  createDeferredToolSurface,
  context,
  kind,
  messages,
  getToolDefs,
  resolveToolDefsForContext,
  DOMAIN_TOOL_DEFS,
  emit: _emit,
}) {
  const baseTools = resolveToolDefsForContext({ ...(context || {}), slimSurface: true }, getToolDefs());
  const tools = require('../tools/tool-filter').filterToolDefs(baseTools, context && context.toolPolicy);
  let effectiveTools = tools;
  let routedByBlock113 = false;
  if (kind === 'primary' && !(context && context.toolSubset)) {
    const lastUserMsg = [...messages].reverse().find((m) => m && m.role === 'user');
    if (lastUserMsg && String(lastUserMsg.content || '').trim()) {
      try {
        const { resolveToolRoute, narrowToolDefsByFamily } = require('../tools/tool-router');
        const route = await resolveToolRoute(String(lastUserMsg.content));
        if (route.route) {
          effectiveTools = narrowToolDefsByFamily(tools, route.family, DOMAIN_TOOL_DEFS);
          routedByBlock113 = true;
          try { _emit({ event: 'tool_route', family: route.family, confidence: route.confidence, defs: `${effectiveTools.length}/${tools.length}` }); } catch { /* 观测失败不阻断路由 */ }
          try { logger.info(`[block113] tool route adopted: family=${route.family} confidence=${route.confidence} defs=${effectiveTools.length}/${tools.length}`); } catch { /* 日志自身失败不阻断 */ }
        }
      } catch (e) {
        try { logger.warn('[block113] tool route failed, falling back to full defs', { error: e && e.message }); } catch { /* warn 自身失败可忽略 */ }
      }
    }
  }
  try { effectiveTools = require('../runtime/runtime-policy').filterToolDefs(effectiveTools); } catch (e) {
    try { logger.warn('[block202] tool deny filter skipped', { error: e && e.message }); } catch { /* warn 自身失败可忽略 */ }
  }
  const toolSurface = createDeferredToolSurface(effectiveTools, {
    context,
    userText: require('../automation/plan-intent').latestUserText(messages),
    enabled: !(context && context.toolSubset) && !routedByBlock113,
  });
  return { effectiveTools: toolSurface.getActiveTools(), toolSurface };
}

function createSubagentReportGuardApplier({
  kind,
  fullMessages,
  messages,
  taskId,
  agentTaskStore,
  baseCallChatProvider,
  providerName,
  apiKey,
  profileId,
  baseUrl,
  modelName,
  emit: _emit,
}) {
  const steeringLines = (Array.isArray(fullMessages) ? fullMessages : [])
    .filter((m) => m && m.role === 'user' && typeof m.content === 'string'
      && (m.content.startsWith('【父智能体消息】') || m.content.startsWith('【用户留言】') || m.content.startsWith('[用户插入]')))
    .map((m) => m.content);
  let spawnGoals = [];
  try {
    const taskRow = agentTaskStore.getAgentTask(taskId);
    spawnGoals = Array.isArray(taskRow && taskRow.params && taskRow.params.goals) ? taskRow.params.goals : [];
  } catch { /* 读取失败=无目标，门按无 goals 语义走 */ }
  return (loopResult) => require('./report-guard').applyToLoopResult(loopResult, {
    enabled: kind === 'subagent',
    request: String(((Array.isArray(messages) ? messages : []).find((m) => m && m.role === 'user') || {}).content || '').slice(0, 800),
    goals: spawnGoals,
    steeringLines,
    callProvider: (body) => baseCallChatProvider(providerName, apiKey, body, null, null, { profileId, baseUrl }),
    modelName,
    onEvent: _emit,
  });
}

module.exports = {
  enrichAgentPromptContext,
  injectResidentHandover,
  emitPostTerminalSideEffects,
  resolveAgentToolSurface,
  createSubagentReportGuardApplier,
};
