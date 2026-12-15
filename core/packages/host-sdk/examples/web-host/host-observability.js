'use strict';

/**
 * 第二宿主 Web Host 的 OBS-1 观测适配（仅 std observability 公共原语 + 宿主回调；不读 env）。
 */

const { createObservability, traceIdForTask } = require('../../../std/observability.js');

function createWebHostObservability(input = {}) {
  const token = typeof input.token === 'string' ? input.token : '';
  const options = input.options && typeof input.options === 'object' ? input.options : {};
  const observability = createObservability({
    service: 'host-sdk-web-host',
    secrets: [token],
    logFile: typeof options.logFile === 'string' ? options.logFile : null,
    metricsFile: typeof options.metricsFile === 'string' ? options.metricsFile : null,
    thresholds: options.thresholds,
    maxTrackedTasks: options.maxTrackedTasks,
  });

  function recordApprovalEvent(event) {
    if (!event || typeof event !== 'object') return;
    const taskId = String(event.taskId || '') || 'unknown';
    const request = event.request && typeof event.request === 'object' ? event.request : {};
    const context = request.context && typeof request.context === 'object' ? request.context : {};
    if (event.type === 'approval_requested') {
      observability.approvalRequested({
        taskId,
        traceId: traceIdForTask(taskId),
        approvalId: request.requestId,
        toolCallId: context.callId,
        toolName: request.toolName,
        ...(request.scope ? { scope: request.scope } : {}),
      });
    } else if (event.type === 'approval_resolved') {
      observability.approvalResolved({
        taskId,
        traceId: traceIdForTask(taskId),
        approvalId: request.requestId,
        toolCallId: context.callId,
        toolName: request.toolName,
        status: request.status || (request.decision === 'approve' ? 'approved' : request.decision === 'deny' ? 'denied' : 'unknown'),
        ...(request.decisionReason ? { reason: request.decisionReason } : {}),
      });
    }
  }

  function createDispatcher(sdk) {
    return {
      async dispatch(call, meta) {
        const taskId = String((meta && meta.taskId) || (call && call.taskId) || 'unknown');
        const toolCallId = String((call && call.callId) || 'unknown');
        const toolName = String((call && call.tool) || 'unknown');
        const traceId = traceIdForTask(taskId);
        observability.toolStarted({ taskId, traceId, toolCallId, toolName });
        try {
          const res = await sdk.toolDispatcher.dispatch(call, meta);
          const ok = Boolean(res && res.ok === true);
          const rawError = ok ? null : (res && res.error && typeof res.error === 'object'
            ? (res.error.code || res.error.message)
            : (res && res.error));
          observability.toolFinished({
            taskId, traceId, toolCallId, toolName, ok,
            errorCode: ok ? null : (rawError ? String(rawError) : 'tool_failed'),
          });
          return res;
        } catch (error) {
          observability.toolFinished({
            taskId, traceId, toolCallId, toolName, ok: false,
            errorCode: error && error.code ? String(error.code) : 'tool_dispatch_failed',
          });
          throw error;
        }
      },
    };
  }

  function recordTaskStarted(taskId) {
    observability.taskStarted({ taskId, traceId: traceIdForTask(taskId) });
  }

  function recordTaskReconnect(taskId, attempts) {
    if (Number.isInteger(attempts) && attempts > 0) {
      observability.sseReconnected({ taskId, traceId: traceIdForTask(taskId), attempts });
    }
  }

  function recordTaskFinished(record, observedUsage) {
    const status = record.status === 'running' ? 'failed' : record.status;
    const errorCode = record.error && record.error.code ? String(record.error.code) : undefined;
    observability.taskFinished({
      taskId: record.taskId,
      traceId: traceIdForTask(record.taskId),
      status,
      usage: observedUsage,
      ...(errorCode ? { errorCode } : {}),
    });
  }

  return {
    observability,
    recordApprovalEvent,
    createDispatcher,
    recordTaskStarted,
    recordTaskReconnect,
    recordTaskFinished,
  };
}

module.exports = { createWebHostObservability };
