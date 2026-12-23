'use strict';

/**
 * helpers/loop-orchestrator/provider-turn.js — runLoop 单轮 provider 调用段。
 *
 * UPG-P0-04 从 loop-orchestrator.js 抽出（原 for(iter) 内 831–1023 行）：
 *   - finalizing 时的 attempt 循环（MAX_FINALIZATION_ATTEMPTS）与
 *     buildFinalizationRetryRequest / assessFinalizationResult 重试判定；
 *   - BLOCK-109 网络瞬断重试包裹（callProviderWithNetworkRetry）与
 *     BLOCK-511 S1.1 重发前重放过滤钩子；
 *   - BLOCK-508 stall-resume 外层循环（重放过滤器 + 退避 + 事件）；
 *   - 流事件聚合：content_delta → streamedText/SSE、reasoning_delta → 按迭代聚合、
 *     model_fallback / provider_retry 投影、modelRouting 降级兜底；
 *   - UI-523 每次调用结束的实测 usage 外发（_emitCallUsage 由主文件注入）。
 *
 * 本模块不持有 runLoop 状态：只接收本轮输入并返回 { upJson, streamedText,
 * finalizationAttempts, finalizationFailureReason, modelFallbackOccurred }，
 * 事件经注入的 _emit 原序外发。不反向 require loop-orchestrator.js。
 */

const {
  MAX_FINALIZATION_ATTEMPTS,
  assessFinalizationResult,
  buildFinalizationRetryRequest,
  finalizationFallbackReason,
} = require('../agent/agent-loop-control');
const {
  shouldResumeOnStall: shouldResumeStall508,
  createResumeEventFilter: createResumeFilter508,
  buildGenerationCheckpoint: buildGenCheckpoint508,
  STALL_RESUME_LIMITS: STALL_LIMITS_508,
} = require('../../../vendor/kernel/loop/loop-stall-resume.js');
const { callProviderWithNetworkRetry } = require('../web/network-retry');

/**
 * 执行一轮 provider 调用（finalizing 时最多 MAX_FINALIZATION_ATTEMPTS 次 attempt；
 * 每次 attempt 内含 BLOCK-508 stall-resume 续跑与 BLOCK-109 网络瞬断重试）。
 *
 * @param {object} d
 * @param {number} d.iter 当前 loop 迭代号（0 起；事件/用量按 iter + 1 计）
 * @param {boolean} d.finalizing 是否处于最终整理阶段
 * @param {() => boolean} d.aborted 取消检查
 * @param {object} d.reqBody 本轮请求体
 * @param {Array} d.requestMessages 视觉内联后的请求消息（供重放 checkpoint 摘要）
 * @param {Function} d.callChatProvider LLM 调用通道
 * @param {string} d.providerName
 * @param {string} d.apiKey
 * @param {string} d.baseUrl
 * @param {string} d.profileId
 * @param {string} d.modelName
 * @param {string|undefined} d.thinkingLevel
 * @param {boolean} d.disableProviderFallback config.disableProviderFallback
 * @param {string} d.userId
 * @param {string|undefined} d.conversationId
 * @param {object} d.resultEditCompletionGuard 结果编辑完成守卫（流式 gate 消费 .required）
 * @param {object} d.reasoningByIteration 按迭代聚合的思考段（原地写入）
 * @param {(evt: object) => void} d.emit 主文件事件外发（_emit）
 * @param {(upJson: object|undefined, meta: object) => void} d.emitCallUsage 主文件用量外发（_emitCallUsage）
 * @param {(next: object) => void} d.applyState 状态写回（finalizationAttempts / finalizationFailureReason / modelFallbackOccurred；与原闭包同点写入，异常中止时已写状态不丢）
 * @param {number} d.finalizationAttempts 进入本段前的整理尝试计数
 * @param {string|null} d.finalizationFailureReason 进入本段前的整理失败原因
 * @param {boolean} d.modelFallbackOccurred 进入本段前是否已发生请求级降级
 * @returns {Promise<{upJson: object|undefined, streamedText: string, finalizationAttempts: number, finalizationFailureReason: string|null, modelFallbackOccurred: boolean}>}
 */
async function runProviderTurn({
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
  disableProviderFallback,
  userId, taskId = null,
  conversationId,
  resultEditCompletionGuard,
  reasoningByIteration,
  emit: _emit,
  emitCallUsage: _emitCallUsage,
  applyState,
  finalizationAttempts: initialFinalizationAttempts,
  finalizationFailureReason: initialFinalizationFailureReason,
  modelFallbackOccurred: initialModelFallbackOccurred,
}) {
  let finalizationAttempts = initialFinalizationAttempts;
  let finalizationFailureReason = initialFinalizationFailureReason;
  let modelFallbackOccurred = initialModelFallbackOccurred;
  // BLOCK-508 现场与 attempt 循环（以下保持拆分前逐行语义）
  let streamedText = '';
  let upJson;
  // BLOCK-508 — 循环层 stall-resume 现场：已发文本/工具游标 + 重放过滤器（仅非 finalizing）
  let srReplayFilter = null;
  let srEmittedTextLength = 0;
  let srEmittedToolIds = [];
  const srStartedAt = Date.now();
  const attemptLimit = finalizing ? MAX_FINALIZATION_ATTEMPTS : 1;
  for (let attempt = 1; attempt <= attemptLimit && !aborted(); attempt++) {
    streamedText = '';
    const protocolRecoveryAttempt = finalizing && attempt > 1;
    // UI-523 — 端到端耗时实测（含网络与首 token 前 prefill），与
    // ai_usage.latency_ms 同口径；用于 tok/s 与「最近一次调用」读数。
    const callStartedAt = Date.now();
    // 最终整理重试换请求体：加「不要输出思考过程、只给完整最终答复」提示并去掉工具，
    // 否则推理模型会在同一预算里再次把正文饿死（2026-11-05 用户实测）。
    const attemptBody = protocolRecoveryAttempt
      ? buildFinalizationRetryRequest(reqBody)
      : reqBody;
    // BLOCK-109 P1 — 网络瞬断重试包裹（finalizing 走既有 attempt 循环不叠加）
    // BLOCK-508 — 外层 stall-resume：已出字后 idle stall 不再直接失败，自动续跑+去重。
    let srAttempt = 0;
    for (;;) {
    if (srAttempt > 0) {
      // 续跑前建立本次重放过滤器（优先精确前缀匹配，工具 id 集合去重）
      const cp508 = buildGenCheckpoint508({
        messages: requestMessages,
        emittedTextLength: srEmittedTextLength,
        emittedToolCallIds: srEmittedToolIds,
        attempt: srAttempt,
      });
      srReplayFilter = createResumeFilter508(/** @type {any} */ ({ ...cp508, emittedText: streamedText }));
      const backoff = STALL_LIMITS_508.backoffMsByAttempt[Math.min(srAttempt, STALL_LIMITS_508.backoffMsByAttempt.length - 1)] || 0;
      if (backoff > 0) await new Promise((r) => setTimeout(r, backoff));
      _emit({
        event: 'agent_status',
        phase: 'stall_resume',
        reasonCode: 'stream_stalled_no_output',
        attempt: srAttempt + 1,
        message: '模型流式响应停滞，正在从已生成内容后自动续跑（无需重试整轮）',
      });
    }
    upJson = await callProviderWithNetworkRetry(
      () => callChatProvider(
        providerName,
        apiKey,
        attemptBody,
        {
        userId, taskId: taskId || null,
        conversationId,
        kind: attempt > 1 ? 'agent_finalization_retry' : 'agent_iter',
      },
      protocolRecoveryAttempt ? undefined : (rawEvent) => {
        // BLOCK-508 — 续跑重放去重：已交付的重复帧在入口吞掉，用户侧零重复。
        let event = rawEvent;
        if (srReplayFilter && event) {
          event = srReplayFilter(event);
          if (event && event.suppressed === true) return;
        }
        // BLOCK-56 P1 — 请求级降级事件透传（_emit 落 task_events + SSE）。
        if (event && event.type === 'model_fallback') {
          modelFallbackOccurred = true;
          applyState({ modelFallbackOccurred: true });
          _emit({
            event: 'model_fallback',
            scope: 'request_level',
            role: event.role || null,
            fromProfileId: event.fromProfileId || null,
            toProfileId: event.toProfileId || null,
            reason: event.reason || null,
            message: '模型服务异常，本次调用已自动降级到备用模型继续',
          });
          return;
        }
        // BLOCK-365（W1）重试可观测：首 token 停滞自动重试投影为 agent_status（带原因码）
        if (event && event.type === 'provider_retry') {
          _emit({
            event: 'agent_status',
            phase: 'provider_retry',
            reasonCode: event.reason || 'provider_retry',
            attempt: event.attempt || null,
            message: '模型首 token 长时间无响应，已自动重试本次调用',
          });
          return;
        }
        if (event.type === 'tool_call_delta') {
          const tcId = typeof event.id === 'string' ? event.id : (event.delta && typeof event.delta.id === 'string' ? event.delta.id : null);
          if (tcId && !srEmittedToolIds.includes(tcId)) srEmittedToolIds.push(tcId);
        }
        if (event.type === 'content_delta' && event.content && !aborted()) {
          streamedText += event.content;
          srEmittedTextLength += event.content.length;
          if (!resultEditCompletionGuard.required) {
            _emit({ choices: [{ delta: { content: event.content } }] });
          }
        }
        // UI-272 — 思考段增量：按迭代聚合（截断 6K）并实时下发前端
        if (event.type === 'reasoning_delta' && event.content && !aborted()) {
          const key = String(iter + 1);
          const prev = reasoningByIteration[key] || '';
          if (prev.length < 6144) {
            reasoningByIteration[key] = (prev + event.content).length > 6144
              ? (prev + event.content).slice(0, 6144) + '\n…（思考段已截断）'
              : prev + event.content;
          }
          if (!resultEditCompletionGuard.required) {
            _emit({ choices: [{ delta: { reasoning_content: event.content } }] });
          }
        }
      },
      {
        baseUrl,
        profileId,
        modelOverride: modelName,
        // BLOCK-56 P1 — 降级续跑任务关闭请求级 fallback（单级不连环）
        ...(disableProviderFallback ? { disableFallback: true } : {}),
        // BLOCK-81 P1 — 思考档位透传（未设置＝undefined＝不发任何思考参数）
        ...(thinkingLevel ? { thinkingLevel } : {}),
        ...(protocolRecoveryAttempt ? {
          fallbackWhen: (result) => finalizationFallbackReason(result, streamedText),
        } : {}),
        // BLOCK-109-CORE-ARCH 增量：流中断穿透到重试包装；P1-1: 禁叠内部重试避免 4x3=12 风暴。
        errorsAsRejections: true,
        stallRetryDelaysMs: [],
      }
      ),
      {
        retries: 2,
        baseDelayMs: 3000,
        log: (message) => _emit({ event: 'agent_status', phase: 'network_retry', message }),
        isAborted: aborted,
        // BLOCK-511 S1.1 — 重发前若已有下发（文本或工具增量），装载 BLOCK-508 同款重放过滤器。
        onBeforeRetry: () => {
          if (srEmittedTextLength > 0 || srEmittedToolIds.length > 0) {
            srReplayFilter = createResumeFilter508(/** @type {any} */ ({
              emittedText: streamedText,
              emittedTextLength: srEmittedTextLength,
              emittedToolCallIds: srEmittedToolIds,
            }));
          }
        },
      }
    );
    // BLOCK-508 — stall 且可续跑则重发（已出字也覆盖）；耗尽/非 stall/abort 则退出循环走既有终态。
    if (!finalizing && upJson && upJson.error === 'stream_stalled' && !aborted()) {
      const verdict508 = shouldResumeStall508({
        error: upJson.error,
        emittedOutput: upJson.emittedOutput,
        emittedTextLength: srEmittedTextLength,
        emittedToolCallIds: srEmittedToolIds,
        attempt: srAttempt,
        elapsedMs: Date.now() - srStartedAt,
        budgetMs: STALL_LIMITS_508.maxTotalBudgetMs,
        limits: STALL_LIMITS_508,
      });
      if (verdict508.action === 'resume') {
        srAttempt = verdict508.nextAttempt;
        continue;
      }
      _emit({
        event: 'agent_status',
        phase: 'stall_resume_exhausted',
        reasonCode: verdict508.reason,
        attempt: srAttempt + 1,
        message: '模型连续停滞，自动续跑已达上限，本次调用如实结束',
      });
    }
    srReplayFilter = null; // 本轮调用链结束，清除重放过滤
    break; // BLOCK-508 stall-resume while 唯一正常出口
    }
    // BLOCK-56 P1 — finalization 档不传 onEvent，modelRouting 兜底追踪
    if (upJson && upJson.modelRouting && upJson.modelRouting.fallbackFrom) {
      modelFallbackOccurred = true;
      applyState({ modelFallbackOccurred: true });
    }
    // UI-523 — 每次调用结束发一条实测 usage（失败返回通常无 usage，构造器跳过）。
    // 观测事件，additive：不进请求体、不改控制流。
    _emitCallUsage(upJson, { iteration: iter + 1, attempt, durationMs: Date.now() - callStartedAt });
    if (!finalizing) break;
    finalizationAttempts = Math.max(finalizationAttempts, attempt);
    applyState({ finalizationAttempts });
    const assessment = assessFinalizationResult(upJson, streamedText);
    finalizationFailureReason = assessment.usable ? null : assessment.reason;
    applyState({ finalizationFailureReason });
    if (protocolRecoveryAttempt && assessment.usable && assessment.content) {
      _emit({ choices: [{ delta: { content: assessment.content } }] });
    }
    if (assessment.usable || !assessment.retryable || attempt >= attemptLimit) break;
    _emit({
      event: 'agent_status',
      phase: 'finalization_retry',
      attempt: attempt + 1,
      maxAttempts: attemptLimit,
      reason: assessment.reason,
      message: '模型未返回可展示的最终说明，正在自动重试整理…',
    });
  }
  return {
    upJson,
    streamedText,
    finalizationAttempts,
    finalizationFailureReason,
    modelFallbackOccurred,
  };
}

module.exports = { runProviderTurn };
