'use strict';

const { decideAgentToolCall, enrichDecisionWithTier } = require('./agent-tool-policy');
const { getToolEntry, listBuiltinToolNames } = require('./registry');
const { preflightWorkspaceTool } = require('./workspace-tools');
const { bindResultStudioContextToken } = require('../packs/result/result-context-binding');
// BLOCK-243 — 编辑参数批准后的原始指纹→生效参数替换（一次性，执行前再校验）。
const {
  callFingerprint,
  findInputOverride,
  consumeInputOverride,
  recordToolCall,
} = require('../helpers/approval/approval-request-store');
// BLOCK-244 — 逐工具审批策略（ask/deny/allow）在拦截器注入，policy 保持纯函数。
const toolApprovalPolicy = require('../helpers/approval/tool-approval-policy');

function matchesType(value, expected) {
  if (expected === 'object') return !!value && typeof value === 'object' && !Array.isArray(value);
  if (expected === 'array') return Array.isArray(value);
  if (expected === 'integer') {
    // Accept JSON integer numbers and their numeric-string form (e.g. "1"),
    // matching handler coercion (clampInteger). Floats/non-integers still fail.
    if (Number.isInteger(value)) return true;
    if (typeof value === 'string') {
      const t = value.trim();
      return t !== '' && /^-?\d+$/.test(t);
    }
    return false;
  }
  if (expected === 'number') {
    if (typeof value === 'number' && Number.isFinite(value)) return true;
    if (typeof value === 'string') {
      const t = value.trim();
      return t !== '' && Number.isFinite(Number(t));
    }
    return false;
  }
  if (expected === 'null') return value === null;
  return typeof value === expected;
}

function validateToolArguments(value, schema, path = '$') {
  const errors = [];
  if (!schema || typeof schema !== 'object') return errors;

  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (types.length && !types.some((type) => matchesType(value, type))) {
    errors.push({ path, code: 'invalid_type', expected: types.join('|') });
    return errors;
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push({ path, code: 'invalid_enum', expected: schema.enum });
    return errors;
  }
  if (schema.type === 'object' && value && typeof value === 'object' && !Array.isArray(value)) {
    for (const required of schema.required || []) {
      if (!Object.prototype.hasOwnProperty.call(value, required)) {
        errors.push({ path: `${path}.${required}`, code: 'required' });
      }
    }
    for (const [key, child] of Object.entries(value)) {
      if (schema.properties && schema.properties[key]) {
        errors.push(...validateToolArguments(child, schema.properties[key], `${path}.${key}`));
      }
    }
  }
  if (schema.type === 'array' && Array.isArray(value) && schema.items) {
    value.forEach((item, index) => {
      errors.push(...validateToolArguments(item, schema.items, `${path}[${index}]`));
    });
  }
  return errors;
}

function policyResult(result, extra = {}) {
  return {
    ok: false,
    error: result.error,
    reason: result.reason,
    message: result.message,
    messageKey: result.messageKey,
    ...extra,
  };
}

/** BLOCK-243 — 审批卡可见的决策附加字段（guardKey/dimension 既有字段不动）。 */
function approvalFields(decision) {
  if (!decision || typeof decision !== 'object') return {};
  return {
    ...(decision.guardKey ? { guardKey: decision.guardKey } : {}),
    ...(decision.dimension ? { dimension: decision.dimension } : {}),
    ...(decision.ruleId ? { ruleId: decision.ruleId } : {}),
    ...(decision.mcpServerId ? { mcpServerId: decision.mcpServerId } : {}),
    ...(decision.approvalVariant ? { approvalVariant: decision.approvalVariant } : {}),
    ...(decision.explanation ? { explanation: decision.explanation } : {}),
    ...(decision.approvalTier ? { approvalTier: decision.approvalTier } : {}),
    ...(decision.tierRequirement ? { tierRequirement: decision.tierRequirement } : {}),
    ...(decision.tierReasonCode ? { tierReasonCode: decision.tierReasonCode } : {}),
    ...(decision.tierExplanation ? { tierExplanation: decision.tierExplanation } : {}),
  };
}

/**
 * BLOCK-243 — 从 MCP 合同元数据解析**调用时**信任位（策略在调用时重读，
 * 投影快照不能成为放行依据）；策略存储不可读时 fail-closed 到 ask。
 */
function resolveMcpApprovalContext(entry) {
  const meta = entry && entry.contract && entry.contract.mcpApproval;
  if (!meta || typeof meta !== 'object' || !meta.serverId) return null;
  const base = {
    serverId: String(meta.serverId),
    ...(typeof meta.destructive === 'boolean' ? { destructive: meta.destructive } : {}),
  };
  try {
    const { policyForServer } = require('../helpers/mcp/mcp-server-policy');
    return { ...base, trust: policyForServer(base.serverId).trust };
  } catch {
    return { ...base, trust: 'ask' };
  }
}

/** BLOCK-244 — 审批卡的确定性意图/影响（工具描述 + 合同；不伪造模型解释）。 */
function approvalIntent(entry, name, decision) {
  const description = entry && entry.definition && entry.definition.function
    ? String(entry.definition.function.description || '')
    : '';
  const sideEffect = entry && entry.contract ? entry.contract.sideEffect : 'none';
  const impact = sideEffect === 'execution'
    ? '执行本地命令/外部操作'
    : sideEffect === 'workspace-write'
      ? '修改项目文件'
      : sideEffect === 'state-write'
        ? '写入应用状态'
        : '只读/检索';
  return {
    action: description.slice(0, 240) || name,
    impact,
    reversible: sideEffect === 'none' ? '可逆/只读' : '可能不可逆',
    reason: (decision && (decision.explanation || decision.message)) || '',
  };
}

// BLOCK-180 P0 — 审批请求注册（deny 携 guardKey 且任务注入了资源 store 时）。
// 请求幂等（同指纹+guardKey 复用 pending 请求），信封附 requestId/spans/expiresAt
// （guardKey 既有字段不动，前端与事件向后兼容）。store 缺席=存量行为（纯键确认）。
// BLOCK-243 — 附 mcpServerId/argsPreview/计数/重复标记与执行上下文快照（供编辑重校验）。
// BLOCK-244 — 附确定性 intent 与来源（side-task 用于子代理审批变体）。
function attachApprovalRequest(ctx, { name, args, decision, entry }) {
  if (!decision || !decision.guardKey) return {};
  const store = ctx && ctx.approvalRequests;
  if (!store) return {};
  try {
    const ctxSnapshot = {
      accessMode: ctx.accessMode,
      planMode: ctx.planMode,
      allowExecution: ctx.allowExecution,
      conversationId: ctx.conversationId,
      projectId: ctx.projectId,
      userId: ctx.userId,
    };
    const intent = approvalIntent(entry, name, decision);
    const source = ctx.taskKind === 'subagent' ? 'side-task' : 'main';
    const registered = require('../helpers/approval/approval-request-store').registerApprovalRequest(store, {
      toolName: name,
      args,
      guardKey: decision.guardKey,
      dimension: decision.dimension,
      detail: decision.message,
      mcpServerId: decision.mcpServerId || null,
      ctxSnapshot,
      intent,
      source,
    });
    if (!registered.ok) return {};
    const { request } = registered;
    return {
      requestId: request.requestId,
      expiresAt: new Date(request.expiresAt).toISOString(),
      ...(request.command ? { command: request.command, spans: request.spans } : {}),
      // BLOCK-243 — 参数预览只给用户面（工具结果顶层 approval，不走模型 commonData）
      ...(request.argsPreview !== undefined
        ? { argsPreview: request.argsPreview, inputEditable: request.inputEditable === true }
        : {}),
      pendingRequestCount: registered.pendingCount,
      duplicatePending: registered.created === false,
      intent,
      source,
    };
  } catch {
    // 资源层故障不阻断既有 deny 语义（fail-soft 回纯键确认）
    return {};
  }
}

// BLOCK-323 放权坡道 — 观察/自动放行留痕（best-effort：证据失败绝不阻断执行）。
// 观察证据落 policy_observations（UPSERT 合并：同指纹一行 hits 累计）；
// auto-allow 另尽力追加 task_event permission.auto_allowed（ctx.taskId 在场时 SSE 可见）。
function recordPolicyObservation(ctx, observation, { name, args }) {
  if (!observation) return;
  try {
    const { boundedJsonPreview } = require('../helpers/approval/approval-request-store');
    const preview = boundedJsonPreview(args);
    void require('../helpers/approval/policy-observation-store')
      .recordObservation({
        kind: observation.kind === 'rule' ? 'rule-observe' : 'tool-observe',
        ruleId: observation.ruleId || '',
        toolName: name,
        fingerprint: observation.fingerprint || '',
        guardKey: observation.guardKey || '',
        samplePreview: preview ? preview.text : null,
      });
  } catch { /* 观察失败不阻断执行 */ }
}

function recordAutoAllow(ctx, autoAllowed, { name, args }) {
  if (!autoAllowed) return;
  try {
    const { boundedJsonPreview } = require('../helpers/approval/approval-request-store');
    const preview = boundedJsonPreview(args);
    void require('../helpers/approval/policy-observation-store')
      .recordObservation({
        kind: 'rule-auto-allow',
        ruleId: autoAllowed.ruleId || '',
        toolName: name,
        fingerprint: autoAllowed.fingerprint || '',
        guardKey: autoAllowed.guardKey || '',
        samplePreview: preview ? preview.text : null,
      });
  } catch { /* 审计失败不阻断执行 */ }
  try {
    const taskId = (ctx && ctx.taskId) || null;
    if (!taskId) return;
    const agentTaskStore = require('../agent-task-store');
    // W8-14 — MAX(seq)+1 单点分配（不再全量回放事件流）
    agentTaskStore.appendAgentTaskEventAuto(
      taskId,
      'permission.auto_allowed',
      {
        event: 'permission.auto_allowed',
        ruleId: autoAllowed.ruleId || null,
        toolName: name,
        fingerprint: autoAllowed.fingerprint || '',
        // BLOCK-324 原因码 taxonomy：审计事件携结构化原因码 + 渲染文本（加性，契约不变）
        reasonCode: 'rule_auto_allow',
        reasonText: require('../helpers/decision/reason-codes').renderReason('rule_auto_allow', {
          ruleId: autoAllowed.ruleId || '',
        }),
        at: new Date().toISOString(),
      }
    );
  } catch { /* SSE 可见性失败不阻断执行 */ }
}

/**
 * BLOCK-243 — 替换执行时只放行本次审批的 guardKey（代理 Set，不污染任务级 ack）；
 * 同时清空指纹集，确保生效参数重新走策略而不是被旧指纹放行。
 */
function withOverrideAcks(ctx, guardKey) {
  if (!guardKey) return ctx;
  const base = ctx.dynamicGuardAcks;
  const has = (key) => {
    if (key === guardKey) return true;
    if (!base) return false;
    if (typeof base.has === 'function') return base.has(key);
    return base[key] === true;
  };
  return { ...ctx, dynamicGuardAcks: { has }, approvedFingerprints: new Set() };
}

// BLOCK-510 P1a — 相近名建议：编辑距离≤2 或 前缀/包含匹配，按距离升序取 top3。
function editDistanceLE2(a, b) {
  if (Math.abs(a.length - b.length) > 2) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length] <= 2;
}

function suggestBuiltinToolNames(name) {
  const q = String(name || '').toLowerCase();
  if (!q) return [];
  const names = listBuiltinToolNames();
  const scored = [];
  for (const n of names) {
    const ln = String(n).toLowerCase();
    let d = Infinity;
    if (ln.startsWith(q) || q.startsWith(ln) || ln.includes(q) || (q.length >= 4 && ln.includes(q.slice(0, 4)))) d = 0;
    else if (editDistanceLE2(q, ln)) d = 1;
    if (d !== Infinity) scored.push({ n, d });
  }
  scored.sort((a, b) => a.d - b.d || a.n.localeCompare(b.n));
  return scored.slice(0, 3).map((x) => x.n);
}

function createAgentToolInterceptor(options = {}) {
  const resolveEntry = options.getToolEntry || getToolEntry;
  const workspacePreflight = options.preflightWorkspaceTool || preflightWorkspaceTool;
  const decide = options.decideAgentToolCall || decideAgentToolCall;

  return async function interceptAgentToolCall(name, argsObj, ctx = {}, handlerOptions = {}) {
    const entry = resolveEntry(name);
    if (!entry) {
      // BLOCK-510 P1a — unknown_tool 相近名建议：模型幻觉/简写工具名（实证 exec≠workspace_exec）
      // 时只回「未知工具」会让模型多轮试错；附注册表相近名（编辑距离≤2 或 前缀/包含匹配，top3）
      // 让模型一次自我纠正（对标 ZCode relaxed-execution-policy「错误反馈要能支撑自我纠正」）。
      const suggestions = (typeof options.suggestToolNames === 'function'
        ? options.suggestToolNames(name)
        : suggestBuiltinToolNames(name));
      const hint = suggestions.length ? `。相近已注册工具: ${suggestions.join(', ')} — 请改用确切名称重试` : '';
      return {
        ok: false,
        error: 'unknown_tool',
        reason: 'unknown_tool',
        message: `未知工具: ${name}${hint}`,
        messageKey: 'agent_tool.unknown_tool',
        ...(suggestions.length ? { suggestions } : {}),
      };
    }

    // P4R-3: a result-focus Composer binds its opaque token in request
    // context. Inject before required-field validation; explicit model tokens
    // are never replaced, so stale writes still fail closed in the handler.
    const boundOriginalArgs = bindResultStudioContextToken(name, argsObj == null ? {} : argsObj, ctx);
    // BLOCK-160 W2 P2（ORC-1）— 用户规则注入（fail-soft 缓存读；零文件=零规则零行为）
    if (!ctx.userRules) {
      try {
        ctx = { ...ctx, userRules: require('../helpers/agent/agent-user-rules').loadUserRules() };
      } catch { /* 规则层故障不阻断调用（fail-soft） */ }
    }
    // BLOCK-243 — MCP 信任位：调用时重读 server policy（投影快照不作放行依据）。
    if (!ctx.mcpApproval) {
      const mcpApproval = resolveMcpApprovalContext(entry);
      if (mcpApproval) ctx = { ...ctx, mcpApproval };
    }
    // BLOCK-244 — 逐工具审批策略在调用时读取（策略文件改动即时生效）。
    if (!ctx.toolApprovalMode) {
      try { ctx = { ...ctx, toolApprovalMode: toolApprovalPolicy.modeFor(name) }; } catch { /* fail-soft allow */ }
    }

    // BLOCK-515 — 唤醒 trusted 档执行面收窄（fail-closed 硬边界）：任务带
    // autoToolAllowlist（per-schedule 显式预授权）时，白名单外工具直接拒绝并审计，
    // 不进审批队列（trusted 授权范围外=硬边界，比 guided 更严而非更松）。
    // 无 autoToolAllowlist 的任务零变化（guided 默认逐字不变）。
    if (Array.isArray(ctx.autoToolAllowlist) && !ctx.autoToolAllowlist.includes(name)) {
      return {
        ok: false,
        error: 'auto_allowlist_denied',
        reason: 'auto_allowlist_denied',
        message: `该任务由定时唤醒以预授权白名单运行，工具 ${name} 不在授权清单内（BLOCK-515 治理边界）。`,
        messageKey: 'agent_tool.auto_allowlist_denied',
      };
    }

    // BLOCK-243 — 编辑参数批准：模型重试原调用时替换为生效参数；原始指纹用于
    // 审计与替换消费，策略按生效参数重新判定（只代理本次 guardKey）。
    const originalFingerprint = callFingerprint(name, boundOriginalArgs);
    const override = findInputOverride(ctx, originalFingerprint);
    const args = override
      ? bindResultStudioContextToken(name, override.args, ctx)
      : boundOriginalArgs;
    const readScope = !override && ctx.toolApprovalMode === 'ask' && entry.contract.riskTier === 'R0'
      ? require('../helpers/approval/remembered-reads').lookup(ctx, name, originalFingerprint) : null;
    const decisionCtx = readScope ? withOverrideAcks(ctx, 'tool:' + name)
      : override ? withOverrideAcks(ctx, override.guardKey) : ctx;

    const argumentErrors = validateToolArguments(args, entry.definition.function.parameters);
    if (argumentErrors.length) {
      // P1-3/CI 修复：schema required 保留 expectedSha256，但缺失时维持更精确的策略错误码。
      if (
        name === 'workspace_replace'
        && (!args || !args.expectedSha256)
        && argumentErrors.every((err) => err && err.path === '$.expectedSha256' && err.code === 'required')
      ) {
        return {
          ok: false,
          error: 'expected_sha256_required',
          reason: 'replace_requires_sha256',
          message: '文本替换必须提供 workspace_read 返回的 expectedSha256。',
          messageKey: 'agent_tool.expected_sha256_required',
          details: argumentErrors,
        };
      }
      return {
        ok: false,
        error: 'invalid_arguments',
        reason: 'invalid_arguments',
        message: '工具参数不符合声明的 schema。',
        messageKey: 'agent_tool.invalid_arguments',
        details: argumentErrors,
      };
    }
    // BLOCK-244 — 记录模型侧每次有效尝试（循环防护只看尾部连续同指纹）；
    // 被审批/策略拒绝的尝试在返回前撤销记录，避免与主审批门叠加。
    let recordedFingerprint = null;
    try { recordedFingerprint = recordToolCall(ctx, name, boundOriginalArgs); } catch { /* 历史层故障不阻断调用 */ }

    const initialDecision = enrichDecisionWithTier(
      decide({ name, args, ctx: decisionCtx, contract: entry.contract }),
      { name, args, ctx: decisionCtx, contract: entry.contract }
    );
    if (initialDecision.decision === 'deny') {
      if (recordedFingerprint && initialDecision.error !== 'loop_guard') {
        try { require('../helpers/approval/approval-request-store').removeToolCall(ctx, recordedFingerprint); } catch { /* ignore */ }
      }
      // BLOCK-171 CP-2 — 确认通道键随拒绝对外透出（存量缺陷修复：policyResult
      // 曾丢弃 extra，guardKey 从未到达 envelope，确认 UI 无从确认）。
      // BLOCK-180 P0 — 审批请求资源随拒绝注册并透出（requestId/spans/expiresAt）。
      return policyResult(initialDecision, {
        ...approvalFields(initialDecision),
        ...attachApprovalRequest(ctx, { name, args, decision: initialDecision, entry }),
      });
    }

    let preflight = null;
    if (entry.contract.category === 'workspace') {
      preflight = await workspacePreflight(name, args, decisionCtx);
    }
    const decision = enrichDecisionWithTier(
      decide({ name, args, ctx: decisionCtx, contract: entry.contract, preflight }),
      { name, args, ctx: decisionCtx, contract: entry.contract }
    );
    if (decision.decision === 'deny') {
      if (recordedFingerprint && decision.error !== 'loop_guard') {
        try { require('../helpers/approval/approval-request-store').removeToolCall(ctx, recordedFingerprint); } catch { /* ignore */ }
      }
      return policyResult(decision, {
        ...approvalFields(decision),
        ...attachApprovalRequest(ctx, { name, args, decision, entry }),
      });
    }

    // BLOCK-180 P1 — 「放行一次」指纹消耗：policy 经指纹层放行时在执行前消耗，
    // 同指纹再次调用需重新审批（一次放行=一次执行尝试，handler 失败需重批）。
    if (decision.fingerprintConsumable) {
      try {
        require('../helpers/approval/approval-request-store').consumeFingerprint(ctx, decision.fingerprintConsumable);
      } catch { /* 消耗失败不阻断执行 */ }
    }
    // BLOCK-323 放权坡道 — 观察/自动放行留痕：只在最终 allow 决策上落账
    //（被拦调用"本不会执行"，无坡道证据意义）。
    if (decision.observation) recordPolicyObservation(ctx, decision.observation, { name, args });
    if (readScope) recordAutoAllow(ctx, { ruleId: 'read:' + readScope, guardKey: 'tool:' + name, fingerprint: originalFingerprint }, { name, args });
    if (decision.autoAllowed) recordAutoAllow(ctx, decision.autoAllowed, { name, args });
    if (override) {
      // 生效参数已通过 schema/preflight/policy；一次性替换在执行前消费。
      consumeInputOverride(ctx, originalFingerprint);
      if (typeof handlerOptions.onInputOverride === 'function') {
        handlerOptions.onInputOverride({
          requestId: override.requestId,
          edited: true,
          guardKey: override.guardKey,
          originalFingerprint,
          effectiveFingerprint: callFingerprint(name, args),
        });
      }
    }

    // BLOCK-367（NSO-W2b）审批-执行边界审计透传：一次性指纹放行的消耗事实下沉到
    // handlerOptions.capabilityEvidence（工具结果/审计面可区分「策略放行」与「指纹放行」）；
    // 未消耗时字段不存在（零行为噪声）。BLOCK-338 先例：handlerOptions 透传安全。
    const capabilityEvidence = decision.fingerprintConsumable
      ? { fingerprintConsumed: true, source: 'once_fingerprint', guardKey: decision.guardKey || null }
      : (handlerOptions && handlerOptions.capabilityEvidence) || undefined;
    // BLOCK-377（S2 / G-06；2026-12-23 用户裁决翻为默认 enforce，PETRI_EXEC_ADMISSION=0 可回退 observe）——
    // 策略放行点签发一次性执行 token（task/会话/项目作用域 + 指纹 + ctxSnapshot + expiresAt），
    // 执行边界校验并消耗。
    let executionAdmission = null;
    const { issueExecutionToken, resolveExecutionAdmissionMode } = require('../domain/execution-admission');
    const admissionMode = resolveExecutionAdmissionMode();
    try {
      const admissionTaskId = (ctx && ctx.taskId)
        || (ctx && ctx.conversationId ? `conv:${ctx.conversationId}` : null)
        || (ctx && ctx.projectId ? `proj:${ctx.projectId}` : 'intercepted:local');
      const admissionFingerprint = decision.guardKey || (name ? `tool:${name}` : 'tool:unknown');
      const admissionCtx = { tool: name || null, accessMode: (ctx && ctx.accessMode) || null };
      const issued = issueExecutionToken({
        taskId: admissionTaskId,
        fingerprint: admissionFingerprint,
        ctxSnapshot: admissionCtx,
        ttlMs: 5 * 60 * 1000,
      });
      executionAdmission = {
        token: issued.token,
        enforcement: admissionMode,
        expect: { taskId: admissionTaskId, fingerprint: admissionFingerprint, ctxSnapshot: admissionCtx },
      };
    } catch (error) {
      executionAdmission = {
        token: null,
        enforcement: admissionMode,
        issuanceFailed: true,
        reasonCode: 'execution_admission_issue_failed',
        detail: error && error.message ? String(error.message).slice(0, 200) : 'unknown',
      };
    }
    const handlerOptionsWithAudit = {
      ...(handlerOptions || {}),
      ...(capabilityEvidence ? { capabilityEvidence } : {}),
      ...(executionAdmission ? { executionAdmission } : {}),
    };
    // BLOCK-33 P3 — handlerOptions（可选 { onOutput }）透传给 handler；
    // 现有 handler 均为 (args, ctx) 签名，多余的实参会被安全忽略。
    return entry.handler(args, ctx, handlerOptionsWithAudit);
  };
}

const interceptAgentToolCall = createAgentToolInterceptor();

module.exports = {
  createAgentToolInterceptor,
  interceptAgentToolCall,
  resolveMcpApprovalContext,
  validateToolArguments,
};
