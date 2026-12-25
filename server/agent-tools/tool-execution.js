'use strict';

const { randomUUID } = require('node:crypto');
const { redactSensitiveValue } = require('../../vendor/kernel/lib/redaction.js');
const { interceptAgentToolCall } = require('./agent-tool-interceptor');
const { getToolContract } = require('./registry');
const { toolTraceStore } = require('./tool-trace-store');
const { summarizeToolContract } = require('./tool-contract-v2');
// EVO-1 — Observe 工具失败自观测（fail-soft；appendTrace 旁路，零外发）
const { recordIncident } = require('../helpers/observability/incident-log');

const { TOOL_CONTRACT_VERSION: TOOL_RESULT_CONTRACT_VERSION } = require('../../libs/libcore/schema-versions');
const MODEL_RESULT_LIMIT = 6000;
const MODEL_LIST_LIMIT = 40;
const MODEL_SEARCH_LIMIT = 12;
const MODEL_SEARCH_TEXT_LIMIT = 120;
const MODEL_OUTPUT_TAIL = 1600;

function safeJson(value) {
  try {
    return JSON.stringify(value);
  } catch (error) {
    return JSON.stringify({ error: 'result_not_serializable', message: error.message });
  }
}

function classifyResult(result) {
  if (result && typeof result === 'object' && (result.error || result.ok === false)) {
    if (result.messageKey && String(result.messageKey).startsWith('agent_tool.')) {
      return {
        status: 'denied',
        terminationReason: String(result.reason || result.error || 'policy_denied'),
      };
    }
    return { status: 'error', terminationReason: 'handler_error' };
  }
  if (result && typeof result === 'object' && result.needApproval === true) {
    return { status: 'success', terminationReason: 'approval_required' };
  }
  return { status: 'success', terminationReason: 'success' };
}

function noSideEffects() {
  return { type: 'none', riskTier: 'R0', resources: [] };
}

function sideEffectSummary(name, args, contract, result, classification) {
  if (classification.status !== 'success') return noSideEffects();
  if (result && typeof result === 'object' && result.needApproval === true) {
    return result.toolJobId
      ? { type: 'state-write', riskTier: 'R1', resources: ['tool_job'] }
      : noSideEffects();
  }

  const operation = args && typeof args === 'object' ? args.op : undefined;
  if (name === 'run_tool' && operation !== 'run') return noSideEffects();
  if (name === 'plan' && (operation === 'list' || operation === 'get')) return noSideEffects();
  if (
    (name === 'workspace_write' || name === 'workspace_replace') &&
    result &&
    typeof result === 'object' &&
    result.dryRun === true
  ) {
    return noSideEffects();
  }
  if (!contract || contract.sideEffect === 'none') return noSideEffects();
  return {
    type: contract.sideEffect,
    riskTier: contract.riskTier,
    resources: [...contract.resources],
  };
}

function createCallId() {
  return `call_${randomUUID()}`;
}

function createTraceId() {
  return `trace_${randomUUID()}`;
}

function normalizeProjectId(value) {
  return value == null || String(value).trim() === '' ? null : String(value);
}

function classifyExecFailure(obj, snippet) {
  if (!Number.isInteger(obj.exitCode) || obj.exitCode === 0) return '';
  if (/no such file or directory|\bENOENT\b/i.test(snippet)) return 'missing_file';
  if (/Traceback \(most recent call last\)|SyntaxError:|TypeError:|ReferenceError:|ModuleNotFoundError:/i.test(snippet)) return 'script_error';
  return `command_exit_${obj.exitCode}`;
}

function extractIncidentDetail(envelope, result) {
  const rawReason = envelope && envelope.terminationReason ? String(envelope.terminationReason) : '';
  const isGeneric = !rawReason || rawReason === 'handler_error' || rawReason === 'error' || rawReason === 'tool_error';
  const obj = result && typeof result === 'object' ? result : null;
  const snippet = obj && (
    (typeof obj.message === 'string' && obj.message.trim())
    || (typeof obj.errorMessage === 'string' && obj.errorMessage.trim())
    || (typeof obj.stderr === 'string' && obj.stderr.trim())
    || (typeof obj.stdout === 'string' && obj.stdout.trim())
    || ''
  );
  const isExecTool = Boolean(envelope && (envelope.tool === 'workspace_exec' || envelope.tool === 'workspace_exec_background'));
  const specificCode = obj && (
    (typeof obj.error === 'string' && obj.error && obj.error !== 'handler_error' ? obj.error : '')
    || (typeof obj.code === 'string' && obj.code && obj.code !== 'handler_error' ? obj.code : '')
    || (obj.osSandboxHint ? 'os_sandbox_denied' : '')
    || (obj.commandNotFoundHint ? 'command_not_found' : '')
    || (obj.timedOut === true ? 'timeout' : '')
    || (isExecTool ? classifyExecFailure(obj, snippet) : '')
  );
  const errorCode = isGeneric && specificCode ? specificCode : (rawReason || specificCode || (envelope && envelope.status) || 'unknown_error');
  const detail = snippet ? `${errorCode}: ${snippet.replace(/\s+/g, ' ').slice(0, 160)}` : errorCode;
  return { errorCode, message: detail };
}

function appendTrace(envelope, args, result, ctx) {
  toolTraceStore.append({
    ...envelope,
    projectId: normalizeProjectId(ctx && ctx.projectId),
    args,
    result,
    contract: summarizeToolContract(envelope.tool),
  });
  // EVO-1 Observe — 工具失败旁路（保留底层真实 errorCode 与摘要，避免全压扁成 handler_error；
  // 跳过用户主动取消 request_canceled/tool_cancelled；message 交 incident-log 脱敏；fail-soft 不阻断工具结果回灌）。
  if (envelope && (envelope.status === 'error' || envelope.status === 'denied')) {
    const incident = extractIncidentDetail(envelope, result);
    if (/^(request_canceled|tool_cancelled)$/i.test(incident.errorCode)) return;
    recordIncident({
      source: 'tool_failure',
      errorCode: incident.errorCode,
      tool: envelope.tool,
      phase: `iteration:${ctx && ctx.iteration != null ? ctx.iteration : 'unknown'}`,
      message: incident.message,
      context: { conversationId: ctx && ctx.conversationId, taskId: ctx && ctx.taskId },
    });
  }
}

function buildEnvelope(name, args, data, ctx, options, durationMs) {
  const classification = classifyResult(data);
  return {
    contractVersion: TOOL_RESULT_CONTRACT_VERSION,
    traceId: options.traceId || createTraceId(),
    callId: options.callId || createCallId(),
    tool: name,
    status: classification.status,
    terminationReason: classification.terminationReason,
    durationMs: Math.round(durationMs * 10) / 10,
    truncated: safeJson(data).length > MODEL_RESULT_LIMIT,
    sideEffects: sideEffectSummary(name, args, getToolContract(name), data, classification),
    data,
  };
}

function replaceToolResultData(envelope, data) {
  return {
    ...envelope,
    // `truncated` describes the raw handler result captured when the envelope
    // was created. Localizing or attaching ACK metadata must not rewrite that
    // execution-time fact; model projection tracks its own bounded size.
    truncated: envelope.truncated,
    data,
  };
}

async function executeToolCall(name, args = {}, ctx = {}, options = {}) {
  const startedAt = process.hrtime.bigint();
  let data;
  let appliedInputOverride = null;
  try {
    // BLOCK-33 P3 — options.onOutput（可选）透传到 handler（workspace_exec 流式输出）
    const handlerOptions = {};
    if (typeof options.onOutput === 'function') handlerOptions.onOutput = options.onOutput;
    // BLOCK-243 — 编辑参数替换元数据（原始/生效指纹、requestId）随结果回传审计面。
    handlerOptions.onInputOverride = (meta) => { appliedInputOverride = meta; };
    data = await interceptAgentToolCall(name, args, ctx, handlerOptions);
  } catch (error) {
    // BLOCK-171 CP-1 — 协作取消归类：handler 抛 AbortError('tool_cancel_requested')
    // 时诚实入 envelope 为 tool_cancelled（区别于真失败；模型可据此收尾叙事）。
    const cancelled = Boolean(error)
      && (error.name === 'AbortError' || /tool_cancel_requested/.test(String(error.message || '')));
    data = cancelled
      ? {
          ok: false,
          error: 'tool_cancelled',
          message: '工具执行已被用户请求取消。',
        }
      : {
          ok: false,
          error: 'tool_failed',
          message: error && error.message ? error.message : String(error),
        };
  }
  if (appliedInputOverride && data && typeof data === 'object' && !Array.isArray(data)) {
    data = { ...data, appliedInputOverride };
  }
  const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
  const envelope = buildEnvelope(name, args, data, ctx, options, durationMs);
  appendTrace(envelope, args, data, ctx);
  return envelope;
}

function createRejectedToolResult(name, error, message, ctx = {}, options = {}) {
  const data = {
    ok: false,
    error,
    reason: error,
    message,
    messageKey: `agent_tool.${error}`,
  };
  const envelope = buildEnvelope(name, {}, data, ctx, options, 0);
  appendTrace(envelope, {}, data, ctx);
  return envelope;
}

function createModelResultState(options = {}) {
  return {
    projectId: normalizeProjectId(options.projectId),
    traceId: options.traceId || null,
    readRanges: new Map(),
  };
}

function commonData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const compact = {};
  for (const key of [
    'ok', 'error', 'reason', 'message', 'messageKey', 'needApproval', 'ackToken',
    'toolJobId', 'toolId', 'unhandled', 'dryRun',
    // BLOCK-171 CP-2 — 确认通道键（dynamic_guard / user_rule_require_ack 拒绝
    // 携带；前端确认卡与模型重试都依赖该键可见）
    'guardKey', 'dimension', 'ruleId',
    // BLOCK-243 — MCP trust / 审批变体与确定性解释（模型可如实叙述）
    'mcpServerId', 'approvalVariant', 'explanation',
    // BLOCK-243 — 用户编辑参数后的执行替换元数据（原始/生效指纹）
    'appliedInputOverride',
  ]) {
    if (data[key] !== undefined) compact[key] = data[key];
  }
  return compact;
}

function tail(value, maxChars = MODEL_OUTPUT_TAIL) {
  const text = String(value == null ? '' : value);
  const limit = Math.max(1, Number(maxChars) || MODEL_OUTPUT_TAIL);
  return text.length <= limit ? text : `…${text.slice(-(limit - 1))}`;
}

function addReadRange(state, key, startLine, endLine) {
  const ranges = state.readRanges.get(key) || [];
  ranges.push([startLine, endLine]);
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (!last || range[0] > last[1] + 1) merged.push([...range]);
    else last[1] = Math.max(last[1], range[1]);
  }
  state.readRanges.set(key, merged);
}

function rangeSeen(ranges, line) {
  return ranges.some(([start, end]) => line >= start && line <= end);
}

function projectRead(data, envelope, state) {
  const startLine = Number(data.startLine) || 1;
  const lines = String(data.content || '').split(/\r?\n/);
  const endLine = startLine + Math.max(0, lines.length - 1);
  const scopeMatches = state &&
    state.traceId === envelope.traceId &&
    state.projectId !== undefined;
  const key = scopeMatches ? `${state.projectId || '<global>'}\0${String(data.path || '')}` : null;
  const seen = key ? state.readRanges.get(key) || [] : [];
  const segments = [];
  let current = null;
  let omittedPreviouslyReadLines = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = startLine + index;
    if (rangeSeen(seen, lineNumber)) {
      omittedPreviouslyReadLines += 1;
      current = null;
      continue;
    }
    if (!current) {
      current = { startLine: lineNumber, endLine: lineNumber, content: lines[index] };
      segments.push(current);
    } else {
      current.endLine = lineNumber;
      current.content += `\n${lines[index]}`;
    }
  }
  if (key) addReadRange(state, key, startLine, endLine);
  return {
    ...commonData(data),
    path: data.path,
    segments,
    startLine,
    endLine: data.endLine,
    totalLines: data.totalLines,
    sizeBytes: data.sizeBytes,
    sha256: data.sha256,
    truncated: data.truncated === true,
    omittedPreviouslyReadLines,
  };
}

function projectToolData(tool, data, envelope, state) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  if (envelope.status !== 'success') return commonData(data);

  if (tool === 'workspace_list') {
    const entries = Array.isArray(data.entries) ? data.entries : [];
    return {
      ...commonData(data),
      path: data.path,
      entries: entries.slice(0, MODEL_LIST_LIMIT).map((entry) => ({
        name: entry.name,
        path: entry.path,
        type: entry.type,
        ...(entry.sizeBytes !== undefined ? { sizeBytes: entry.sizeBytes } : {}),
      })),
      returnedEntries: Math.min(entries.length, MODEL_LIST_LIMIT),
      totalReturnedByTool: entries.length,
      truncated: data.truncated === true || entries.length > MODEL_LIST_LIMIT,
    };
  }
  if (tool === 'workspace_find') {
    const matches = Array.isArray(data.matches) ? data.matches : [];
    return {
      ...commonData(data),
      pattern: data.pattern,
      matches: matches.slice(0, MODEL_LIST_LIMIT).map((match) => ({
        path: match.path,
        ...(match.sizeBytes !== undefined ? { sizeBytes: match.sizeBytes } : {}),
      })),
      returnedMatches: Math.min(matches.length, MODEL_LIST_LIMIT),
      totalReturnedByTool: matches.length,
      filesScanned: data.filesScanned,
      truncated: data.truncated === true || matches.length > MODEL_LIST_LIMIT,
    };
  }
  if (tool === 'workspace_search') {
    const matches = Array.isArray(data.matches) ? data.matches : [];
    return {
      ...commonData(data),
      query: data.query,
      matches: matches.slice(0, MODEL_SEARCH_LIMIT).map((match) => ({
        path: match.path,
        line: match.line,
        text: tail(match.text, MODEL_SEARCH_TEXT_LIMIT),
      })),
      returnedMatches: Math.min(matches.length, MODEL_SEARCH_LIMIT),
      totalReturnedByTool: matches.length,
      filesScanned: data.filesScanned,
      skippedBinaryOrLarge: data.skippedBinaryOrLarge,
      truncated: data.truncated === true || matches.length > MODEL_SEARCH_LIMIT,
    };
  }
  if (tool === 'workspace_read') return projectRead(data, envelope, state);
  if (tool === 'workspace_write' || tool === 'workspace_replace') {
    return {
      ...commonData(data),
      path: data.path,
      created: data.created,
      replacements: data.replacements,
      previousSha256: data.previousSha256,
      sha256: data.sha256,
      sizeBytes: data.sizeBytes,
      changeSummary: data.changeSummary,
    };
  }
  if (tool === 'workspace_exec') {
    return {
      ...commonData(data),
      command: data.command,
      cwd: data.cwd == null ? undefined : '[project workspace]',
      exitCode: data.exitCode,
      signal: data.signal,
      timedOut: data.timedOut === true,
      stdoutTail: data.command === 'pwd' ? '[project workspace]\n' : tail(data.stdout),
      stderrTail: tail(data.stderr),
      truncated: data.truncated === true || String(data.stdout || '').length > MODEL_OUTPUT_TAIL || String(data.stderr || '').length > MODEL_OUTPUT_TAIL,
    };
  }
  // BLOCK-49 — 多 Agent 派生工具面：commonData 白名单会剥掉 agentId/status/kind，
  // 模型拿不到 agentId 就无法 wait_agent（实机回归已证实会触发重复派生异常循环）。
  // 成功与 fail（extra 携带 agentId/reason）两条路径都要保住关键字段。
  if (tool === 'spawn_agent') {
    return {
      ...commonData(data),
      agentId: data.agentId,
      status: data.status,
      kind: data.kind,
      ...(data.model !== undefined ? { model: data.model } : {}),
      ...(data.reason !== undefined ? { reason: data.reason } : {}),
    };
  }
  if (tool === 'list_agents') {
    const agents = Array.isArray(data.agents) ? data.agents : [];
    return {
      ...commonData(data),
      agents: agents.map((agent) => ({
        agentId: agent.agentId,
        status: agent.status,
        agentStatus: agent.agentStatus,
        task: tail(agent.task, 120),
        createdAt: agent.createdAt,
        ...(agent.finishedAt !== undefined ? { finishedAt: agent.finishedAt } : {}),
        ...(agent.error !== undefined ? { error: tail(agent.error, 200) } : {}),
      })),
      returnedAgents: agents.length,
      totalReturnedByTool: agents.length,
    };
  }
  if (tool === 'wait_agent') {
    return {
      ...commonData(data),
      agentId: data.agentId,
      status: data.status,
      agentStatus: data.agentStatus,
      summary: data.summary,
    };
  }
  return data;
}

/**
 * BLOCK-331（C-14 第一刀）— 超限结果的「头 + 尾」保留，替代原来的「只留头」。
 *
 * 实测动因（见 acceptance/block-331/）：原实现的 dataSummary 是 `dataText.slice(0, room)`，
 * 也就是说**尾巴被整段丢弃**。而工具输出里最需要被模型看到的往往是尾部——shell 末尾的错误行、
 * 构建/测试的收尾统计、JSON 的结尾闭合与 error 字段。改成头尾双保留后，超限结果里
 * 「头 40% / 尾 60%」都可读，中间用带**精确省略字符数**的标记标出，模型能自己判断要不要
 * 用更窄的参数重跑一次（原文仍完整留在 tool_trace_store / tool_jobs 执行记录里，可回读）。
 */
const SUMMARY_HEAD_RATIO = 0.4;
const SUMMARY_ELISION = (omitted) => `…[省略 ${omitted} 字符，原文见工具执行记录]…`;

function headTailSummary(text, budget) {
  if (budget <= 0) return '';
  if (text.length <= budget) return text;
  const head = Math.max(0, Math.floor(budget * SUMMARY_HEAD_RATIO));
  for (let tail = Math.max(0, budget - head); tail > 0; tail -= 1) {
    const marker = SUMMARY_ELISION(text.length - head - tail);
    if (head + tail + marker.length <= budget) {
      return text.slice(0, head) + marker + text.slice(text.length - tail);
    }
  }
  return text.slice(0, budget);
}

function fitValidJson(value, maxChars) {
  const redacted = redactSensitiveValue(value);
  let serialized = safeJson(redacted);
  if (serialized.length <= maxChars) return serialized;

  const minimal = {
    contractVersion: redacted.contractVersion,
    traceId: redacted.traceId,
    callId: redacted.callId,
    tool: redacted.tool,
    status: redacted.status,
    terminationReason: redacted.terminationReason,
    truncated: true,
    sideEffects: redacted.sideEffects,
  };
  const dataText = safeJson(redacted.data);
  let room = Math.max(0, maxChars - safeJson({ ...minimal, dataSummary: '' }).length - 8);
  while (room >= 0) {
    serialized = safeJson({ ...minimal, dataSummary: headTailSummary(dataText, room) });
    if (serialized.length <= maxChars) return serialized;
    room -= Math.max(1, Math.ceil((serialized.length - maxChars) / 2));
  }
  const tiny = safeJson({ tool: redacted.tool, status: redacted.status, truncated: true });
  return tiny.length <= maxChars ? tiny : safeJson({ truncated: true });
}

function cloneModelResultState(state) {
  if (!state) return null;
  return {
    projectId: state.projectId,
    traceId: state.traceId,
    readRanges: new Map(
      [...state.readRanges.entries()].map(([key, ranges]) => [
        key,
        ranges.map((range) => [...range]),
      ])
    ),
  };
}

function serializeToolResultForModel(envelope, maxChars = MODEL_RESULT_LIMIT, options = {}) {
  const state = options.state || null;
  const limit = Math.max(32, Number(maxChars) || MODEL_RESULT_LIMIT);
  // Read deduplication is committed only when the complete structured
  // projection fits. A hard-cap dataSummary must not claim that omitted lines
  // reached the model.
  const projectionState = envelope.tool === 'workspace_read'
    ? cloneModelResultState(state)
    : state;
  const projectedData = projectToolData(envelope.tool, envelope.data, envelope, projectionState);
  const sourceChars = safeJson(redactSensitiveValue(envelope)).length;
  const projected = {
    ...envelope,
    data: projectedData,
    modelContext: {
      projection: envelope.tool,
      sourceChars,
      projectedChars: 0,
      readDeduplicated: envelope.tool === 'workspace_read' && Boolean(state),
      compacted: false,
    },
  };
  // projectedChars includes the measurement metadata itself. Iterate after
  // compacted is known so callers can compare it with the actual JSON length.
  projected.modelContext.compacted = safeJson(redactSensitiveValue(projected)).length < sourceChars;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const projectedChars = safeJson(redactSensitiveValue(projected)).length;
    if (projected.modelContext.projectedChars === projectedChars) break;
    projected.modelContext.projectedChars = projectedChars;
  }
  const serialized = safeJson(redactSensitiveValue(projected));
  if (serialized.length <= limit) {
    if (projectionState && state && envelope.tool === 'workspace_read') {
      state.readRanges = projectionState.readRanges;
    }
    return serialized;
  }
  return fitValidJson(projected, limit);
}

module.exports = {
  MODEL_RESULT_LIMIT,
  TOOL_RESULT_CONTRACT_VERSION,
  createCallId,
  createTraceId,
  createModelResultState,
  createRejectedToolResult,
  executeToolCall,
  extractIncidentDetail,
  replaceToolResultData,
  serializeToolResultForModel,
};
