'use strict';

/**
 * helpers/trust/artifact-provenance.js — UPG-P1-05 产物可读来源链（只读聚合）。
 *
 * 单一事实源：task_events（tool_call / tool_result / permission.resolved /
 * harness_artifact_verified / harness_approval_tier / guard_ack）+ ai_usage（模型/成本）
 * + tasks 参数（用户输入）。不新建第二套任务/产物状态；缺失即如实空数组/null。
 * 输出每个产物可读来源链：input（用户输入）/ commands（命令与工具调用）/
 * models（模型与成本）/ approvals（审批/裁定）/ fileDiff（逐行改动）/
 * verification（产物验证与 sha256）/ reproduction（复现步骤）。
 */

const agentTaskStore = require('../../agent-task-store');
const { redactSensitiveValue } = require('../../../host/packages/kernel/lib/redaction.js');

const MAX_STRING = 800;
const MAX_COMMANDS = 40;
const MAX_APPROVALS = 40;

function safeJson(value, max = 300) {
  try {
    const redacted = redactSensitiveValue(value);
    const text = typeof redacted === 'string' ? redacted : JSON.stringify(redacted);
    return String(text || '').slice(0, max);
  } catch {
    return String(value == null ? '' : value).slice(0, max);
  }
}

function payloadOf(event) {
  const payload = event && event.payload;
  if (payload && typeof payload === 'object') return payload;
  if (typeof payload === 'string') {
    try { return JSON.parse(payload); } catch { return {}; }
  }
  return {};
}

function readEvents(taskId) {
  try {
    return agentTaskStore.getAgentTaskEventsSince(taskId, 0, 2000) || [];
  } catch {
    return [];
  }
}

function readUserRequest(task) {
  const params = task && task.params && typeof task.params === 'object' ? task.params : {};
  const messages = Array.isArray(params.messages) ? params.messages : [];
  const lastUser = [...messages].reverse().find((m) => m && m.role === 'user' && typeof m.content === 'string');
  const raw = lastUser ? lastUser.content : (typeof params.prompt === 'string' ? params.prompt : '');
  return String(raw || '').replace(/^\[[^\]]+\]\s*\n?/, '').trim().slice(0, MAX_STRING);
}

function extractToolCalls(events) {
  const calls = [];
  for (const ev of events) {
    const type = String(ev && ev.eventType || '');
    if (type !== 'tool_call') continue;
    const p = payloadOf(ev);
    calls.push({
      callId: p.callId || null,
      tool: p.name || null,
      iteration: Number.isFinite(p.iteration) ? p.iteration : null,
      args: p.args && typeof p.args === 'object' ? p.args : {},
      at: ev.created_at || null,
    });
  }
  return calls;
}

function extractToolResults(events) {
  const results = new Map();
  for (const ev of events) {
    const type = String(ev && ev.eventType || '');
    if (type !== 'tool_result') continue;
    const p = payloadOf(ev);
    const tr = p.toolResult && typeof p.toolResult === 'object' ? p.toolResult : {};
    const callId = tr.callId || p.callId || null;
    if (!callId) continue;
    results.set(callId, {
      tool: tr.tool || p.name || null,
      status: tr.status || null,
      terminationReason: tr.terminationReason || null,
      data: tr.data && typeof tr.data === 'object' ? tr.data : {},
      changeDiff: tr.changeDiff || p.changeDiff || (tr.data && tr.data.changeDiff) || null,
      approval: tr.approval || p.approval || null,
      at: ev.created_at || null,
    });
  }
  return results;
}

function extractApprovals(events) {
  const approvals = [];
  for (const ev of events) {
    const type = String(ev && ev.eventType || '');
    const p = payloadOf(ev);
    const isPermission = type === 'permission.resolved' || type === 'guard_ack';
    const isTier = type === 'harness_approval_tier';
    const isApprovalResult = type === 'tool_result' && (p.needApproval === true || p.approval || (p.toolResult && p.toolResult.approval));
    if (!isPermission && !isTier && !isApprovalResult) continue;
    const tr = p.toolResult && typeof p.toolResult === 'object' ? p.toolResult : {};
    const approval = tr.approval || p.approval || {};
    approvals.push({
      event: type,
      tool: approval.tool || p.tool || p.name || tr.tool || null,
      decision: p.decision || p.resolved || approval.decision || (p.needApproval ? 'requested' : null),
      requirement: p.requirement || approval.requirement || null,
      tier: p.tier || approval.tier || null,
      reasonCode: p.reasonCode || p.reason || approval.reasonCode || null,
      requestId: p.requestId || approval.requestId || null,
      at: p.at || ev.created_at || null,
    });
    if (approvals.length >= MAX_APPROVALS) break;
  }
  return approvals;
}

function readModels(taskId, sqlite) {
  if (!taskId || !sqlite) return [];
  try {
    return sqlite.prepare(
      `SELECT COALESCE(model,'(unknown)') AS model, COALESCE(provider,'(未归因)') AS provider,
              COALESCE(kind,'other') AS kind, COUNT(*) AS calls,
              COALESCE(SUM(prompt_tokens),0) AS inputTokens,
              COALESCE(SUM(completion_tokens),0) AS outputTokens,
              COALESCE(SUM(cache_read_tokens),0) AS cacheReadTokens,
              COALESCE(SUM(cost_cny),0) AS estimatedCostCny,
              SUM(CASE WHEN COALESCE(cost_status,'unknown')='unknown' THEN 1 ELSE 0 END) AS unknownCostCalls
       FROM ai_usage WHERE task_id = ? GROUP BY model, provider, kind ORDER BY calls DESC LIMIT 10`
    ).all(String(taskId)) || [];
  } catch {
    return [];
  }
}

function listArtifacts(events) {
  const map = new Map();
  const ensure = (p) => {
    const key = String(p || '').trim();
    if (!key) return null;
    if (!map.has(key)) map.set(key, { path: key, tools: [], verified: false, sha256: null, bytes: null, lastAt: null });
    return map.get(key);
  };
  for (const ev of events) {
    const type = String(ev && ev.eventType || '');
    const p = payloadOf(ev);
    if (type === 'harness_artifact_verified') {
      const item = ensure(p.path);
      if (item) {
        item.verified = true;
        item.sha256 = p.sha256 || item.sha256;
        item.bytes = Number.isFinite(p.bytes) ? p.bytes : item.bytes;
        item.tool = p.tool || item.tool || null;
        item.lastAt = ev.created_at || item.lastAt;
      }
    }
    if (type === 'tool_call' && (p.name === 'workspace_write' || p.name === 'workspace_replace')) {
      const args = p.args && typeof p.args === 'object' ? p.args : {};
      const item = ensure(args.path);
      if (item && p.name && !item.tools.includes(p.name)) item.tools.push(p.name);
    }
    if (type === 'tool_result') {
      const tr = p.toolResult && typeof p.toolResult === 'object' ? p.toolResult : {};
      const tool = tr.tool || p.name || '';
      if (tool === 'workspace_write' || tool === 'workspace_replace') {
        const data = tr.data && typeof tr.data === 'object' ? tr.data : {};
        const item = ensure(data.path);
        if (item) {
          if (tr.status === 'success') { /* status tracked by verification */ }
          if (data.sha256) item.sha256 = item.sha256 || data.sha256;
          if (Number.isFinite(data.sizeBytes)) item.bytes = data.sizeBytes;
        }
      }
    }
  }
  return [...map.values()];
}

function buildDiffFor(path, calls, results) {
  const matching = calls
    .filter((call) => (call.tool === 'workspace_write' || call.tool === 'workspace_replace') && call.args && call.args.path === path);
  if (matching.length === 0) return { available: false, reason: 'no_write_event', path };
  const last = matching[matching.length - 1];
  const result = last.callId ? results.get(last.callId) : null;
  const diff = result && result.changeDiff && typeof result.changeDiff === 'object' ? result.changeDiff : null;
  if (!diff) {
    return {
      available: false,
      reason: 'no_change_diff_recorded',
      path,
      tool: last.tool,
      callId: last.callId,
      iteration: last.iteration,
    };
  }
  return {
    available: true,
    path,
    tool: last.tool,
    callId: last.callId,
    iteration: last.iteration,
    added: Number.isFinite(diff.added) ? diff.added : 0,
    removed: Number.isFinite(diff.removed) ? diff.removed : 0,
    truncated: diff.truncated === true,
    hunks: Array.isArray(diff.hunks) ? diff.hunks.slice(0, 20) : [],
  };
}

function buildArtifactProvenance({ task, events, calls, results, approvals, models, artifactPath }) {
  const commands = calls.slice(0, MAX_COMMANDS).map((call) => ({
    callId: call.callId,
    tool: call.tool,
    iteration: call.iteration,
    at: call.at,
    argsSummary: safeJson(call.args),
    command: call.args && typeof call.args.command === 'string' ? redactSensitiveValue(call.args.command).slice(0, 300) : null,
    path: call.args && typeof call.args.path === 'string' ? call.args.path : null,
    relatedToArtifact: Boolean(artifactPath && call.args && call.args.path === artifactPath),
  }));
  const verificationEvents = events
    .filter((ev) => ev && (ev.eventType === 'harness_artifact_verified' || ev.eventType === 'harness_verification_failed'))
    .map((ev) => ({ type: ev.eventType, ...payloadOf(ev), at: ev.created_at || null }))
    .filter((item) => !artifactPath || item.path === artifactPath);
  const verified = verificationEvents.find((item) => item.type === 'harness_artifact_verified') || null;
  const fileDiff = artifactPath ? buildDiffFor(artifactPath, calls, results) : { available: false, reason: 'artifact_required' };
  const input = {
    userRequest: readUserRequest(task),
    inputFiles: calls
      .filter((call) => call.tool === 'workspace_read' || call.tool === 'workspace_find' || call.tool === 'workspace_search')
      .map((call) => call.args && call.args.path)
      .filter((p) => typeof p === 'string' && p)
      .slice(0, 20),
  };
  const artifact = {
    path: artifactPath || null,
    verified: Boolean(verified),
    sha256: verified ? verified.sha256 || null : null,
    bytes: verified && Number.isFinite(verified.bytes) ? verified.bytes : null,
  };
  const reproduction = {
    steps: commands
      .filter((c) => ['workspace_write', 'workspace_replace', 'workspace_exec', 'workspace_exec_background', 'run_tool'].includes(c.tool))
      .slice(0, 12)
      .map((c) => `${c.tool}${c.path ? ` ${c.path}` : ''}${c.command ? ` : ${c.command}` : ''}`),
    note: '复现步骤来自本任务已记录的工具调用；重新执行前请核对作用域与审批。',
  };
  const sourceChain = [];
  if (input.userRequest) sourceChain.push({ step: 'input', label: '用户输入', detail: input.userRequest.slice(0, 200) });
  for (const cmd of commands.slice(0, 8)) {
    sourceChain.push({ step: 'command', label: `调用 ${cmd.tool || 'tool'}${cmd.path ? ` · ${cmd.path}` : ''}`, detail: cmd.command || cmd.argsSummary });
  }
  for (const approval of approvals.slice(0, 8)) {
    sourceChain.push({
      step: 'approval',
      label: `审批 ${approval.decision || approval.requirement || approval.tier || approval.event}${approval.tool ? ` · ${approval.tool}` : ''}`,
      detail: approval.reasonCode || approval.event,
    });
  }
  for (const model of models.slice(0, 5)) {
    sourceChain.push({
      step: 'model',
      label: `模型 ${model.provider}/${model.model} · ${model.calls} 次`,
      detail: `${model.inputTokens || 0} in / ${model.outputTokens || 0} out · 估算 ¥${Number(model.estimatedCostCny || 0).toFixed(4)}`,
    });
  }
  if (fileDiff.available) {
    sourceChain.push({
      step: 'diff',
      label: `文件 diff ${fileDiff.tool} · +${fileDiff.added} / -${fileDiff.removed}`,
      detail: `${fileDiff.hunks.length} 个 hunk${fileDiff.truncated ? '（已截断）' : ''}`,
    });
  } else if (artifactPath) {
    sourceChain.push({ step: 'diff', label: '文件 diff 不可用', detail: fileDiff.reason || 'no_change_diff_recorded' });
  }
  sourceChain.push({
    step: 'verify',
    label: artifact.verified ? '产物已验证' : '产物未验证',
    detail: artifact.sha256 ? `sha256=${artifact.sha256.slice(0, 16)}…` : '无验证记录',
  });
  return {
    path: artifactPath || null,
    artifact,
    sections: {
      input,
      commands,
      models,
      approvals,
      fileDiff,
      verification: verificationEvents,
    },
    reproduction,
    sourceChain,
  };
}

/**
 * 构建任务/产物可读来源链。
 * @param {{taskId?:string|null, conversationId?:string|null, userId?:string|null, artifactPath?:string|null, sqlite?:object}} opts
 */
function buildTaskProvenance({ taskId = null, conversationId = null, userId = null, artifactPath = null, sqlite = null } = {}) {
  let task = null;
  if (taskId) {
    try { task = agentTaskStore.getAgentTask(taskId); } catch { task = null; }
  } else if (conversationId && userId) {
    try { task = agentTaskStore.getLatestPrimaryTaskForConversation(userId, conversationId); } catch { task = null; }
  }
  if (!task) return { ok: false, error: 'not_found' };
  if (userId && task.user_id && task.user_id !== userId) return { ok: false, error: 'forbidden' };
  const events = readEvents(task.taskId);
  const calls = extractToolCalls(events);
  const results = extractToolResults(events);
  const approvals = extractApprovals(events);
  let dbSqlite = sqlite;
  if (!dbSqlite) {
    try { dbSqlite = require('../../db').getDatabase(); } catch { dbSqlite = null; }
  }
  const models = readModels(task.taskId, dbSqlite);
  const artifacts = listArtifacts(events);
  const paths = artifactPath
    ? [String(artifactPath)]
    : artifacts.map((a) => a.path);
  const items = paths.map((p) => buildArtifactProvenance({
    task, events, calls, results, approvals, models, artifactPath: p,
  }));
  return {
    ok: true,
    taskId: task.taskId,
    task: {
      status: task.status || null,
      agentStatus: task.agentStatus || null,
      createdAt: task.createdAt || null,
      finishedAt: task.finishedAt || null,
      error: task.error || null,
    },
    artifacts,
    items,
    sourceChain: items[0] ? items[0].sourceChain : [],
    generatedAt: new Date().toISOString(),
  };
}

module.exports = {
  listArtifacts,
  buildArtifactProvenance,
  buildTaskProvenance,
};
