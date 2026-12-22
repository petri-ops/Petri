/**
 * agent-tools/learning.js — Learning and reporting tools
 * (generate_methods, suggest_next_steps,
 *  verify_understanding, suggest_review, record_learning_signal)
 */
const dbMod = require('../db');
const logger = require('../logger');
const { withSessionExecutionTarget } = require('../helpers/remote-execution/session-target');
const { runTaskConfirmationHooks } = require('../domain/task-confirmation-hooks');
const { createResultStudioRepository } = require('../domain/result-repository');
const { ensureChainRevisions } = require('../domain/result-changeset-service');
const { loadScientificProfiles } = require('../domain/pack-scientific-profiles');
const {
  tool_generate_methods,
  tool_suggest_next_steps,
  tool_verify_understanding,
  tool_suggest_review,
  tool_record_learning_signal,
} = require('./learning-tools');
// SUGGEST_NEXT_STEPS_BRIDGE_v1 marker

// VERIFY_STATE_v1 marker
// OPEN_FIGCODE_PLOT_v1 marker
// SCRNA_DATA_ACT_v1 marker
// SCRNA_UI_ACT_v1 marker
// FIGCODE_ACT_v1 marker
// RUN_TOOL_v1 — 执行 Petri 分析工具（复用 petri-server/mcp/registry）
// 让平台 AI Copilot 能真实跑 R/Python 分析出图，不只是前端交互。
// 断点2（A1）：从 desktop-app/src/mcp-tool-registry 下沉到 petri-server/mcp/registry，
// 斩断 petri-server → desktop-app 的反向引用。
// 懒加载 registry（避免模块加载副作用 + 路径找不到时 graceful）。
let _registry = null;
function _getRegistry() {
  if (_registry) return _registry;
  const path = require('path');
  // petri-server/agent-tools/ → petri-server/mcp/registry（同 petri-server 内，循环斩断）
  const registryPath = path.resolve(__dirname, '..', 'mcp', 'registry');
  _registry = require(registryPath);
  return _registry;
}

// TOOL_JOB_APPROVAL_v1（阶段2 Task3）：重操作白名单 + 确认超时。
// 命中白名单的 toolId，run_tool 跑前先落 tool_jobs 待批准，前端确认卡 ack 后才续跑。
// BLOCK-234 S5：白名单是领域包策略（provides.scientificProfiles → heavyTools）；
// 无包 → 无重工具。单图小工具不进白名单。
function heavyToolIds() {
  return new Set(loadScientificProfiles().heavyTools);
}
const APPROVAL_TIMEOUT_MS = 5 * 60 * 1000; // 5 分钟内未确认自动取消

function shouldAutoExecuteLocalAnalysis(ctx) {
  return Boolean(ctx && ctx.accessMode === 'full' && ctx.allowExecution !== false);
}

function runToolExecutor(ctx) {
  return ctx && typeof ctx.executeRunTool === 'function'
    ? ctx.executeRunTool
    : _executeRunTool;
}

function trustedConversationId(ctx) {
  return ctx && typeof ctx.conversationId === 'string' && ctx.conversationId.trim()
    ? ctx.conversationId.trim()
    : null;
}

function trustedProjectId(ctx) {
  return ctx && typeof ctx.projectId === 'string' && ctx.projectId.trim()
    ? ctx.projectId.trim()
    : null;
}

function toolJobMatchesTrustedContext(job, ctx, userId) {
  if (!job || job.user_id !== userId) return false;
  const jobProjectId = job.project_id || job.projectId || null;
  const jobConversationId = job.conversation_id || job.conversationId || null;
  return jobProjectId === trustedProjectId(ctx)
    && jobConversationId === trustedConversationId(ctx);
}

function sanitizeWorkflowPlanJobRefs(plan, ctx, userId) {
  if (!plan || !Array.isArray(plan.steps)) return plan;
  return {
    ...plan,
    steps: plan.steps.map((step) => {
      if (!step || !step.toolJobId) return step;
      const job = dbMod.getToolJob(step.toolJobId);
      return toolJobMatchesTrustedContext(job, ctx, userId)
        ? step
        : { ...step, toolJobId: null };
    }),
  };
}

function sameJsonValue(left, right) {
  if (left === right) return true;
  if (left == null || right == null || typeof left !== typeof right) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left)
      && Array.isArray(right)
      && left.length === right.length
      && left.every((value, index) => sameJsonValue(value, right[index]));
  }
  if (typeof left !== 'object') return false;
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key, index) => key === rightKeys[index] && sameJsonValue(left[key], right[key]));
}

// BLOCK-138 §9 方向 1（补刃）：plan 链 run——把 bound 上游的产物引用解析成
// 服务端 lineage（inputId → validateLineage 合同形状），经既有 resultStudioInputLineage
// 选项随执行传入，使下游 job manifest 输入携带 lineage 元数据、权威图可成边
// （attempt-5 实证根因：下游 manifest 输入无 lineage → 三链 0 边）。
// 只认链形成点已注册的 ArtifactRevision（findRevisionByJobArtifact 命中）——
// 未注册即跳过该输入，绝不启发式造边；解析失败回退既有无边状态（fail-closed 附加，
// 不阻断执行）。materializationHash=上游产物 hash：plan 输入值即上游产物文件路径，
// 物化字节=上游产物字节（kind='artifact' 精确交接合同，契约⑤b 钉死）。
function resolvePlanStepInputLineage(plan, stepId, projectId) {
  try {
    const entries = Array.isArray(plan && plan.lineage) ? plan.lineage : [];
    if (entries.length === 0) return null;
    const repository = createResultStudioRepository(dbMod.getDatabase());
    const inputLineage = {};
    for (const entry of entries) {
      if (!entry || entry.toStepId !== stepId) continue;
      const inputId = String(entry.inputId || '').trim();
      const fromToolJobId = String(entry.fromToolJobId || '').trim();
      const artifactId = String(entry.artifactId || '').trim();
      if (!inputId || !fromToolJobId || !artifactId) continue;
      const revision = repository.findRevisionByJobArtifact({
        projectId,
        toolJobId: fromToolJobId,
        artifactId,
      });
      if (!revision || !revision.revisionId || !revision.outputHash) continue;
      inputLineage[inputId] = {
        lineageVersion: 1,
        kind: 'artifact',
        sourceRevisionId: revision.revisionId,
        sourceToolJobId: fromToolJobId,
        sourceArtifactId: artifactId,
        sourceOutputHash: revision.outputHash,
        materializationHash: revision.outputHash,
      };
    }
    return Object.keys(inputLineage).length > 0 ? inputLineage : null;
  } catch {
    return null;
  }
}

async function tool_run_tool(args, ctx) {
  const userId = ctx && ctx.userId;
  if (!userId) throw new Error('未授权');
  const op = args && args.op;
  if (op === 'list') {
    const tools = await _getRegistry().listTools();
    const { listAgentWorkflowTemplates } = require('../domain/agent-workflow');
    const requestedToolId = args && args.toolId;
    if (requestedToolId) {
      const tool = tools.find((item) => item.name === requestedToolId);
      if (!tool) {
        return {
          ok: false,
          error: 'unknown_tool',
          message: `未知工具: ${requestedToolId}`,
          availableToolIds: tools.map((item) => item.name),
        };
      }
      return {
        ok: true,
        tool: {
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          outputSchema: tool.outputSchema,
          pluginVersion: tool._pluginVersion,
          language: tool._language,
          inputs: tool._inputs || [],
          outputs: tool._outputs || [],
          _isStep: tool._isStep || false,
        },
      };
    }
    return {
      ok: true,
      count: tools.length,
      // Keep the catalog below projection limits so every registered tool ID
      // remains visible. Full schemas are fetched deterministically by passing
      // toolId to op=list; the Agent must never guess an ID.
      tools: tools.map((t) => ({
        name: t.name,
        summary: String(t.description || '').replace(/\s+/g, ' ').trim().slice(0, 96),
        inputIds: Object.keys(t.inputSchema?.properties || {}),
        requiredInputIds: Array.isArray(t.inputSchema?.required) ? t.inputSchema.required : [],
        pluginVersion: t._pluginVersion,
        language: t._language,
        _isStep: t._isStep || false,
      })),
      workflowTemplates: listAgentWorkflowTemplates(tools.map((tool) => tool.name)),
    };
  }
  if (op === 'plan') {
    const templateId = args && args.templateId;
    if (!templateId) return { error: 'missing_template_id', message: 'op=plan 需要 templateId' };
    const tools = await _getRegistry().listTools();
    const { createAgentWorkflowPlan } = require('../domain/agent-workflow');
    try {
      return {
        ok: true,
        plan: createAgentWorkflowPlan({
          templateId,
          availableToolIds: tools.map((tool) => tool.name),
          initialInputs: (args && args.initialInputs) || {},
        }),
      };
    } catch (error) {
      return { ok: false, error: 'workflow_plan_failed', message: error.message };
    }
  }
  if (op === 'bind_artifact') {
    const plan = args && args.workflowPlan;
    const fromToolJobId = args && args.fromToolJobId;
    if (!plan || !fromToolJobId || !args.fromStepId || !args.toStepId || !args.inputId) {
      return {
        ok: false,
        error: 'missing_lineage_binding',
        message: 'bind_artifact 需要 workflowPlan、fromToolJobId、fromStepId、toStepId 和 inputId',
      };
    }
    const job = dbMod.getToolJob(fromToolJobId);
    if (!toolJobMatchesTrustedContext(job, ctx, userId)) {
      return { ok: false, error: 'tool_job_not_found' };
    }
    const result = job.result || {};
    const artifactTruth = result.artifactTruth;
    const artifacts = result.artifacts || result.files || [];
    const artifact = artifacts.find((item) => {
      const identity = item && (item.id || item.name || item.filename);
      return !args.artifactId || identity === args.artifactId;
    });
    if (!artifact) return { ok: false, error: 'artifact_not_found' };
    try {
      const { bindVerifiedArtifact } = require('../domain/agent-workflow');
      const scopedPlan = sanitizeWorkflowPlanJobRefs(plan, ctx, userId);
      const linkedPlan = {
        ...scopedPlan,
        steps: scopedPlan.steps.map((step) =>
          step.id === args.fromStepId ? { ...step, toolJobId: fromToolJobId } : step
        ),
      };
      const boundPlan = bindVerifiedArtifact(linkedPlan, {
        fromStepId: args.fromStepId,
        toStepId: args.toStepId,
        inputId: args.inputId,
        artifact,
        artifactTruth,
      });
      // BLOCK-138 §9 方向 1（F1）：plan/bind 链形成点——绑定即把来源 job 产物经既有
      // changeset 管线注册为 pending ChangeSet+preview revisions（幂等、绝不自动 adopt），
      // 使下游血缘边可解析。注册失败不回退既有 bind 行为（fail-closed 附加，原因如实透出）。
      let chainPreview;
      try {
        const chain = ensureChainRevisions({
          projectId: trustedProjectId(ctx),
          toolJobId: fromToolJobId,
          artifactId: args.artifactId || null,
        }, {
          repository: createResultStudioRepository(dbMod.getDatabase()),
          getToolJob: (id) => dbMod.getToolJob(id),
          getProject: (id) => dbMod.getProject(id),
          listProjectToolJobs: (id) => dbMod.listProjectToolJobsForWorkflow(id),
        });
        chainPreview = {
          ok: chain.ok === true,
          registered: chain.registered === true,
          idempotent: chain.idempotent === true,
          ...(chain.reason ? { reason: chain.reason } : {}),
          ...(chain.changeSetId ? { changeSetId: chain.changeSetId } : {}),
          ...(chain.revision && chain.revision.revisionId ? { revisionId: chain.revision.revisionId } : {}),
        };
      } catch (error) {
        chainPreview = { ok: false, registered: false, reason: (error && error.code) || 'chain_preview_failed' };
      }
      return {
        ok: true,
        chainPreview,
        plan: boundPlan,
      };
    } catch (error) {
      return { ok: false, error: 'artifact_binding_failed', message: error.message };
    }
  }
  if (op === 'run') {
    let toolId = args && args.toolId;
    let params = (args && args.params) || {};
    // 补刃：plan 链步骤的上游输入 lineage（resolvePlanStepInputLineage 解析，
    // 非 plan 链恒 null → 四执行点回退既有 ctx 透传行为）。
    let planStepInputLineage = null;
    if (args && args.workflowPlan && args.stepId) {
      const { projectWorkflowPlan, runToolJobs } = require('../domain/agent-workflow');
      const scopedPlan = sanitizeWorkflowPlanJobRefs(args.workflowPlan, ctx, userId);
      const jobs = runToolJobs(scopedPlan, (id) => {
        const job = dbMod.getToolJob(id);
        return toolJobMatchesTrustedContext(job, ctx, userId) ? job : null;
      });
      const projected = projectWorkflowPlan(scopedPlan, jobs);
      const step = projected.steps.find((item) => item.id === args.stepId);
      if (!step) return { ok: false, error: 'workflow_step_not_found' };
      if (!projected.readyStepIds.includes(step.id) || step.status !== 'ready') {
        return { ok: false, error: 'workflow_step_not_ready', stepId: step.id, status: step.status };
      }
      toolId = step.toolId;
      params = { ...step.inputs, ...params };
      planStepInputLineage = resolvePlanStepInputLineage(scopedPlan, args.stepId, trustedProjectId(ctx));
    }
    if (!toolId) return { error: 'missing_toolId', message: 'op=run 需要 toolId' };

    // BLOCK-138 §9 方向 1（F1）：plan 链（op='run' + workflowPlan+stepId）步骤执行完成后，
    // 把该步 job 产物经既有 changeset 管线注册为 pending ChangeSet+preview revisions
    // （幂等、绝不自动 adopt），使下游血缘边可解析。注册失败不阻断已完成的执行结果
    // （fail-closed 附加：chainPreview 如实透出原因，系统行为回退为既有无边状态）。
    const isPlanStepRun = Boolean(args && args.workflowPlan && args.stepId);
    const registerChainPreviewAfterRun = (executed) => {
      if (!isPlanStepRun || !executed || executed.ok !== true
          || !executed.toolJobId || executed.needApproval === true) {
        return executed;
      }
      try {
        const chain = ensureChainRevisions({
          projectId: trustedProjectId(ctx),
          toolJobId: executed.toolJobId,
        }, {
          repository: createResultStudioRepository(dbMod.getDatabase()),
          getToolJob: (id) => dbMod.getToolJob(id),
          getProject: (id) => dbMod.getProject(id),
          listProjectToolJobs: (id) => dbMod.listProjectToolJobsForWorkflow(id),
        });
        return {
          ...executed,
          chainPreview: {
            ok: chain.ok === true,
            registered: chain.registered === true,
            idempotent: chain.idempotent === true,
            ...(chain.reason ? { reason: chain.reason } : {}),
            ...(chain.changeSetId ? { changeSetId: chain.changeSetId } : {}),
          },
        };
      } catch (error) {
        return {
          ...executed,
          chainPreview: { ok: false, registered: false, reason: (error && error.code) || 'chain_preview_failed' },
        };
      }
    };

    // An ACK token is a capability for one exact heavy-operation request. It
    // must be checked before target-tool validation or any execution policy so
    // a caller cannot retarget it into a different (including non-heavy) tool.
    let approvalContinuationJob = null;
    if (args && args.ackToken) {
      const scopedJob = dbMod.getToolJobByAckToken(args.ackToken, {
        userId,
        projectId: trustedProjectId(ctx),
        conversationId: trustedConversationId(ctx),
      });
      const persistedToolId = scopedJob && (scopedJob.tool_id || scopedJob.toolId);
      const capabilityMatches = scopedJob
        && heavyToolIds().has(persistedToolId)
        && persistedToolId === toolId
        && (!scopedJob.ack_expires_at || Number(scopedJob.ack_expires_at) > Date.now())
        && sameJsonValue(scopedJob.params || {}, params);
      if (!capabilityMatches) {
        return { ok: false, error: 'approval_invalid', message: '确认 token 无效或已过期', toolId };
      }
      approvalContinuationJob = scopedJob;
    }

    // 注册表是唯一工具事实源。先拒绝不存在的工具，避免旧步骤 ID 在确认阶段
    // 提前生成永远无法执行的 tool_job。
    const registeredTools = await _getRegistry().listTools();
    const registeredTool = registeredTools.find((tool) => tool.name === toolId);
    if (!registeredTool) {
      return { ok: false, error: 'unknown_tool', message: `未知工具: ${toolId}`, toolId };
    }
    const requiredFileInputs = (registeredTool._inputs || []).filter(
      (input) => input && input.type === 'file' && input.required !== false
    );
    const missingFileInputs = requiredFileInputs
      .map((input) => input.id)
      .filter((id) => {
        const value = params && params[id];
        if (typeof value !== 'string' || !value.trim()) return true;
        try { return !require('fs').statSync(value).isFile(); } catch { return true; }
      });
    if (missingFileInputs.length > 0) {
      return {
        ok: false,
        error: 'missing_required_file_inputs',
        toolId,
        missing: missingFileInputs,
        message: `缺少必需输入文件: ${missingFileInputs.join(', ')}`,
      };
    }

    // HRT-3 scientific task path: a scientificTaskRef is a strict gate, not
    // metadata decoration. It must resolve to a confirmed, same-project,
    // unbound task whose selected tool and final params still match.
    let scientificTask = null;
    if (args.scientificTaskRef) {
      const ref = args.scientificTaskRef;
      scientificTask = dbMod.getScientificTaskSpec(ref.taskId, Number(ref.version || 1));
      // BLOCK-83 D3：执行确认经领域钩子注册表（核心零注册 = 直通）。
      const gate = runTaskConfirmationHooks({ persistedTask: scientificTask, projectId: trustedProjectId(ctx), toolId, params });
      if (!gate.ok) return gate;
      const taskConversationId = scientificTask && (scientificTask.conversation_id || scientificTask.conversationId || null);
      if (taskConversationId !== trustedConversationId(ctx)) {
        return { ok: false, error: 'scientific_task_conversation_mismatch', message: 'ScientificTask 必须在其确认的会话中执行。' };
      }
      const executed = registerChainPreviewAfterRun(await _executeRunTool(toolId, params, userId, null, trustedProjectId(ctx), {
        taskId: ref.taskId,
        version: Number(ref.version || 1),
      }, {
        conversationId: trustedConversationId(ctx),
        resultStudioInputLineage: planStepInputLineage || (ctx && ctx.resultStudioInputLineage) || null,
      }));
      return { ...executed, scientificTaskRef: { taskId: ref.taskId, version: Number(ref.version || 1) } };
    }

    // BLOCK-57 UI-290：会话级执行目标（composer 选择器）统一注入——位于
    // scientific 严格门之后（其 params 必须与已确认任务逐字匹配，不注入）、
    // heavy/非 heavy 执行之前（ack 创建与续跑两侧同 ctx 注入，确定性一致，
    // sameJsonValue 校验不受影响）。未知目标 fail-closed 丢弃（回退本机）。
    params = await withSessionExecutionTarget(params, ctx, async (id) => {
      try {
        return Boolean(await dbMod.getAsyncDatabase().prepare('SELECT id FROM execution_targets WHERE id=?').get(id));
      } catch {
        return false;
      }
    });

    // Full access is an explicit delegation boundary. Local, reproducible
    // scientific computation can run without a second UI confirmation; its
    // ToolResult/Job/Artifact facts remain fully audited. The legacy approval
    // path stays available for callers that do not carry this delegation.
    if (heavyToolIds().has(toolId)) {
      if (shouldAutoExecuteLocalAnalysis(ctx) && !args.ackToken) {
        const executed = registerChainPreviewAfterRun(await runToolExecutor(ctx)(toolId, params, userId, null, trustedProjectId(ctx), null, {
          conversationId: trustedConversationId(ctx),
          resultStudioInputLineage: planStepInputLineage || (ctx && ctx.resultStudioInputLineage) || null,
        }));
        return {
          ...executed,
          automationDecision: {
            mode: 'full',
            decision: 'auto_execute',
            reason: 'local_reproducible_analysis',
          },
        };
      }
      // 已带 ackToken 且 ackStatus='approved' → 续跑（第二轮调用）
      if (args.ackToken) {
        const job = approvalContinuationJob;
        if (job && job.ack_status === 'approved') {
          return registerChainPreviewAfterRun(await _executeRunTool(toolId, params, userId, args.ackToken, trustedProjectId(ctx), null, {
            conversationId: trustedConversationId(ctx),
            resultStudioInputLineage: planStepInputLineage || (ctx && ctx.resultStudioInputLineage) || null,
          }));
        }
        if (job && job.ack_status === 'rejected') {
          return { ok: false, error: 'user_rejected', message: '用户取消了该重操作', toolId };
        }
        return { ok: false, error: 'approval_invalid', message: '确认 token 无效或已过期', toolId };
      }
      // 首次跑：建 tool_jobs 待批准记录 + 返回 needApproval
      const ackToken = 'ack_' + require('uuid').v4().slice(0, 12);
      const expiresAt = Date.now() + APPROVAL_TIMEOUT_MS;
      const job = dbMod.createToolJob({
        toolId,
        userId,
        projectId: trustedProjectId(ctx),
        conversationId: trustedConversationId(ctx),
        params,
        status: 'pending',
        name: `${toolId} 待确认`,
      });
      if (!job || !job.id) {
        return { ok: false, error: 'tool_job_create_failed', message: '无法建立可审计的工具任务。', toolId };
      }
      dbMod.setToolJobApproval(job.id, ackToken, expiresAt);
      return {
        ok: true,
        needApproval: true,
        ackToken,
        toolJobId: job && job.id,
        toolId,
        params,
        message: `重操作 ${toolId} 需用户确认。请在前端确认卡点"开始"后重调 run_tool(op=run, ackToken=${ackToken})。${Math.round(APPROVAL_TIMEOUT_MS / 1000)} 秒内未确认将自动取消。`,
      };
    }

    // 非重操作：直接跑（原逻辑）
    return registerChainPreviewAfterRun(await _executeRunTool(toolId, params, userId, null, trustedProjectId(ctx), null, {
      conversationId: trustedConversationId(ctx),
      resultStudioInputLineage: planStepInputLineage || (ctx && ctx.resultStudioInputLineage) || null,
    }));
  }
  if (op === 'status') {
    // Phase 6: project workflow plan status from real tool jobs in DB.
    // Does NOT auto-execute anything.
    const plan = args && args.workflowPlan;
    if (!plan) return { ok: false, error: 'missing_workflow_plan', message: 'op=status 需要 workflowPlan' };
    try {
      const { projectWorkflowPlan, runToolJobs } = require('../domain/agent-workflow');
      const { summarizeWorkflow } = require('../domain/orchestration-query');
      const scopedPlan = sanitizeWorkflowPlanJobRefs(plan, ctx, userId);
      const jobs = runToolJobs(scopedPlan, (id) => {
        const job = dbMod.getToolJob(id);
        return toolJobMatchesTrustedContext(job, ctx, userId) ? job : null;
      });
      // BLOCK-163 W3 P2（ORC-4）— 恢复投影走编排查询门面（单源）
      const projected = summarizeWorkflow(projectWorkflowPlan, scopedPlan, jobs);
      return {
        ok: true,
        plan: projected,
        stepCount: projected.steps.length,
        completedCount: projected.steps.filter((s) => s.status === 'complete').length,
        terminal: projected.terminal,
        recoverable: projected.recoverable,
        readyStepIds: projected.readyStepIds,
        resumeFromStepId: projected.resumeFromStepId,
        nextActions: projected.nextActions,
        jobs: jobs.map((j) => ({
          id: j.id,
          toolId: j.tool_id,
          status: j.status,
          stepId: j._stepId,
          harnessState: j.harnessState || null,
        })),
      };
    } catch (error) {
      return { ok: false, error: 'status_projection_failed', message: error.message };
    }
  }
  if (op === 'next') {
    // Phase 6: return next runnable steps for the workflow plan.
    // Uses real DB jobs; does NOT auto-execute.
    const plan = args && args.workflowPlan;
    if (!plan) return { ok: false, error: 'missing_workflow_plan', message: 'op=next 需要 workflowPlan' };
    try {
      const { projectWorkflowPlan, runToolJobs } = require('../domain/agent-workflow');
      const { summarizeWorkflow } = require('../domain/orchestration-query');
      const scopedPlan = sanitizeWorkflowPlanJobRefs(plan, ctx, userId);
      const jobs = runToolJobs(scopedPlan, (id) => {
        const job = dbMod.getToolJob(id);
        return toolJobMatchesTrustedContext(job, ctx, userId) ? job : null;
      });
      const projected = summarizeWorkflow(projectWorkflowPlan, scopedPlan, jobs);
      const next = projected.readyStepIds
        .filter((stepId) => {
          const step = projected.steps.find((s) => s.id === stepId);
          return step && (step.status === 'waiting_for_dependency' || step.status === 'ready') && step.toolId;
        })
        .map((stepId) => {
          const step = projected.steps.find((s) => s.id === stepId);
          const job = jobs.find((j) => j._stepId === stepId) || null;
          return {
            stepId,
            toolId: step.toolId,
            toolCandidates: step.toolCandidates,
            inputs: step.inputs,
            dependencies: step.dependsOn,
            blockedReason: step.blockedReason,
            harnessState: job ? (job.harnessState || null) : null,
            toolJobId: step.toolJobId,
            status: step.status,
          };
        });
      return {
        ok: true,
        nextSteps: next,
        planStatus: projected.status,
        terminal: projected.terminal,
        recoverable: projected.recoverable,
        resumeFromStepId: projected.resumeFromStepId,
        nextActions: projected.nextActions,
      };
    } catch (error) {
      return { ok: false, error: 'next_steps_failed', message: error.message };
    }
  }
  return { error: 'unknown_op', message: 'op 只能是 list、plan、bind_artifact、run、status 或 next' };
}

// 实际执行 callTool（重操作确认通过后 + 非重操作都走这里）
async function _executeRunTool(toolId, params, userId, ackToken, projectId, scientificTaskRef = null, executionOptions = {}) {
  let scientificJob = null;
  try {
    const conversationId = executionOptions && Object.prototype.hasOwnProperty.call(executionOptions, 'conversationId')
      ? executionOptions.conversationId || null
      : null;
    const approvedJob = ackToken
      ? dbMod.getToolJobByAckToken(ackToken, { userId, projectId: projectId || null, conversationId })
      : null;
    if (scientificTaskRef) {
      scientificJob = dbMod.createToolJob({
        toolId,
        userId,
        params,
        status: 'pending',
        name: `${toolId} scientific task`,
        projectId,
        conversationId,
      });
      dbMod.bindScientificTaskToolJob({ taskId: scientificTaskRef.taskId, version: scientificTaskRef.version, toolJobId: scientificJob.id });
    }
    const result = await _getRegistry().callTool(toolId, params, {
      userId,
      projectId,
      conversationId,
      toolJobId: (scientificJob && scientificJob.id) || (approvedJob && approvedJob.id),
      resultStudioInputLineage: executionOptions && executionOptions.resultStudioInputLineage || null,
    });
    const text = result.content && result.content[0] && result.content[0].text;
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { /* 非 JSON 文本保持 null */ }
    if (result.isError) {
      return {
        ok: false,
        error: 'tool_failed',
        message: text,
        toolId,
        ...(parsed && typeof parsed === 'object' ? { result: parsed } : {}),
        ...(result.toolJobId ? { toolJobId: result.toolJobId } : {}),
      };
    }
    // 透传 callTool 返回的 toolJobId（tool_jobs 表的真实 id，tj_xxx），
    // 供 agent 调 read_image / plan(update_step, toolJobId) 使用；结果面板由前端
    // 根据成功的 run_tool 事件确定性打开，不再依赖模型调用页面动作。
    // 注意：toolJobId 是 db.createToolJob 生成的 tj_xxx，不是 summary.jobDir 里的 mcp_xxx。
    return {
      ok: true,
      toolId,
      result: parsed || text,
      ...(result.toolJobId ? { toolJobId: result.toolJobId } : {}),
      ...(ackToken ? { ackToken } : {}),
    };
  } catch (e) {
    if (scientificJob?.id) {
      try { dbMod.updateToolJob(scientificJob.id, { status: 'failed', error: e.message, completedAt: Date.now() }); } catch (markErr) { logger.error('[learning] updateToolJob failed status write failed', { jobId: scientificJob.id, error: markErr && markErr.message }); }
    }
    return { ok: false, error: 'run_exception', message: e.message, toolId };
  }
}

/**
 * Agent tools — server-side dispatcher for LLM tool calls.
 * Each tool is user-scoped (uses req.user.id implicitly via wrapper).
 */

module.exports = {
  tool_run_tool,
  shouldAutoExecuteLocalAnalysis,
  tool_generate_methods,
  tool_suggest_next_steps,
  tool_verify_understanding,
  tool_suggest_review,
  tool_record_learning_signal,
};

// BLOCK-150 ⑤ — 治理审计面：死链守卫测试（agent-approval.test.mjs）据其校验
// 白名单成员真实性；非执行 API，勿在工具链消费。BLOCK-234 S5 起为包策略快照。
Object.defineProperty(module.exports, 'HEAVY_TOOLS', {
  enumerable: true,
  get: () => heavyToolIds(),
});
