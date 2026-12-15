'use strict';

/**
 * @petri/host-run-state — headless run 状态机 / reducer / 事件桥（0.1.0-preview.0）。
 * 无 React/DOM、无网络/存储 I/O；内核事件 seq 与宿主本地事件 localSeq 分离。
 */

const HOST_RUN_STATE_API_VERSION = 1;
const RUN_PHASES = Object.freeze([
  'Idle', 'AwaitingModel', 'Streaming', 'SchedulingTools', 'ExecutingTools',
  'Aggregating', 'AwaitingPermission', 'Completing', 'Error', 'Cancelled',
]);
const RUN_STATUSES = Object.freeze([
  'idle', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled', 'stalled',
]);
const TERMINAL_RUN_STATUSES = Object.freeze(['completed', 'failed', 'cancelled']);
const HOST_LOCAL_EVENT_TYPES = new Set([
  'approval_requested', 'approval_resolved', 'question_asked', 'question_answered',
  'tool_job_updated', 'artifact_updated', 'stream_disconnected', 'stream_resumed', 'snapshot_required',
]);

function stateError(code, message, details = {}) {
  const error = new Error(message || code);
  error.name = 'HostSdkError';
  error.code = code;
  error.details = details;
  error.retryable = false;
  return error;
}

function toIso(clock, ts) {
  if (typeof ts === 'string' && ts) return ts;
  const value = typeof clock === 'function' ? clock() : new Date();
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function createUsage() {
  return { inputTokens: 0, outputTokens: 0, totalTokens: 0, costCNY: 0 };
}

function mergeUsage(base, raw) {
  if (!raw || typeof raw !== 'object') return base;
  const next = { ...base };
  const input = Number(raw.inputTokens);
  const output = Number(raw.outputTokens);
  const total = Number(raw.totalTokens);
  const cost = Number(raw.costCNY);
  if (Number.isFinite(input) && input > 0) next.inputTokens += input;
  if (Number.isFinite(output) && output > 0) next.outputTokens += output;
  if (Number.isFinite(total) && total > 0) next.totalTokens += total;
  if (Number.isFinite(cost) && cost > 0) next.costCNY += cost;
  if (Number.isInteger(raw.steps) && raw.steps >= 0) next.steps = raw.steps;
  if (next.totalTokens === 0 && (next.inputTokens > 0 || next.outputTokens > 0)) {
    next.totalTokens = next.inputTokens + next.outputTokens;
  }
  return next;
}

function normalizeError(error, fallbackCode = 'task_failed') {
  if (!error) return null;
  if (typeof error === 'string') return { code: fallbackCode, message: error };
  if (typeof error === 'object') {
    return {
      code: typeof error.code === 'string' && error.code ? error.code : fallbackCode,
      message: typeof error.message === 'string' ? error.message : String(error.code || fallbackCode),
      ...(error.details && typeof error.details === 'object' ? { details: error.details } : {}),
    };
  }
  return { code: fallbackCode, message: String(error) };
}

function createInitialSnapshot(taskId, clock) {
  return {
    apiVersion: HOST_RUN_STATE_API_VERSION,
    taskId: String(taskId || ''),
    phase: 'Idle',
    status: 'idle',
    terminal: false,
    lastKernelSeq: 0,
    lastLocalSeq: 0,
    pendingApproval: null,
    toolActivities: [],
    artifacts: [],
    usage: createUsage(),
    output: null,
    error: null,
    requiresSnapshot: false,
    updatedAt: toIso(clock),
  };
}

function copySnapshot(snapshot) {
  return {
    ...snapshot,
    pendingApproval: snapshot.pendingApproval ? { ...snapshot.pendingApproval } : null,
    toolActivities: snapshot.toolActivities.map((item) => ({ ...item })),
    artifacts: snapshot.artifacts.map((item) => ({ ...item })),
    usage: { ...snapshot.usage },
    error: snapshot.error ? { ...snapshot.error } : null,
  };
}

function limitActivities(activities, max) {
  if (!Number.isInteger(max) || max <= 0) return activities;
  return activities.length > max ? activities.slice(activities.length - max) : activities;
}

function replaceItem(list, index, value) {
  list.splice(index, 1, value);
  return value;
}

function upsertActivity(activities, patch) {
  let index = -1;
  if (patch.callId) index = activities.findIndex((item) => item.callId === patch.callId);
  if (index < 0 && patch.approvalRequestId) {
    index = activities.findIndex((item) => item.approvalRequestId === patch.approvalRequestId);
  }
  if (index < 0 && patch.tool) {
    for (let i = activities.length - 1; i >= 0; i -= 1) {
      const item = activities.at(i);
      if (item.tool === patch.tool && ['requested', 'running', 'awaiting_approval'].includes(item.status)) { index = i; break; }
    }
  }
  if (index < 0) {
    activities.push({ callId: patch.callId || `activity_${activities.length + 1}`, tool: patch.tool || 'unknown', status: patch.status || 'unknown', ...patch });
    return activities.at(-1);
  }
  return replaceItem(activities, index, { ...activities.at(index), ...patch });
}

function findSyntheticActivity(activities, tool) {
  for (let i = activities.length - 1; i >= 0; i -= 1) {
    const item = activities.at(i);
    if (item.tool === tool && typeof item.callId === 'string' && item.callId.startsWith('tool_called_') && ['running', 'requested'].includes(item.status)) {
      return i;
    }
  }
  return -1;
}

function createRunStateStore(options = {}) {
  const maxToolActivities = Number.isInteger(options.maxToolActivities) && options.maxToolActivities > 0 ? options.maxToolActivities : 200;
  const clock = typeof options.clock === 'function' ? options.clock : () => new Date();
  let snapshot = options.initialSnapshot ? copySnapshot({
    ...createInitialSnapshot(options.taskId, clock),
    ...options.initialSnapshot,
  }) : createInitialSnapshot(options.taskId, clock);
  const listeners = new Set();

  function notify() {
    for (const listener of [...listeners]) {
      try { listener(snapshot); } catch { /* listener failures must not break reducer */ }
    }
  }

  function applyKernel(event) {
    if (event.protocolVersion !== 1 || typeof event.taskId !== 'string' || !event.taskId || !Number.isInteger(event.seq) || event.seq < 1 || typeof event.type !== 'string' || !event.type) {
      return { ok: false, reason: 'invalid_event' };
    }
    if (snapshot.taskId && snapshot.taskId !== event.taskId) return { ok: false, reason: 'task_mismatch' };
    if (snapshot.terminal) return { ok: false, reason: 'terminal' };
    if (event.seq <= snapshot.lastKernelSeq) return { ok: false, reason: 'stale_seq' };
    if (event.seq !== snapshot.lastKernelSeq + 1) return { ok: false, reason: 'sequence_gap' };

    const draft = copySnapshot(snapshot);
    if (!draft.taskId) draft.taskId = event.taskId;
    const data = event.data && typeof event.data === 'object' ? event.data : {};
    const ts = toIso(clock, event.ts);
    const type = event.type;

    if (type === 'task_started') {
      draft.status = 'running';
      draft.phase = 'AwaitingModel';
      draft.output = null;
      draft.error = null;
    } else if (type === 'model_requested') {
      draft.phase = 'AwaitingModel';
      if (draft.status !== 'awaiting_approval') draft.status = 'running';
    } else if (type === 'tool_called') {
      const tool = String(data.tool || 'unknown');
      const syntheticIndex = findSyntheticActivity(draft.toolActivities, tool);
      if (syntheticIndex >= 0) {
        const previous = draft.toolActivities.at(syntheticIndex);
        replaceItem(draft.toolActivities, syntheticIndex, {
          ...previous,
          status: 'running',
          argumentsPreview: data.arguments,
          startedAt: previous.startedAt || ts,
        });
      } else {
        draft.toolActivities.push({
          callId: `tool_called_${event.seq}`,
          tool,
          status: 'running',
          argumentsPreview: data.arguments,
          startedAt: ts,
        });
      }
      draft.toolActivities = limitActivities(draft.toolActivities, maxToolActivities);
      draft.phase = 'SchedulingTools';
      if (draft.status !== 'awaiting_approval') draft.status = 'running';
    } else if (type === 'tool_call') {
      const callId = String(data.callId || '');
      const tool = String(data.tool || 'unknown');
      const patch = {
        callId: callId || `tool_call_${event.seq}`,
        tool,
        status: 'running',
        argumentsPreview: data.arguments,
        startedAt: ts,
      };
      let merged = false;
      if (!callId) {
        const syntheticIndex = findSyntheticActivity(draft.toolActivities, tool);
        if (syntheticIndex >= 0) {
          replaceItem(draft.toolActivities, syntheticIndex, { ...draft.toolActivities.at(syntheticIndex), ...patch });
          merged = true;
        }
      } else {
        const existingIndex = draft.toolActivities.findIndex((item) => item.callId === callId);
        if (existingIndex >= 0) {
          replaceItem(draft.toolActivities, existingIndex, { ...draft.toolActivities.at(existingIndex), ...patch });
          merged = true;
        } else {
          const syntheticIndex = findSyntheticActivity(draft.toolActivities, tool);
          if (syntheticIndex >= 0) {
            replaceItem(draft.toolActivities, syntheticIndex, { ...draft.toolActivities.at(syntheticIndex), ...patch });
            merged = true;
          }
        }
      }
      if (!merged) draft.toolActivities.push(patch);
      draft.toolActivities = limitActivities(draft.toolActivities, maxToolActivities);
      draft.phase = 'ExecutingTools';
      if (draft.status !== 'awaiting_approval') draft.status = 'running';
    } else if (type === 'tool_result' || type === 'tool_denied') {
      const tool = String(data.tool || '');
      const ok = type === 'tool_result' && data.ok !== false;
      const status = type === 'tool_denied' ? 'denied' : (ok ? 'succeeded' : 'failed');
      const error = ok ? null : normalizeError(data.error || (type === 'tool_denied' ? 'permission_denied' : 'tool_failed'), 'tool_failed');
      const candidate = [...draft.toolActivities].reverse().find((item) => item.tool === tool && ['requested', 'running', 'awaiting_approval'].includes(item.status))
        || [...draft.toolActivities].reverse().find((item) => item.tool === tool);
      if (candidate) {
        candidate.status = status;
        candidate.error = error;
        candidate.finishedAt = ts;
      }
      draft.phase = 'Aggregating';
      if (draft.status !== 'awaiting_approval') draft.status = 'running';
    } else if (type === 'task_completed') {
      draft.phase = 'Completing';
      draft.status = 'completed';
      draft.terminal = true;
      draft.output = data.output === undefined ? null : data.output;
      draft.error = null;
      draft.pendingApproval = null;
      if (data.usage && typeof data.usage === 'object') draft.usage = mergeUsage(draft.usage, data.usage);
    } else if (type === 'task_failed') {
      draft.phase = 'Error';
      draft.status = 'failed';
      draft.terminal = true;
      draft.error = normalizeError(data.error || { code: 'task_failed', message: 'Task failed' }, 'task_failed');
      draft.pendingApproval = null;
    } else if (type === 'task_cancelled') {
      draft.phase = 'Cancelled';
      draft.status = 'cancelled';
      draft.terminal = true;
      draft.pendingApproval = null;
    } else {
      if (data.usage && typeof data.usage === 'object') draft.usage = mergeUsage(draft.usage, data.usage);
    }

    draft.lastKernelSeq = event.seq;
    draft.updatedAt = ts;
    snapshot = draft;
    notify();
    return { ok: true };
  }

  function applyHost(event) {
    if (typeof event.taskId !== 'string' || !event.taskId || !Number.isInteger(event.localSeq) || event.localSeq < 1 || typeof event.type !== 'string' || !event.type) {
      return { ok: false, reason: 'invalid_event' };
    }
    if (snapshot.taskId && snapshot.taskId !== event.taskId) return { ok: false, reason: 'task_mismatch' };
    if (snapshot.terminal) return { ok: false, reason: 'terminal' };
    if (event.localSeq <= snapshot.lastLocalSeq) return { ok: false, reason: 'stale_seq' };
    if (event.localSeq !== snapshot.lastLocalSeq + 1) return { ok: false, reason: 'sequence_gap' };

    const draft = copySnapshot(snapshot);
    if (!draft.taskId) draft.taskId = event.taskId;
    const data = event.data && typeof event.data === 'object' ? event.data : {};
    const ts = toIso(clock, event.ts);
    const type = event.type;

    if (type === 'approval_requested') {
      const request = data.request && typeof data.request === 'object' ? data.request : data;
      const requestId = String(request.requestId || request.id || '');
      const toolName = String(request.toolName || request.tool || '');
      draft.pendingApproval = {
        requestId,
        toolName,
        argsPreview: request.argsPreview !== undefined ? request.argsPreview : request.originalArgs,
        ...(request.reason !== undefined ? { reason: request.reason } : {}),
        ...(request.scope !== undefined ? { scope: request.scope } : {}),
        ...(request.expiresAt !== undefined ? { expiresAt: request.expiresAt } : {}),
      };
      draft.phase = 'AwaitingPermission';
      draft.status = 'awaiting_approval';
      upsertActivity(draft.toolActivities, { tool: toolName, status: 'awaiting_approval', approvalRequestId: requestId, startedAt: ts });
      draft.toolActivities = limitActivities(draft.toolActivities, maxToolActivities);
    } else if (type === 'approval_resolved') {
      const requestId = String(data.requestId || '');
      const status = String(data.status || 'denied');
      const approved = status === 'approved';
      draft.pendingApproval = draft.pendingApproval && (!requestId || draft.pendingApproval.requestId === requestId) ? null : draft.pendingApproval;
      const target = draft.toolActivities.find((item) => item.approvalRequestId === requestId)
        || [...draft.toolActivities].reverse().find((item) => item.status === 'awaiting_approval');
      if (target) {
        if (approved) {
          target.status = 'running';
          target.error = null;
        } else {
          target.status = status === 'denied' ? 'denied' : status === 'cancelled' ? 'cancelled' : 'failed';
          target.error = { code: `approval_${status}`, message: String(data.reason || `Approval ${status}`) };
          target.finishedAt = ts;
        }
      }
      draft.phase = approved ? 'ExecutingTools' : 'Aggregating';
      draft.status = 'running';
    } else if (type === 'tool_job_updated') {
      const callId = String(data.callId || data.jobId || '');
      const statusRaw = String(data.status || 'running');
      const status = ['completed', 'succeeded'].includes(statusRaw) ? 'succeeded'
        : ['failed', 'timed_out', 'error'].includes(statusRaw) ? 'failed'
          : statusRaw === 'cancelled' ? 'cancelled' : 'running';
      const patch = {
        ...(callId ? { callId } : {}),
        ...(data.jobId ? { jobId: String(data.jobId) } : {}),
        status,
        ...(data.error ? { error: normalizeError(data.error, 'tool_failed') } : {}),
      };
      upsertActivity(draft.toolActivities, patch);
      draft.toolActivities = limitActivities(draft.toolActivities, maxToolActivities);
      draft.phase = status === 'running' ? 'ExecutingTools' : 'Aggregating';
    } else if (type === 'artifact_updated') {
      const artifactPath = typeof data.path === 'string' ? data.path : '';
      if (artifactPath) {
        const index = draft.artifacts.findIndex((item) => item.path === artifactPath);
        const entry = { ...(index >= 0 ? draft.artifacts.at(index) : {}), ...data, path: artifactPath };
        if (index >= 0) replaceItem(draft.artifacts, index, entry);
        else draft.artifacts.push(entry);
      }
    } else if (type === 'stream_disconnected') {
      draft.status = 'stalled';
      draft.error = { code: 'event_stream_disconnected', message: String(data.reason || 'Event stream disconnected'), ...(Number.isInteger(data.lastSeq) ? { details: { lastSeq: data.lastSeq } } : {}) };
    } else if (type === 'stream_resumed') {
      if (draft.status === 'stalled') draft.status = 'running';
      if (draft.error && draft.error.code === 'event_stream_disconnected') draft.error = null;
    } else if (type === 'snapshot_required') {
      draft.requiresSnapshot = true;
      draft.status = 'stalled';
      const code = data.reason === 'cursor_pruned' ? 'event_cursor_unavailable'
        : data.reason === 'protocol_gap' ? 'event_sequence_gap' : 'events_unavailable';
      draft.error = { code, message: String(data.message || 'Snapshot reload required') };
    }

    draft.lastLocalSeq = event.localSeq;
    draft.updatedAt = ts;
    snapshot = draft;
    notify();
    return { ok: true };
  }

  function apply(event) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) return { ok: false, reason: 'invalid_event' };
    if (event.source === 'kernel') return applyKernel(event);
    if (event.source === 'host') return applyHost(event);
    return { ok: false, reason: 'invalid_event' };
  }

  function applyLocal(type, data, options = {}) {
    if (!HOST_LOCAL_EVENT_TYPES.has(type)) throw stateError('invalid_run_event', `Unknown host local event type: ${String(type)}`);
    const taskId = options.taskId || snapshot.taskId;
    if (!taskId) throw stateError('invalid_run_event', 'Cannot apply local event without taskId');
    const event = {
      source: 'host',
      taskId,
      localSeq: snapshot.lastLocalSeq + 1,
      type,
      data: data && typeof data === 'object' ? data : {},
      ts: toIso(clock, options.ts),
    };
    const result = apply(event);
    if (!result.ok) throw stateError(result.reason || 'invalid_run_event', `Unable to apply local event: ${result.reason}`);
    return event;
  }

  function reset(taskId) {
    snapshot = createInitialSnapshot(taskId === undefined ? snapshot.taskId : taskId, clock);
    notify();
  }

  return {
    apiVersion: HOST_RUN_STATE_API_VERSION,
    apply,
    applyLocal,
    snapshot: () => snapshot,
    subscribe(listener) {
      if (typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reset,
  };
}

function createEventBridge(options = {}) {
  const { client, taskId, store } = options || {};
  if (!client || typeof client.streamTaskEvents !== 'function') {
    throw stateError('invalid_run_state_options', 'createEventBridge requires client.streamTaskEvents');
  }
  if (!store || typeof store.apply !== 'function' || typeof store.applyLocal !== 'function') {
    throw stateError('invalid_run_state_options', 'createEventBridge requires a run state store');
  }
  if (typeof taskId !== 'string' || !taskId) throw stateError('invalid_run_state_options', 'createEventBridge requires taskId');
  const controller = new AbortController();
  let stopped = false;
  let externalUnlink = () => {};
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else {
      const abort = () => controller.abort();
      options.signal.addEventListener('abort', abort, { once: true });
      externalUnlink = () => options.signal.removeEventListener('abort', abort);
    }
  }

  async function start() {
    if (stopped) return;
    try {
      await client.streamTaskEvents(taskId, {
        afterSeq: Number.isInteger(options.afterSeq) && options.afterSeq >= 0 ? options.afterSeq : 0,
        dispatcher: options.dispatcher,
        tools: options.tools,
        reconnect: options.reconnect,
        signal: controller.signal,
        onEvent: (event) => {
          const result = store.apply({ source: 'kernel', ...event });
          if (!result.ok && result.reason !== 'stale_seq' && result.reason !== 'terminal') {
            const code = result.reason === 'sequence_gap' ? 'event_sequence_gap'
              : result.reason === 'task_mismatch' ? 'event_task_mismatch' : 'invalid_event_envelope';
            controller.abort();
            throw stateError(code, `Run state rejected event: ${result.reason}`);
          }
        },
      });
    } catch (error) {
      if (stopped) return;
      const code = error && typeof error.code === 'string' ? error.code : 'event_stream_error';
      if (code === 'events_unavailable' || code === 'event_cursor_unavailable' || code === 'invalid_event_cursor') {
        store.applyLocal('snapshot_required', { reason: code === 'event_cursor_unavailable' ? 'cursor_pruned' : 'events_unavailable' });
      } else if (code === 'event_stream_disconnected') {
        store.applyLocal('stream_disconnected', { reason: error.message, lastSeq: store.snapshot().lastKernelSeq });
      }
      if (typeof options.onError === 'function') {
        try { options.onError(error); } catch { /* onError failures must not mask stream error */ }
      }
      throw error;
    } finally {
      externalUnlink();
    }
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    controller.abort();
    externalUnlink();
  }

  return { start, stop };
}

module.exports = {
  HOST_RUN_STATE_API_VERSION,
  RUN_PHASES,
  RUN_STATUSES,
  TERMINAL_RUN_STATUSES,
  createRunStateStore,
  createEventBridge,
};
