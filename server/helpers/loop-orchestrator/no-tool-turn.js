'use strict';

/**
 * server/helpers/loop-orchestrator/no-tool-turn.js — 无原生工具调用轮的处理。
 *
 * 从 server/loop-orchestrator.js 拆出（保持主循环 <700 行、零行为变化）：
 *   - repairPlainTextToolCalls: BLOCK-179 正文工具块扫描提升为真实 tool_calls；
 *   - handleNoToolTurn: 截断自动续写守卫、Harness 验证门重试、resultEditCompletionGuard
 *     重试/失败与正常收尾判定。
 */

const logger = require('../../logger');
function repairPlainTextToolCalls({
  toolCalls,
  streamedText,
  msg,
  config,
  block179AvailableToolNames,
  scanPlainTextToolCalls,
  createCallId,
  emit: _emit,
}) {
  let effectiveToolCalls = toolCalls;
  let assistantContentForHistory = (msg && msg.content) || '';
  if (toolCalls.length === 0) {
    const repairScan = scanPlainTextToolCalls(streamedText || (msg && msg.content) || '', {
      availableToolNames: config.toolSurface ? config.toolSurface.getActiveToolNames() : block179AvailableToolNames,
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
      assistantContentForHistory = streamedText || (msg && msg.content) || '';
    } else if (repairScan.reasons.length > 0) {
      try { logger.info(`[block179] tool-call repair keep: ${JSON.stringify(repairScan.reasons)}`); } catch { /* log best-effort */ }
    }
  }
  return { effectiveToolCalls, assistantContentForHistory };
}

async function handleNoToolTurn({
  upJson,
  streamedText,
  msg,
  finalizing,
  reqBody,
  messages,
  continuationParts,
  continuationGuard,
  resolveTruncationTokens,
  CONTINUATION_PROMPT,
  harnessState,
  verifyRedStreak,
  checkHarnessVerifyGate,
  resultEditCompletionGuard,
  assessFinalizationResult,
  mergeContinuationText,
  emit: _emit,
  emitDone,
}) {
  const assessment = assessFinalizationResult(upJson, streamedText);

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
      return {
        action: 'break',
        assistantAcc: assessment.content,
        modelFinalized: true,
        verifyRedStreak,
      };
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
    return { action: 'continue', verifyRedStreak };
  }

  if (assessment.usable && !assessment.truncated) continuationGuard.recordStop();
  if (harnessState && assessment.usable && !assessment.truncated) {
    const gate = await checkHarnessVerifyGate({
      harnessState, streak: verifyRedStreak, messages, content: assessment.content || (msg && msg.content) || '',
    });
    if (gate.retry) {
      for (const evt of gate.events || []) _emit(evt);
      return { action: 'continue', verifyRedStreak: gate.streak };
    }
  }

  const editCompletion = assessment.usable
    ? resultEditCompletionGuard.assessTerminal()
    : { action: 'none' };
  if (editCompletion.action === 'retry') {
    messages.push({ role: 'assistant', content: assessment.content || (msg && msg.content) || '' });
    messages.push({ role: 'system', content: editCompletion.prompt });
    _emit({
      event: 'agent_status',
      phase: 'result_edit_completion_retry',
      attempt: 1,
      maxAttempts: 1,
      reason: editCompletion.reason,
      message: editCompletion.message,
    });
    return { action: 'continue', verifyRedStreak };
  }
  if (editCompletion.action === 'fail') {
    _emit({ choices: [{ delta: { content: editCompletion.message } }] });
    emitDone();
    return {
      action: 'break',
      assistantAcc: editCompletion.message,
      modelFinalized: true,
      verifyRedStreak,
    };
  }
  return {
    action: 'break',
    finalizationAttempts: 1,
    finalizationFailureReason: assessment.usable ? null : assessment.reason,
    assistantAcc: mergeContinuationText(continuationParts, assessment.content),
    modelFinalized: assessment.usable,
    verifyRedStreak,
  };
}

module.exports = { repairPlainTextToolCalls, handleNoToolTurn };
