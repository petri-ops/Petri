'use strict';

/**
 * server/helpers/loop-orchestrator/tool-batch-exec.js — runLoop 单轮工具批次执行。
 *
 * 从 server/loop-orchestrator.js 拆出（保持主循环 <700 行、零行为变化）：
 *   执行 runAgentToolCallBatch 回调（流式输出镜像、Harness 执行与守卫、
 *   只读结果镜像、ack/question 等待、拒绝回执与模型消息回写）。
 */

async function executeAgentToolBatch({
  runAgentToolCallBatch,
  toolCallController,
  effectiveToolCalls,
  createCallId,
  aborted,
  messages,
  assistantContentForHistory,
  config,
  executionPolicy,
  toolCtx,
  context,
  iter,
  traceId,
  harnessState,
  toolCancellation,
  assistantToolActivities,
  assistantResultCards,
  toolResultEventsByCallId,
  freshnessTracker,
  resultEditCompletionGuard,
  modelResultState,
  loopInit: _loopInit,
  noteSilentCatch,
  emit: _emit,
  buildToolCallEvent,
  buildToolResultEvent,
  createToolOutputStream,
  executeToolWithHarness,
  applyHarnessToolGuards,
  executeToolCall,
  localizeToolResult,
  applyFreshnessMark,
  replaceToolResultData,
  emitReadOnlyResultOutput,
  pushUniqueResultCard,
  buildResultCardFromRunTool,
  createRejectedToolResult,
  serializeToolResultForModel,
  onPendingApproval,
}) {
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
      if (config.toolSurface) config.toolSurface.noteToolCalled(name);
      if (name === 'run_tool' && executionPolicy.allowExecution) {
        _loopInit(toolCtx.projectId, toolCtx.conversationId);
      }
      assistantToolActivities.recordCall({ name, args, traceId, callId, iteration: iter + 1 });
      _emit(buildToolCallEvent({ name, args, traceId, callId, iteration: iter + 1 }));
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
      let questionInfo = null;
      if (result && result.needQuestion && result._questionPromise) {
        questionInfo = result._questionPromise;
        delete result._questionPromise;
      }
      if (name === 'run_tool' && result && typeof result === 'object') {
        if (result.needApproval && typeof onPendingApproval === 'function') onPendingApproval();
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
}

module.exports = { executeAgentToolBatch };
