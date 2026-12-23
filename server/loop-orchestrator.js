'use strict';

/**
 * loop-orchestrator.js
 *
 * Pure agent loop state machine extracted from agent-runner.js.
 * Contains:
 * - Loop body for-loop (MAX_AGENT_ITERS iterations), tool batch assembly
 *   (角色为 tool 的 messages 装配点在本文件 onResult —— post-s7-hygiene B-06)
 * - 6 loop state variables (loopState, loopRunId, loopSequence, loopIterations,
 *   loopAbortedByController, loopPublicConclusion)
 * - Thin wrappers wiring the extracted modules below
 *
 * UPG-P0-04 split（helpers/loop-orchestrator/，均不反向 require 本文件）:
 * - result-cards.js          结果卡 / 产物文件名纯函数
 * - vision-cache.js          BLOCK-155 单 run 读图记忆化缓存
 * - run-persistence.js       run/迭代持久化闭包（init / checkpoint / progress / loop_iteration 事件）
 * - provider-turn.js         单轮 provider 调用 + finalization 重试 + BLOCK-508 stall-resume + 流事件聚合
 * - post-turn.js             轮后收口（校验/诊断/决策/迭代落库/终态持久化）
 *
 * PHASE 3.1 split:
 * - NO harness-workflow-state references (avoids circular dependency)
 * - Receives dependencies via constructor/parameters
 * - Pure state machine, no system prompt or LLM client logic
 */

// W5-18（repair-roadmap-2026-12-07）— 事件/状态路径静默 catch 有界计数留痕：
// 此前 4 处裸 catch {} 完全无痕（终态恢复/解析/校验/修复策略选择），失败不可见。
// 分级=留痕不阻断（这些路径本就是 best-effort 容错面），计数有界（首 3 次 + 每 20 次
// warn 一行），不刷屏。
let silentCatchCount = 0;
function noteSilentCatch(where, e) {
  silentCatchCount += 1;
  if (silentCatchCount <= 3 || silentCatchCount % 20 === 0) {
    console.warn(`[loop-orchestrator] silent-catch #${silentCatchCount} at ${where}: ${(e && e.message) || e}`);
  }
}
// BLOCK-171 CP-1 — 运行内工具协作取消注册表（cancellable 族 AbortSignal 原语）
const {
  createToolCancellation,
  releaseToolCancellation,
} = require('./helpers/tools/tool-cancel-registry');
// BLOCK-171 CP-2 — 动态防护确认通道写侧（require-ack 放行真值，task 内内存态）
const {
  createGuardAcks,
  releaseGuardAcks,
} = require('./helpers/approval/guard-ack-store');
// BLOCK-180 P0 — 审批请求一等资源（任务内生命周期；注册/决策/指纹放行）
const {
  createApprovalRequests,
  releaseApprovalRequests,
} = require('./helpers/approval-request-store');
// BLOCK-244 Q1-REM — 结构化提问资源随任务释放（超时/取消如实降级）
const { releaseUserQuestions } = require('./helpers/agent/user-question-store');
// BLOCK-176 CP-18 — 任务级成本硬熔断（ai-settings costCapCny；上限未配置=零行为变化）
const { resolveCostCapCny, isCostCapExceeded } = require('./helpers/cost-cap');
const { getAiSettings } = require('./helpers/ai-settings');
const { summarizeAiUsage } = require('./helpers/ai-usage');
// UI-523 — 每次模型调用的实测用量事件（composer 计量条数据源；纯函数构造）
const { buildRunUsageEvent, createRunUsageTotals, accumulateRunUsage } = require('../vendor/kernel/model/run-usage.js');
// BLOCK-179 — 正文工具块修复提升（扫描+fail-closed 决策；keep 零行为变化）
const { scanPlainTextToolCalls } = require('./helpers/tools/tool-call-repair');
// EVO-1 — Observe 自观测写入咽喉（fail-soft；5 类 catch 点旁路落本地 incidents 表，零外发）
const { recordIncident } = require('./helpers/observability/incident-log');
const {
  MAX_AGENT_ITERS,
  MAX_CONTINUATION_CHAINS,
  shouldFinalizeAgentIteration,
  assessFinalizationResult,
  CONTINUATION_PROMPT,
  mergeContinuationText,
  resolveTruncationTokens,
  resolveOutputBudget,
  createAgentProgressRecorder,
  createContinuationGuard,
  runAgentToolCallBatch,
  buildToolCallEvent,
  buildToolResultEvent,
  emitReadOnlyResultOutput,
  createToolOutputStream,
  replaceToolResultData,
  serializeToolResultForModel,
  createAgentToolCallController,
  createModelResultState,
  executeToolCall,
  createRejectedToolResult,
  createCallId,
  createTraceId,
  createResultEditCompletionGuard,
  // W10-01 — 领域符号经 barrel 单入口消费（内核机器层禁直引 packs/，R6 门禁）
  createResultEditProgressRecorder,
  finalizeResultEditProgress,
} = require('./agent-tools');
// localizeToolResult 定义在 helpers/system-prompt（agent-tools 不导出它）。
// 此处曾错误地从 ./agent-tools 解构，得到 undefined，导致任何工具调用
// 在 localizeToolResult(envelope.data) 处抛 "not a function"，agent task 整体 failed。
const { localizeToolResult } = require('./helpers/system-prompt');
// BLOCK-51 P2 — 上下文熔断：预算估算 + 超窗修剪
const { runContextBudgetStep } = require('./agent-tools/context-budget-step');
const { countTokens } = require('./helpers/token-estimator');
const { createFreshnessTracker, applyFreshnessMark } = require('../vendor/kernel/agent/context-freshness.js');
// BLOCK-155 — 真·单通道 vision：用户图片附件行在请求体侧内联为 image_url 部件
//（纯变换，messages 本体不突变）；读图与 read_image 工具同源（vision-image-io）。
const { inlineVisionImagesForRequest, lastUserAttachmentImagePaths } = require('./agent-tools/vision-inline');
// BLOCK-511 S1.1 — 瞬断重试纯逻辑抽到 helpers/web/network-retry.js（主文件净减行），
// 新增 onBeforeRetry 钩子供重发前装载 BLOCK-508 重放过滤器（防已下发正文重复）。
// BLOCK-109 P1 语义不变：退避重试至多 retries 次、耗尽上抛、abort 即停。
const {
  callProviderWithNetworkRetry,
  TRANSIENT_NETWORK_ERROR,
} = require('./helpers/web/network-retry');
// UPG-P0-04 — runLoop 拆分出的 5 个职责模块（helpers/loop-orchestrator/，均不反向 require 本文件）：
// 结果卡纯函数 / vision 读缓存 / 运行持久化 / 单轮 provider 调用 / 轮后收口。
const { pushUniqueResultCard, buildResultCardFromRunTool } = require('../vendor/kernel/loop/result-cards.js');
const { createVisionImageCache } = require('./helpers/loop-orchestrator/vision-cache');
const { initLoopRun, persistProgressIteration, persistLoopPhase } = require('./helpers/loop-orchestrator/run-persistence');
const { runProviderTurn } = require('./helpers/loop-orchestrator/provider-turn');
const { processPostTurn } = require('./helpers/loop-orchestrator/post-turn');
const { initHarnessRun, makeHarnessDecisionVerifier, executeToolWithHarness, applyHarnessToolGuards, checkHarnessVerifyGate } = require('./helpers/loop-orchestrator/harness-integration').createHarnessIntegrationWithAgentTools({
  getToolContract: (name) => require('./agent-tools/registry').getToolContract(name),
  policy: { effectiveOperation: (...a) => require('./agent-tools/agent-tool-policy').effectiveOperation(...a), evaluateDynamicGuards: (...a) => require('./agent-tools/agent-tool-policy').evaluateDynamicGuards(...a), evaluateUserRules: (...a) => require('./agent-tools/agent-tool-policy').evaluateUserRules(...a) },
});

/**
 * Run the agent loop state machine.
 *
 * @param {object} opts
 * @param {Array} opts.messages - Full messages array (with system prompt at index 0)
 * @param {object} opts.toolCtx - Tool context
 * @param {function} opts.shouldAbort - Abort check function
 * @param {function} opts.emitToolResult - Callback for tool result events
 * @param {function} opts.emitAssistant - Callback for assistant events
 * @param {function} opts.emitDone - Callback for done event
 * @param {function} opts.callChatProvider - LLM provider call function
 * @param {object} opts.config - Configuration
 * @param {object} opts.conversationState - Conversation state from adapter
 * @returns {Promise<{assistantText: string, loopRunId: string|null, loopState: string|null}>}
 */
async function runLoop({
  messages,
  toolCtx,
  shouldAbort,
  // 契约名恢复（test/agent-runner-loop-orchestrator.test.mjs 源码扫描钉住 9 回调签名）；
  // emitToolResult/conversationState 函数体当前未消费，BLOCK-105 §7 Batch-3 先例=
  // 恢复绑定 + 抑制基线登记豁免（count=2）。
  emitToolResult,
  emitAssistant,
  emitDone,
  callChatProvider,
  config,
  conversationState,
}) {
  const {
    userId,
    _activeConv,
    apiKey,
    providerName,
    modelName,
    profileId,
    baseUrl,
    kind,
    parentLoopRunId,
    context,
    executionPolicy,
    contextWindow,
    thinkingLevel,
    // BLOCK-335 P0 — 判据驱动驾驶员：验证器投票（async fn；未传=现状语义零变化）
    decisionVerifier,
    // BLOCK-520 P2（OB-008）— 目标证据验证器（可选；未传=零行为变化）；
    // 与 decisionVerifier 同构但不改其默认 null（裁决2）。观测结果进终止判定。
    goalVerifier,
    // BLOCK-155 — 真·单通道 vision：chat.js 按所选渠道单源解析出（openai 系/
    // anthropic 且声明 vision 能力）；false/未传 = 恒等回旧 read_image 双通道
    visionInline,
  } = config;

  // ---------- Loop state variables (6 closures) ----------
  let loopState = null;
  let loopRunId = null;
  let loopSequence = 0;
  let loopIterations = [];
  let loopAbortedByController = false;
  // BLOCK-335 P0 — 验证红连续计数（跨迭代持久；验证绿即清零；上限在 loop-decision）
  let verifyRedStreak = 0;
  let loopPublicConclusion = null;
  let harnessState = null;

  // ---------- Internal state ----------
  // BLOCK-51 P2 — 上下文熔断：agent-runner 已把 safeCtx（>0）放入 config.contextWindow；
  // 这里做兜底归一（0/undefined → 64000），与 agent-runner 的 token_budget 口径一致。
  const loopContextWindow = (typeof contextWindow === 'number' && contextWindow > 0) ? contextWindow : 64000;
  // BLOCK-365（W1-F02）一次性 latch → 每轮重估 + 滞回防抖：修剪后须真实增长重新越过
  // 修剪后水位（滞回锚）才允许再修剪，防止贴线反复抖动。
  let contextBudgetTrims = 0;
  let contextBudgetHysteresisUntil = 0;
  // BLOCK-155 — vision 内联读图缓存（UPG-P0-04 抽到 helpers/loop-orchestrator/vision-cache.js）：
  // 与 read_image 同一条 resolveWorkspaceImagePath 解析链（本地/SSH 双变体 + 4MB/白名单守卫）；
  // data URL 按 attachment 相对路径记忆化，多轮迭代不重复读盘（fail-soft：失败返回 null）。
  const visionImageCache = createVisionImageCache({
    projectId: context && context.projectId,
    userId,
  });
  const assistantProgress = createAgentProgressRecorder();
  const toolResultEventsByCallId = {};
  const loopArtifactCache = {};
  // BLOCK-56 P1 — 本次任务生命周期内是否发生过请求级模型降级
  // （gateway 内 primary→备用切换）。任务级降级以此判定「单级不连环」。
  let modelFallbackOccurred = false;
  // BLOCK-56 P3 — 上下文保鲜：loop 生命周期内的内存 map（path → hash/readAt/iteration），
  // workspace_read 重复读取同文件时附 unchanged/changedSinceLastRead 标记（不自动重读）。
  const freshnessTracker = createFreshnessTracker();

  // ---------- Event emitter proxy ----------
  const _emit = (obj) => {
    emitAssistant(obj);
    // EVO-1 Observe — stall 类事件旁路（additive 观测，不改控制流；只认具名事件，零外发）：
    // provider_retry（llm-client 零输出重试）/ stream_stall（gateway 看门狗）/ stall_resume_exhausted（循环层耗尽）。
    if (obj && (obj.type === 'provider_retry' || obj.type === 'stream_stall' || obj.phase === 'stall_resume_exhausted')) {
      const stallCode = obj.reasonCode || obj.type || obj.phase;
      const stallMessage = typeof obj.reason === 'string' ? obj.reason : (typeof obj.error === 'string' ? obj.error : stallCode);
      recordIncident({
        source: 'stall',
        errorCode: stallCode,
        phase: obj.phase || (obj.type === 'provider_retry' ? 'retry' : 'stream'),
        message: stallMessage,
        context: { conversationId: _activeConv && _activeConv.id, taskId: toolCtx.taskId },
      });
    }
  };

  // UI-523 / BLOCK-255 C4 — 单次调用用量外发与 totals 累加（additive）；P1-1: 回喂 EWMA token 校准。
  const runUsageTotals = createRunUsageTotals();
  let lastToolDefinitionsTokens = 0;
  const _emitCallUsage = (upJson, meta) => {
    try {
      const payload = buildRunUsageEvent(upJson && upJson.usage, {
        conversationId: _activeConv && _activeConv.id,
        iteration: meta && meta.iteration, attempt: meta && meta.attempt, model: modelName, durationMs: meta && meta.durationMs,
      });
      if (payload) {
        accumulateRunUsage(runUsageTotals, payload);
        if (payload.promptTokens > 0 && modelName) {
          const estPrompt = require('./helpers/token-estimator').countMessages(messages) + lastToolDefinitionsTokens;
          require('../vendor/kernel/model/model-token-ratios.js').observeRatio(modelName, estPrompt, payload.promptTokens);
        }
        _emit(payload);
      } else { runUsageTotals.unmeasuredCalls += 1; }
    } catch { /* 观测面故障不阻塞主流程 */ }
  };

  // ---------- Loop persistence wrappers (UPG-P0-04：闭包实现见 helpers/loop-orchestrator/run-persistence.js) ----------

  function _loopInit(projectId, conversationId) {
    initLoopRun({
      loopRunId,
      executionPolicy,
      context,
      toolCtx,
      kind,
      parentLoopRunId,
      noteSilentCatch,
      emit: _emit,
      applyState: (next) => {
        if ('loopRunId' in next) loopRunId = next.loopRunId;
        if ('loopState' in next) loopState = next.loopState;
        if ('loopIterations' in next) loopIterations = next.loopIterations;
        if ('loopSequence' in next) loopSequence = next.loopSequence;
      },
    }, projectId, conversationId);
  }

  function _loopPersistProgressIteration(providerIteration, assistantToolActivitiesRef, eventsByCallId) {
    return persistProgressIteration({
      loopRunId, loopSequence, loopIterations, providerIteration, assistantProgress, toolCtx,
      assistantToolActivities: assistantToolActivitiesRef, toolResultEventsByCallId: eventsByCallId,
      harnessState: harnessState ? harnessState.toCheckpoint() : null, emit: _emit,
      applyState: (next) => { if ('loopSequence' in next) loopSequence = next.loopSequence; },
    });
  }

  function _loopPersistPhase(nextStatus, publicConclusion) {
    persistLoopPhase({ loopRunId, nextStatus, publicConclusion, emit: _emit });
  }

  // ---------- Pre-loop setup ----------
  const aborted = () => (typeof shouldAbort === 'function' ? shouldAbort() : false);
  const resultEditProgress = createResultEditProgressRecorder();
  const traceId = createTraceId();
  // BLOCK-244 Q1-REM — 审批资源在位时（交互运行），同参重复交给 loop_guard 审批层，
  // 不再由 repeated_tool_call 硬停抢先静默拒绝；无审批通道保持原硬停。
  const toolCallController = createAgentToolCallController({
    maxToolCalls: config.MAX_AGENT_TOOL_CALLS || 50,
    canAskApproval: () => Boolean(toolCtx && toolCtx.approvalRequests),
  });
  // BLOCK-179 — 正文工具块修复的可用名单（config.tools = run 声明面收窄后口径；
  // 名单外候选一律 keep，防演示/文档引用误提升）。
  const block179AvailableToolNames = new Set(
    (Array.isArray(config.tools) ? config.tools : [])
      .map((toolDef) => (toolDef && ((toolDef.function && toolDef.function.name) || toolDef.name)))
      .filter((name) => typeof name === 'string' && name),
  );
  const latestUserMessage = [...messages].reverse().find((message) => message && message.role === 'user');
  const resultEditCompletionGuard = createResultEditCompletionGuard({
    expectation: toolCtx.resultStudioCompletionExpectation,
    requestedOutcome: typeof latestUserMessage?.content === 'string' ? latestUserMessage.content : '',
  });
  const modelResultState = createModelResultState({
    projectId: toolCtx.projectId,
    traceId,
  });

  let assistantAcc = '';
  // 方案 B 续写各段正文：流式已逐帧下发，落库/历史必须拼成完整文本（刷新不得变短）。
  const continuationParts = [];
  let providerFailureReason = null;
  let finalizationAttempts = 0;
  let finalizationFailureReason = null;
  let pendingApprovalEmitted = false;
  let cancellationObserved = false;
  let modelFinalized = false;
  let fatalAgentError = null;
  const assistantResultCards = [];
  const assistantToolActivities = require('./agent-tools').createToolActivityRecorder();
  // UI-272 — 按迭代聚合模型思考段（reasoning_content），随结果返回供落库
  const reasoningByIteration = Object.create(null);
  const reqMaxTokensInit = resolveOutputBudget(loopContextWindow, config.toolCtx && config.toolCtx.generationDefaults && config.toolCtx.generationDefaults.maxTokens);
  const continuationGuard = createContinuationGuard({ maxChains: MAX_CONTINUATION_CHAINS, requestMaxTokens: reqMaxTokensInit });
  // ---------- Loop body ----------
  try {
    // BLOCK-171 CP-1: 每运行建工具取消注册表（task 锚定；run_tool 异步 job 走 /api/tools/cancel）。
    const toolCancellation = toolCtx.taskId ? createToolCancellation(toolCtx.taskId) : null;
    // Harness v2（UPG-P1-01）— 主链建 LoopRun + 产物验证/幂等/检查点/验收投票。
    harnessState = initHarnessRun({
      toolCtx, kind, context,
      ensureLoop: () => _loopInit(toolCtx.projectId, toolCtx.conversationId),
      getLoopRunId: () => loopRunId, noteSilentCatch,
    });
    const effectiveDecisionVerifier = typeof decisionVerifier === 'function' ? decisionVerifier : makeHarnessDecisionVerifier(harnessState);
    // BLOCK-172 CP-7 — 生成参数全局缺省（ai-settings generation 键/env 覆盖；
    // 未配置=0.4/16384 零行为变化）。预算 est/headroom 同源消费，口径一致。
    const generationDefaults = (typeof toolCtx === 'object' && toolCtx && typeof toolCtx.generationDefaults === 'object')
      ? toolCtx.generationDefaults
      : {};
    const reqTemperature = typeof generationDefaults.temperature === 'number' && generationDefaults.temperature >= 0 && generationDefaults.temperature <= 2
      ? generationDefaults.temperature
      : 0.4;
    // 输出预算按上下文窗口自适应：固定 16384 会让推理模型的思考段把正文饿死
    // （1M 窗口的 deepseek-flash 实测：completion_tokens 恰好 16384、正文为空）。
    const reqMaxTokens = resolveOutputBudget(loopContextWindow, generationDefaults.maxTokens);
    // BLOCK-176 CP-18 — 成本熔断上限一次性解析（env 覆盖 ai-settings costCapCny；
    // 未配置=null=不熔断）。每轮只查不解析；costCapAnnounced 防多轮重复提示。
    const costCapCny = resolveCostCapCny(getAiSettings(), process.env);
    let costCapAnnounced = false;
    // BLOCK-171 CP-2 — 确认通道：ctx.dynamicGuardAcks 注入（isGuardAcked 读侧
    // 早已在册；写侧首次接线——guard-ack 路由写、策略读，同 Set 引用即时生效）。
    if (toolCtx.taskId && !toolCtx.dynamicGuardAcks) {
      const guardAcks = createGuardAcks(toolCtx.taskId);
      if (guardAcks) toolCtx.dynamicGuardAcks = guardAcks;
    }
    // BLOCK-180 P0 — 审批请求资源与指纹放行集注入（拦截器注册请求/消耗指纹，
    // policy 读 ctx.approvedFingerprints 放行「放行一次」，guard-ack 路由决策）。
    if (toolCtx.taskId && !toolCtx.approvalRequests) {
      const approvalRequests = createApprovalRequests(toolCtx.taskId);
      if (approvalRequests) {
        toolCtx.approvalRequests = approvalRequests;
        // 同一 Set 双挂：路由决策侧经 store 写、policy 经 ctx 读（引用共享即时生效）
        toolCtx.approvedFingerprints = approvalRequests.approvedFingerprints;
      }
    }

    // UI-622 — 工具定义常量：schema JSON 也占上下文（每轮不再重复计数）。
    const toolDefinitionsTokens = (() => {
      try {
        return Array.isArray(config.tools) && config.tools.length > 0
          ? countTokens(JSON.stringify(config.tools))
          : 0;
      } catch { return 0; }
    })();
    lastToolDefinitionsTokens = toolDefinitionsTokens;

    for (let iter = 0; iter < MAX_AGENT_ITERS && !aborted(); iter++) {
      // BLOCK-249（Q4a）— 暂停门：只在**迭代边界**生效（进行中的工具不冻结）。
      // 取消优先：暂停等待里一旦 shouldAbort 为真立即返回，由循环正常收口。
      if (toolCtx && toolCtx.taskId) {
        const agentPause = require('../vendor/kernel/agent/agent-pause.js');
        if (agentPause.isPaused(toolCtx.taskId)) {
          await agentPause.waitWhilePaused(toolCtx.taskId, aborted);
          if (aborted()) break;
        }
      }
      _emit({ event: 'iter', n: iter + 1 });

      // Pre-turn controller check
      if (loopRunId && loopState && loopState !== 'running') {
        _emit({
          event: 'loop_phase',
          phase: loopState,
          loopRunId,
          publicConclusion: loopPublicConclusion,
          reason: 'controller_aborted',
        });
        loopAbortedByController = true;
        cancellationObserved = true;
        assistantAcc = loopPublicConclusion || '任务已被 Loop Controller 终止。已完成工作已保留。';
        break;
      }

      // Finalization check
      const finalizing = shouldFinalizeAgentIteration(iter, toolCallController);
      if (finalizing) {
        messages.push({
          role: 'system',
          content: toolCallController.capHit()
            ? '已达到显式配置的工具调用保护上限。请基于已收到的工具结果直接说明停止原因、已完成工作和未执行步骤，不要再调用工具，也不得声称尚未启动的工作正在执行。'
            : '检测到相同工具和参数反复调用，任务可能陷入异常循环。请停止调用工具，直接说明异常、已完成工作和未执行步骤；不得声称尚未启动的工作正在执行。',
        });
      }

      // BLOCK-176 CP-18 — 任务级成本硬熔断：每轮请求前查 conversation 维度 ai_usage
      // 累计成本，≥ 上限走与 capHit 同型的诚实收尾提示（不虚报完成）。
      // 上限未配置=不进入本分支（现状零变化）；读取失败 fail-open（观测面故障不停任务）。
      if (costCapCny != null && !costCapAnnounced) {
        try {
          const usage = summarizeAiUsage({ conversationId: toolCtx.conversationId });
          const check = isCostCapExceeded({ capCny: costCapCny, spentCny: usage && usage.estimatedCostCny });
          if (check.exceeded) {
            costCapAnnounced = true;
            _emit({ event: 'cost_cap_exceeded', capCny: check.capCny, spentCny: check.spentCny });
            messages.push({
              role: 'system',
              content: `已达到本任务配置的成本上限（估算累计 ¥${check.spentCny.toFixed(2)} ≥ 上限 ¥${check.capCny.toFixed(2)}）。请停止调用工具，基于已收到的结果直接说明停止原因、已完成工作和未执行步骤；不得声称尚未启动的工作正在执行。`,
            });
          }
        } catch { /* fail-open：成本观测面故障不熔断任务 */ }
      }

      // BLOCK-51 P2 / CP-5 / CP-7 / W1-F02 — 上下文预算步骤（BLOCK-366 外提至 agent-tools/context-budget-step）
      ({ contextBudgetTrims, contextBudgetHysteresisUntil } = await runContextBudgetStep({
        messages, loopContextWindow, reqMaxTokens, toolDefinitionsTokens, modelName,
        contextBudgetTrims, contextBudgetHysteresisUntil,
        callChatProvider, callProviderWithNetworkRetry, providerName, apiKey, userId, profileId, baseUrl,
        activeConvId: _activeConv && _activeConv.id, iter, emit: _emit,
      }));

      // BLOCK-155 — 真·单通道 vision：visionInline 开启时，本轮用户消息里的图片
      // 附件行（[附件: path（大小）]）在**请求体侧**内联为 image_url 部件。只影响
      // reqBody——messages 本体（agent-runner 持有的 fullMessages）绝不突变，
      // 上下文断路器/trim/事件面继续看到字符串 content。纯函数恒等场景（无图片行/
      // 全部读失败）返回原数组引用；任何异常 fail-closed 回旧路径（模型仍可走
      // read_image 工具兜底）。每轮迭代重算（消息数组会追加 assistant/tool 消息），
      // 磁盘/远端读经 visionImageCache 记忆化。
      let requestMessages = messages;
      if (visionInline) {
        try {
          requestMessages = await inlineVisionImagesForRequest(messages, {
            readImageDataUrl: visionImageCache.read,
          });
        } catch (e) {
          try { console.warn('[block155] vision inline failed, falling back to plain messages:', e && e.message); } catch {}
          requestMessages = messages;
        }
        // BLOCK-155 工具门：把「本 run 已成功内联的路径集合」挂到 toolCtx——模型若仍对
        // 当前轮已内联图片调 read_image（实测降概率不归零），vision-tools 门确定性短路，
        // 不花第二次视觉调用；历史轮图片与结果图（toolJobId）不受影响。
        if (requestMessages !== messages && toolCtx && typeof toolCtx === 'object') {
          const inlined = new Set(
            lastUserAttachmentImagePaths(messages).filter((p) => visionImageCache.get(p)),
          );
          if (inlined.size > 0) toolCtx.block155InlinedImagePaths = inlined;
        }
      }

      const reqBody = {
        ...(modelName ? { model: modelName } : {}),
        messages: requestMessages,
        // BLOCK-172 CP-7 — 全局缺省可配（ai-settings generation/env；未配置=0.4/16384）
        temperature: reqTemperature,
        max_tokens: reqMaxTokens, // 方案 B：用足够大的值让模型自然停止，而不是物理截断
        tools: finalizing ? undefined : config.tools,
        tool_choice: finalizing
          ? undefined
          : (resultEditCompletionGuard.requiresToolExecution()
            ? resultEditCompletionGuard.requiredToolChoice()
            : 'auto'),
      };

      // UPG-P0-04 — 单轮 provider 调用（attempt × 最终整理重试 × BLOCK-508 stall-resume ×
      // 流事件聚合 × UI-523 usage）抽到 helpers/loop-orchestrator/provider-turn.js；事件/返回值不变。
      const providerTurn = await runProviderTurn({
        iter,
        finalizing,
        aborted,
        reqBody,
        requestMessages,
        callChatProvider,
        providerName,
        apiKey,
        baseUrl,
        profileId,
        modelName,
        thinkingLevel,
        disableProviderFallback: config.disableProviderFallback,
        userId, taskId: (toolCtx && toolCtx.taskId) || null,
        conversationId: _activeConv && _activeConv.id,
        resultEditCompletionGuard,
        reasoningByIteration,
        emit: _emit,
        emitCallUsage: _emitCallUsage,
        applyState: (next) => {
          if ('finalizationAttempts' in next) finalizationAttempts = next.finalizationAttempts;
          if ('finalizationFailureReason' in next) finalizationFailureReason = next.finalizationFailureReason;
          if ('modelFallbackOccurred' in next) modelFallbackOccurred = next.modelFallbackOccurred;
        },
        finalizationAttempts,
        finalizationFailureReason,
        modelFallbackOccurred,
      });
      const { upJson, streamedText } = providerTurn;
      finalizationAttempts = providerTurn.finalizationAttempts;
      finalizationFailureReason = providerTurn.finalizationFailureReason;
      modelFallbackOccurred = providerTurn.modelFallbackOccurred;

      if (!finalizing && (!upJson || upJson.error || !upJson.choices)) {
        providerFailureReason = String(
          (upJson && (upJson.message || upJson.error || (upJson.choices ? 'no choice' : 'bad response')))
          || 'upstream error'
        );
        break;
      }

      const choice = upJson.choices[0];
      const msg = choice.message || {};
      const toolCalls = msg.tool_calls || [];

      if (finalizing) {
        const assessment = assessFinalizationResult(upJson, streamedText);
        assistantAcc = assessment.content;
        finalizationFailureReason = assessment.usable ? null : assessment.reason;
        modelFinalized = assessment.usable;
        break;
      }

      // BLOCK-179 — 正文工具块修复提升（此处恒非 finalizing——finalizing 已 break）。
      // 模型退化把工具调用写成正文时，扫描并提升为真实调用，任务不再静默死亡；
      // 退化原文诚实保留在 assistant 历史（可审计），修复决策经 agent_status 透明外发；
      // keep 决策（未知名/超上限/零候选）零行为变化，reasons 落 console 供开发观测。
      let effectiveToolCalls = toolCalls;
      let assistantContentForHistory = msg.content || '';
      if (toolCalls.length === 0) {
        const repairScan = scanPlainTextToolCalls(streamedText || msg.content || '', {
          availableToolNames: block179AvailableToolNames,
        });
        if (repairScan.decision === 'repair' && repairScan.calls.length > 0) {
          _emit({
            event: 'agent_status',
            phase: 'tool_call_repair',
            repaired: repairScan.calls.length,
            tools: repairScan.calls.map((call) => call.name),
            message: `检测到模型以文本形式输出工具调用（${repairScan.calls.length} 处），已自动修复为真实调用继续执行`,
          });
          effectiveToolCalls = repairScan.calls.map((call) => ({
            id: createCallId(),
            type: 'function',
            function: { name: call.name, arguments: call.arguments },
          }));
          assistantContentForHistory = streamedText || msg.content || '';
        } else if (repairScan.reasons.length > 0) {
          try { console.log(`[block179] tool-call repair keep: ${JSON.stringify(repairScan.reasons)}`); } catch {}
        }
      }

      if (effectiveToolCalls.length === 0) {
        let assessment = assessFinalizationResult(upJson, streamedText);
        
        // 方案 B complete：截断自动续写时受 continuationGuard 硬保护。
        // 任务完整性仍由模型自描述（finish_reason）决定；但若同一任务内
        // 连续截断到上限，主动收尾 + 提示用户继续，避免无限续写。
        if (assessment.usable && assessment.truncated && !finalizing) {
          continuationGuard.recordTruncation(resolveTruncationTokens(upJson, reqBody && reqBody.max_tokens));
          if (continuationGuard.capHit()) {
            _emit({
              event: 'agent_status',
              phase: 'continuation_cap_hit',
              reason: 'continuation_cap',
              snapshot: continuationGuard.snapshot(),
              message: '检测到连续多次回答被截断，已自动收尾当前任务。请基于以上内容继续追问，或在模型设置中调整单次输出上限。',
            });
            assistantAcc = assessment.content;
            modelFinalized = true;
            break;
          }
          messages.push({ role: 'assistant', content: assessment.content });
          continuationParts.push(assessment.content);
          messages.push({ role: 'user', content: CONTINUATION_PROMPT });
          _emit({
            event: 'agent_status',
            phase: 'continuation',
            reason: 'truncated_at_limit',
            message: '检测到回答被截断，正在自动续写…',
          });
          continue;
        }
        if (assessment.usable && !assessment.truncated) continuationGuard.recordStop();
        if (harnessState && assessment.usable && !assessment.truncated) {
          const gate = await checkHarnessVerifyGate({
            harnessState, streak: verifyRedStreak, messages, content: assessment.content || msg.content || '',
          });
          if (gate.retry) {
            verifyRedStreak = gate.streak;
            for (const evt of gate.events || []) _emit(evt);
            continue;
          }
        }
        
        // 上游本次没有可用正文时不得让结果工具守卫改写真因（空答复/预算耗尽/上游错误
        // 都必须原样透出），只在校验通过的回答上判定「伪成功结论」（2026-11-05 排查）。
        const editCompletion = assessment.usable
          ? resultEditCompletionGuard.assessTerminal()
          : { action: 'none' };
        if (editCompletion.action === 'retry') {
          messages.push({ role: 'assistant', content: assessment.content || msg.content || '' });
          messages.push({ role: 'system', content: editCompletion.prompt });
          _emit({
            event: 'agent_status',
            phase: 'result_edit_completion_retry',
            attempt: 1,
            maxAttempts: 1,
            reason: editCompletion.reason,
            message: editCompletion.message,
          });
          continue;
        }
        if (editCompletion.action === 'fail') {
          assistantAcc = editCompletion.message;
          _emit({ choices: [{ delta: { content: assistantAcc } }] });
          emitDone();
          modelFinalized = true;
          break;
        }
        finalizationAttempts = 1;
        finalizationFailureReason = assessment.usable ? null : assessment.reason;
        assistantAcc = mergeContinuationText(continuationParts, assessment.content);
        modelFinalized = assessment.usable;
        break;
      }

      const progress = assistantProgress.record(streamedText || msg.content, iter + 1);
      if (progress) _emit({ event: 'agent_progress', ...progress });

      await runAgentToolCallBatch({
        controller: toolCallController,
        toolCalls: effectiveToolCalls,
        createCallId,
        shouldAbort: aborted,
        onReserved: (accepted) => {
          messages.push({
            role: 'assistant',
            content: assistantContentForHistory,
            tool_calls: accepted,
          });
        },
        execute: async ({ name, args, callId }) => {
          if (name === 'run_tool' && executionPolicy.allowExecution) {
            _loopInit(toolCtx.projectId, toolCtx.conversationId);
          }
          assistantToolActivities.recordCall({ name, args, traceId, callId, iteration: iter + 1 });
          _emit(buildToolCallEvent({ name, args, traceId, callId, iteration: iter + 1 }));
          // BLOCK-33 P3 — workspace_exec 流式输出：增量经 tool_output 事件实时下发
          // UI-315 — emit 侧镜像进活动快照（输出尾部随 meta 落库，历史终端块可回放）
          const outputStream = createToolOutputStream({
            name, callId, traceId, iteration: iter + 1,
            emit: (evt) => {
              _emit(evt);
              if (evt && evt.event === 'tool_output') {
                assistantToolActivities.recordOutput({
                  name, callId, traceId,
                  text: evt.text,
                  truncated: evt.truncated === true,
                });
              }
            },
          });
          // Harness v2 — 恢复幂等重放 + 变更前快照（回滚依据）；验证/重试/回滚经 helper 收口。
          const harnessExec = await executeToolWithHarness({
            harnessState, name, args, callId, traceId, iteration: iter + 1, toolCtx,
            outputOptions: name === 'workspace_exec' ? { onOutput: outputStream.onOutput } : null,
            registerCancel: toolCancellation ? (id, n) => toolCancellation.register(id, n) : null,
            releaseCancel: toolCancellation ? (id) => toolCancellation.release(id) : null,
            executeToolCall, emit: _emit,
          });
          let envelope = harnessExec.envelope;
          outputStream.flush();
          let result = localizeToolResult(envelope.data);
          // BLOCK-56 P3 — workspace_read 附内容短指纹 + unchanged/changedSinceLastRead
          // 三态标记（内存 map 判定；不自动重读，重读与否由模型裁决）。
          if (name === 'workspace_read') {
            result = applyFreshnessMark(result, freshnessTracker, iter + 1);
          }
          if (harnessState && !harnessExec.replayEntry) {
            const guarded = await applyHarnessToolGuards({
              harnessState, name, args, callId, iteration: iter + 1, envelope,
              preImage: harnessExec.preImage, toolCtx, retryExecute: harnessExec.executeOnce,
              emit: _emit, noteSilentCatch, localize: localizeToolResult,
            });
            envelope = guarded.envelope;
            if (guarded.patch) result = guarded.patch;
          }
          resultEditCompletionGuard.recordToolResult(name, result);
          envelope = replaceToolResultData(envelope, result);

          // UI-384 — 只读结果内容镜像：read/list/find/search 结果格式化为有界
          // 文本尾部，走 exec 同款 tool_output 事件 + recordOutput 快照镜像
          // （前端行详情输出块点亮；随 meta 落库，历史会话可回放）。内部 fail-safe。
          emitReadOnlyResultOutput({
            name, result, callId, traceId, iteration: iter + 1,
            emit: _emit,
            recordOutput: assistantToolActivities.recordOutput,
          });

          let ackInfo = null;
          if (result && result.ackToken && result._ackPromise) {
            ackInfo = result._ackPromise;
            delete result._ackPromise;
          }
          // BLOCK-244 — 结构化提问：先发问题事件让前端渲染，再 await 用户回答。
          let questionInfo = null;
          if (result && result.needQuestion && result._questionPromise) {
            questionInfo = result._questionPromise;
            delete result._questionPromise;
          }
          if (name === 'run_tool' && result && typeof result === 'object') {
            if (result.needApproval) pendingApprovalEmitted = true;
            if (result.toolJobId && !result.needApproval) {
              pushUniqueResultCard(assistantResultCards, buildResultCardFromRunTool(result, context));
            }
          }
          const toolResultEvent = buildToolResultEvent(envelope, args, { iteration: iter + 1 });
          assistantToolActivities.recordResult(toolResultEvent);
          _emit(toolResultEvent);
          if (callId) toolResultEventsByCallId[callId] = toolResultEvent;

          if (ackInfo) {
            const ackResult = await ackInfo;
            if (ackResult && ackResult.timedOut) {
              result.unhandled = true;
              result.message = (result.message || '操作已记录') + '（⚠ 前端没有响应——可能当前页面没监听这个事件）';
              const ackEvent = buildToolResultEvent({ ...envelope, data: result }, args, { iteration: iter + 1 });
              ackEvent.summary = 'unhandled';
              assistantToolActivities.recordResult(ackEvent);
              _emit(ackEvent);
            } else if (ackResult && ackResult.info && ackResult.info.error) {
              result.unhandled = true;
              result.message = (result.message || '操作已记录') + '（前端报错：' + ackResult.info.error + '）';
            }
          }
          if (questionInfo) {
            const answered = await questionInfo;
            if (answered && answered.answered) {
              result.needQuestion = false;
              result.answered = true;
              result.answer = answered.answer;
            } else {
              result.needQuestion = false;
              result.timedOut = true;
              result.message = (result.message || '等待用户回答') + '（用户未在时限内回答，已跳过）';
            }
            const answerEvent = buildToolResultEvent({ ...envelope, data: result }, args, { iteration: iter + 1 });
            assistantToolActivities.recordResult(answerEvent);
            _emit(answerEvent);
            if (callId) toolResultEventsByCallId[callId] = answerEvent;
          }
          envelope = replaceToolResultData(envelope, result);
          return { envelope, result, args, name, callId };
        },
        reject: async ({ name, args, callId, error, message }) => {
          if (name === 'run_tool' && executionPolicy.allowExecution) {
            _loopInit(toolCtx.projectId, toolCtx.conversationId);
          }
          assistantToolActivities.recordCall({ name, args, traceId, callId, iteration: iter + 1 });
          _emit(buildToolCallEvent({ name, args, traceId, callId, iteration: iter + 1 }));
          let envelope = createRejectedToolResult(name, error, message, toolCtx, { traceId, callId });
          const result = localizeToolResult(envelope.data);
          envelope = replaceToolResultData(envelope, result);
          const toolResultEvent = buildToolResultEvent(envelope, args, { iteration: iter + 1 });
          assistantToolActivities.recordResult(toolResultEvent);
          _emit(toolResultEvent);
          return { envelope, result, args, name, callId };
        },
        onResult: ({ outcome }) => {
          messages.push({
            role: 'tool',
            tool_call_id: outcome.callId,
            name: outcome.name,
            content: serializeToolResultForModel(outcome.envelope, undefined, {
              state: modelResultState,
            }),
          });
        },
      });

      _loopPersistProgressIteration(iter + 1, assistantToolActivities, toolResultEventsByCallId);
    }

    cancellationObserved = aborted();

    // ---------- Post-turn loop processing (UPG-P0-04：实现见 helpers/loop-orchestrator/post-turn.js) ----------
    const postTurn = await processPostTurn({
      loopRunId,
      loopSequence,
      loopIterations,
      loopArtifactCache,
      loopAbortedByController,
      cancellationObserved,
      modelFinalized,
      loopState,
      loopPublicConclusion,
      verifyRedStreak,
      assistantProgress,
      assistantToolActivities,
      toolResultEventsByCallId,
      decisionVerifier: effectiveDecisionVerifier,
      goalVerifier,
      harnessState,
      toolCtx,
      context,
      userId,
      emit: _emit,
      persistPhase: _loopPersistPhase,
      noteSilentCatch,
      applyState: (next) => {
        if ('loopSequence' in next) loopSequence = next.loopSequence;
        if ('loopState' in next) loopState = next.loopState;
        if ('loopPublicConclusion' in next) loopPublicConclusion = next.loopPublicConclusion;
        if ('verifyRedStreak' in next) verifyRedStreak = next.verifyRedStreak;
      },
    });
    loopSequence = postTurn.loopSequence;
    loopIterations = postTurn.loopIterations;
    loopState = postTurn.loopState;
    loopPublicConclusion = postTurn.loopPublicConclusion;
    verifyRedStreak = postTurn.verifyRedStreak;
    // P1-2: 移除循环退出后的死 push（postTurn.verifyFeedback 在此处已无下一轮消费）。
    if (postTurn.verifyFeedback) {
      _emit({ event: 'agent_status', phase: 'verify_feedback_terminal', message: postTurn.verifyFeedback });
    }
    if (!cancellationObserved && !loopAbortedByController && modelFinalized) {
      emitDone();
    }

    if (providerFailureReason) {
      fatalAgentError = new Error(providerFailureReason);
      const final = finalizeResultEditProgress(resultEditProgress, {
        outcome: 'failed', reason: providerFailureReason || 'agent_run_failed',
      });
      if (final.terminal) _emit({ event: 'result_edit_progress', ...final.terminal });
      assistantAcc = final.assistantMessage;
      _emit({ choices: [{ delta: { content: assistantAcc } }] });
      _emit({ error: providerFailureReason });
      // BLOCK-376（S1 / G-04）——SSE 三态契约（done / error / task.failed）：失败分支
      // 发显式结构化终态，客户端不再依赖 500ms 轮询判死；run_terminal（生命周期书挡）
      // 与 error（兼容载荷）不变，本事件为 additive 结构化终态。
      _emit({
        event: 'task.failed',
        reason: providerFailureReason,
        reasonCode: 'agent_run_failed',
      });
    } else if (cancellationObserved || loopAbortedByController) {
      const final = finalizeResultEditProgress(resultEditProgress, {
        outcome: 'cancelled', reason: 'user_cancelled',
      });
      if (final.terminal) _emit({ event: 'result_edit_progress', ...final.terminal });
      assistantAcc = final.assistantMessage;
      _emit({ event: 'agent_cancelled', reason: 'user_cancelled' });
    } else if (!assistantAcc || assistantAcc.trim().length === 0) {
      const fallbackMsg = require('./agent-tools').buildFinalizationFallbackMessage({
        attempts: finalizationAttempts,
        reason: finalizationFailureReason,
        anomaly: toolCallController.anomaly,
        lastStageConclusion: assistantProgress.snapshot().slice(-1)[0]?.content,
      });
      _emit({ choices: [{ delta: { content: fallbackMsg } }] });
      assistantAcc = fallbackMsg;
    }
  } catch (e) {
    fatalAgentError = e;
    cancellationObserved = cancellationObserved || aborted();
    if (_activeConv && resultEditProgress.snapshot().length > 0) {
      const final = finalizeResultEditProgress(resultEditProgress, {
        outcome: cancellationObserved ? 'cancelled' : 'failed',
        reason: cancellationObserved ? 'user_cancelled' : 'agent_run_failed',
      });
      if (final.terminal) _emit({ event: 'result_edit_progress', ...final.terminal });
      assistantAcc = final.assistantMessage;
    }
    _emit({ error: e.message });
    if (loopRunId && !cancellationObserved) {
      _loopPersistPhase('failed', 'Harness Loop 收口失败，执行记录与已有产物已保留。');
    }
  }

  // EVO-1 Observe — 顶层 fatal 自观测（fail-soft；覆盖 providerFailure 与 catch 两条赋值路径，
  // 排除用户主动取消；message 交 incident-log 脱敏，raw 不落库，零外发）。
  if (fatalAgentError && !cancellationObserved) {
    recordIncident({
      source: 'fatal',
      errorCode: 'agent_run_failed',
      phase: providerFailureReason ? 'provider_failure' : 'harness_catch',
      message: fatalAgentError && fatalAgentError.message,
      context: { conversationId: _activeConv && _activeConv.id, taskId: toolCtx.taskId, cancellationObserved },
    });
  }

  // BLOCK-171 CP-1 — 运行收口释放取消注册表（防 task 键泄漏）。
  if (toolCtx.taskId) releaseToolCancellation(toolCtx.taskId);
  // BLOCK-171 CP-2 — 确认集随运行收口释放（「本任务总是放行」= 任务生命周期）。
  if (toolCtx.taskId) releaseGuardAcks(toolCtx.taskId);
  // BLOCK-180 P0 — 审批请求资源随任务释放（同上生命周期；过期惰性判定，
  // 不靠定时器，释放即终局）。
  if (toolCtx.taskId) releaseApprovalRequests(toolCtx.taskId);
  if (toolCtx.taskId) releaseUserQuestions(toolCtx.taskId);

  return {
    assistantText: assistantAcc,
    // BLOCK-34 P1 — 工具活动 recorder 随结果返回，供 agent-runner 落库到
    // 会话消息 meta（修复「任务完成后工具记录消失」：此前落库传 null）。
    assistantToolActivities,
    // UI-272 — 思考段随结果返回，供 agent-runner 落库到消息 meta
    reasoningByIteration,
    // BLOCK-108 P1 — 阶段进度（每轮过渡叙述）recorder 随结果返回：此前
    // 落库传 null，meta.progressUpdates 从未持久化，历史刷新后过渡叙述
    // 全部消失（与 BLOCK-34 P1 工具记录消失同构的漏传，实机腿抓真）。
    assistantProgress,
    // BLOCK-255 C4 — 本轮 usage 合计（calls/tokens/cache/duration/models），
    // 随助手消息 meta 落库；unmeasuredCalls 单列，不把不可算写成 0。
    usageTotals: runUsageTotals,
    loopRunId,
    loopState,
    toolResultEventsByCallId,
    loopArtifactCache,
    loopIterations,
    assistantResultCards,
    cancellationObserved,
    loopAbortedByController,
    providerFailureReason,
    finalizationAttempts,
    fatalAgentError,
    pendingApprovalEmitted,
    // BLOCK-56 P1 — 任务级降级判定依据：本任务是否已发生过请求级降级
    modelFallbackOccurred,
  };
}

module.exports = { runLoop, callProviderWithNetworkRetry, TRANSIENT_NETWORK_ERROR };
