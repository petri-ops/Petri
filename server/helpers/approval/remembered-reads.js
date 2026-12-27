'use strict';

// 仅覆盖 tool: 询问，不改变访问模式、deny、动态防护、循环防护与 preflight。
const persistence = require('./approval-persistence');
const scopes = ['session', 'project', 'global'];
const allowed = new Set(['workspace_read', 'workspace_list']);
function key(ctx, name, fingerprint, scope) {
  if (!allowed.has(name) || !ctx?.userId || !fingerprint || !scopes.includes(scope)) return null;
  const project = scope === 'global' ? null : ctx.projectId;
  const conversation = scope === 'session' ? ctx.conversationId : null;
  if ((scope === 'project' && !project) || (scope === 'session' && !conversation)) return null;
  return JSON.stringify([scope, project || null, conversation, name, fingerprint]);
}
function remember(request, scope, actorId) {
  const ctx = request.ctxSnapshot;
  const id = key(ctx, request.toolName, request.fingerprint, scope);
  if (!id || ctx.userId !== actorId || request.guardKey !== 'tool:' + request.toolName ||
    request.source !== 'main' || !request.inputEditable || request.mcpServerId) {
    return { ok: false, error: 'scope_unavailable', message: '此操作不能保存为规则，请仅批准本次。' };
  }
  try {
    persistence.putReadRule(actorId, id, request.requestId);
    return { ok: true };
  } catch {
    return { ok: false, error: 'scope_write_failed', message: '规则保存失败，请重新确认。' };
  }
}
function lookup(ctx, name, fingerprint) {
  if (!allowed.has(name) || ctx.taskKind === 'subagent') return null;
  try {
    for (const scope of scopes) {
      const id = key(ctx, name, fingerprint, scope);
      if (id && persistence.hasReadRule(ctx.userId, id)) return scope;
    }
  } catch { return null; } // 不可读取时保留 ask。
  return null;
}
module.exports = { scopes, remember, lookup, revokeAll: persistence.revokeReadRules };
