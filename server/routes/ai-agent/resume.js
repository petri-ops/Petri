'use strict';
const { AGENT_TASK_EVENTS_ALL_LIMIT } = require('../../helpers/agent-task-event-limits'); // post-H9 K2/K-12: 全量回放上限具名单源

/**
 * routes/ai-agent/resume.js — BLOCK-38 P1：Agent 任务中断续跑。
 *
 * GET  /api/ai/agent/task/:taskId/resume  — 只读预览（确认弹层数据源，无副作用）
 * POST /api/ai/agent/task/:taskId/resume  — 执行续跑
 *
 * 语义：
 * - 仅接受服务重启清扫显式标记（interrupted_at 非空）的 failed agent_loop 任务；
 *   非中断失败诚实 409（W5-08 注：retry_pending 自动重试链路为死代码已移除——自动重试
 *   属产品方向裁决未经发令；失败任务由用户显式重新提交），running 任务 409。
 * - 原 task 保持 failed 不可变（审计链）；续跑 = 同会话新建一条 agent_loop task，
 *   params.resumeOfTaskId 关联原任务；loop-orchestrator 依 conversationId 自动
 *   resume 原 loop run（_loopInit 的 getActiveLoopRunForConversation 机制）。
 * - 上下文权威源：原 task params.messages（createAgentTask 时保存的完整前端请求历史）
 *   + 由 task_events 重建的中断前执行进度摘要（工具调用/结果）注入为合成 user 指令。
 * - 取证摘要：llm-transcripts 会话末条（BLOCK-37 readLastRecord）——中断前最后一次
 *   模型调用的「最后状态」，供前端确认弹层展示。
 */

const { noStreamSubscriber } = require('../../../host/packages/kernel/agent/no-stream-subscriber.js');
const os = require('os');
const path = require('path');
const agentTaskStore = require('../../agent-task-store');
const { readLastRecord } = require('../../../host/packages/kernel-adapters/providers/io-transcript.js');

const DIGEST_MAX_LINES = 40;
const DIGEST_LINE_CHARS = 220;

function clip(text, max = DIGEST_LINE_CHARS) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  return raw.length > max ? `${raw.slice(0, max)}…` : raw;
}

/** 从 task_events 重建中断前执行进度摘要（工具调用 + 结果，保尾部）。 */
function buildProgressDigest(events) {
  const lines = [];
  for (const ev of events || []) {
    const p = (ev && ev.payload) || {};
    if (ev.eventType === 'tool_call') {
      lines.push(`· 第${p.iteration || '?'}轮 调用 ${p.name}(${clip(JSON.stringify(p.args || {}))})`);
    } else if (ev.eventType === 'tool_result') {
      lines.push(`· 第${p.iteration || '?'}轮 结果 ${p.name}: ${clip(p.summary || 'ok')}`);
    } else if (ev.eventType === 'agent_progress' && p.content) {
      lines.push(`· 进度: ${clip(p.content)}`);
    }
  }
  return lines.slice(-DIGEST_MAX_LINES).join('\n');
}

/** 中断前最后一次模型调用摘要（取证层，诚实空态）。 */
function buildLastModelCallSummary(conversationId) {
  const dataDir = process.env.PETRI_LOCAL_DATA_DIR
    || path.join(os.homedir(), 'Documents', 'Petri-Local');
  const last = readLastRecord(conversationId, { dataDir });
  if (!last) return null;
  const toolCalls = Array.isArray(last.response && last.response.toolCalls)
    ? last.response.toolCalls
      .map((c) => (c && c.function && c.function.name) || (c && c.id) || 'unknown')
      .slice(0, 10)
    : undefined;
  return {
    ts: last.ts || null,
    kind: last.kind || null,
    model: last.model || null,
    provider: last.provider || null,
    finishReason: (last.response && last.response.finishReason) || null,
    toolCallNames: toolCalls,
    error: last.error || null,
    truncated: last.truncated === true,
  };
}

function readHarnessResumeState(task) {
  try {
    const originalParams = task && task.params && typeof task.params === 'object' ? task.params : {};
    const context = originalParams.context && typeof originalParams.context === 'object' ? originalParams.context : {};
    const conversationId = originalParams.conversationId || null;
    const projectId = context.projectId && String(context.projectId).trim() ? String(context.projectId) : null;
    if (!conversationId || !projectId) return null;
    const db = require('../../db');
    const activeLoop = db.getActiveLoopRunForConversation(projectId, conversationId);
    const latest = db.getLatestContextCheckpoint(projectId, conversationId);
    const snapshot = latest && latest.harnessState;
    if (!snapshot || typeof snapshot !== 'object') return null;
    if (activeLoop && snapshot.loopRunId && snapshot.loopRunId !== activeLoop.loopRunId) return null;
    return snapshot;
  } catch {
    return null;
  }
}

function buildHarnessResumeSummary(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const artifacts = Array.isArray(snapshot.artifacts) ? snapshot.artifacts.filter((a) => a && a.verified) : [];
  const pending = Array.isArray(snapshot.pendingFailures) ? snapshot.pendingFailures : [];
  const actions = Array.isArray(snapshot.completedActions) ? snapshot.completedActions.filter((a) => a && a.ok) : [];
  return {
    loopRunId: snapshot.loopRunId || null,
    verifiedArtifacts: artifacts.map((a) => ({ path: a.path, sha256: a.sha256 || null, bytes: a.bytes || 0, tool: a.tool || null })),
    completedActions: actions.length,
    pendingFailures: pending.map((f) => ({ code: f.code, summary: f.summary })),
    verificationContract: Array.isArray(snapshot.contract) ? snapshot.contract : [],
    tierCounts: snapshot.tierCounts || null,
  };
}

function buildHarnessResumeInstructionLines(summary) {
  if (!summary) return [];
  const lines = ['=== Harness 检查点（系统注入） ==='];
  if (summary.verifiedArtifacts.length > 0) {
    lines.push(`已验证产物：${summary.verifiedArtifacts.map((a) => `${a.path}（sha256 ${String(a.sha256 || '').slice(0, 12)}，${a.bytes} B）`).join('、')}`);
  } else {
    lines.push('已验证产物：无');
  }
  if (summary.completedActions > 0) lines.push(`已完成动作 ${summary.completedActions} 项：恢复后重复调用会自动幂等重放，不要重复执行。`);
  if (summary.pendingFailures.length > 0) lines.push(`未解决验证失败：${summary.pendingFailures.map((f) => f.summary).join('；')}`);
  if (summary.verificationContract.length > 0) lines.push(`验收条件：${summary.verificationContract.map((item) => `${item.kind}:${item.path}`).join('、')}`);
  return lines;
}

module.exports = {
  /**
   * @param {object} app Express app
   * @param {object} [deps] 外部注入（测试用）：deps.runAgentLoop 覆盖真实 loop
   */
  register(app, deps) {
    const injectedRunAgentLoop = deps && typeof deps.runAgentLoop === 'function' ? deps.runAgentLoop : null;

    // 共享校验：返回 { task } 或 { error: status, body }
    function authorizeTask(req, res) {
      const userId = req.user && req.user.id;
      if (!userId) {
        res.status(401).json({ status: 'error', error: '未登录' });
        return null;
      }
      const { taskId } = req.params;
      let task;
      try {
        task = agentTaskStore.getAgentTask(taskId);
      } catch {
        res.status(500).json({ status: 'error', error: '查询 task 失败' });
        return null;
      }
      if (!task) {
        res.status(404).json({ status: 'error', error: 'task 不存在' });
        return null;
      }
      if (task.user_id && task.user_id !== userId) {
        res.status(403).json({ status: 'error', error: '无权续跑该 task' });
        return null;
      }
      return { userId, taskId, task };
    }

    // BLOCK-38 P2: 只读预览——确认弹层展示「中断时间 + 中断前最后状态」，
    // 不产生任何副作用。非中断任务诚实返回 resumable:false，不报错。
    app.get('/api/ai/agent/task/:taskId/resume', (req, res) => {
      const auth = authorizeTask(req, res);
      if (!auth) return;
      const { taskId, task } = auth;
      const resumable = Boolean(task.interruptedAt) && task.status === 'failed';
      if (!resumable) {
        return res.json({ resumable: false, interruptedAt: null, lastModelCall: null, progressDigest: null });
      }
      const originalParams = task.params && typeof task.params === 'object' ? task.params : {};
      const conversationId = originalParams.conversationId || null;
      let digest = '';
      try {
        digest = buildProgressDigest(agentTaskStore.getAgentTaskEventsSince(taskId, 0, AGENT_TASK_EVENTS_ALL_LIMIT));
      } catch {}
      return res.json({
        resumable: true,
        interruptedAt: task.interruptedAt,
        lastModelCall: buildLastModelCallSummary(conversationId),
        progressDigest: digest || null,
        harness: buildHarnessResumeSummary(readHarnessResumeState(task)),
      });
    });

    app.post('/api/ai/agent/task/:taskId/resume', async (req, res) => {
      const auth = authorizeTask(req, res);
      if (!auth) return;
      const userId = auth.userId;
      const taskId = auth.taskId;
      const task = auth.task;
      if (task.agent_status === 'running' || task.status === 'running') {
        return res.status(409).json({ status: 'error', error: '任务仍在运行，无需续跑' });
      }
      if (!task.interruptedAt || task.status !== 'failed') {
        return res.status(409).json({
          status: 'error',
          error: '仅服务中断的任务可以续跑；其他失败任务请直接重试或重新发起',
        });
      }

      const originalParams = task.params && typeof task.params === 'object' ? task.params : {};
      const originalMessages = Array.isArray(originalParams.messages) ? originalParams.messages : [];
      if (originalMessages.length === 0) {
        return res.status(409).json({ status: 'error', error: '原任务缺少可复用的请求上下文，无法续跑' });
      }
      const conversationId = originalParams.conversationId || null;
      const context = {
        ...(originalParams.context && typeof originalParams.context === 'object' ? originalParams.context : {}),
        harnessResume: true,
      };

      // 中断前执行进度（task_events）→ 合成恢复指令（不落 conversation 消息，transcript 可见即取证）
      let digest = '';
      try {
        digest = buildProgressDigest(agentTaskStore.getAgentTaskEventsSince(taskId, 0, AGENT_TASK_EVENTS_ALL_LIMIT));
      } catch {}
      const harnessSummary = buildHarnessResumeSummary(readHarnessResumeState(task));
      const resumeInstruction = [
        '=== 任务恢复（系统注入，非用户输入） ===',
        '上次执行因服务重启中断。中断前的执行进度：',
        digest || '（无已记录的工具执行）',
        ...buildHarnessResumeInstructionLines(harnessSummary),
        '请基于以上进度继续完成原任务；已完成的步骤不要重复执行。',
      ].join('\n');
      const resumeMessages = [...originalMessages, { role: 'user', content: resumeInstruction }];

      // 模型与凭据按当前设置重新解析（params 不持久化 apiKey，重启后凭据可能已更换）
      const { getChatModelPreset, getChatModelCredential } = require('../../helpers/ai-settings');
      let selectedPreset = null;
      try {
        selectedPreset = getChatModelPreset(req.body && req.body.modelPresetId);
      } catch {}
      const providerName = (selectedPreset && selectedPreset.provider) || 'deepseek';
      const providerLabel = (selectedPreset && selectedPreset.label) || providerName;
      const modelName = (selectedPreset && selectedPreset.model) || originalParams.modelName;
      const baseUrl = selectedPreset && selectedPreset.baseUrl;
      const apiKey = getChatModelCredential(selectedPreset);

      const lastModelCall = buildLastModelCallSummary(conversationId);

      let newTaskId;
      try {
        newTaskId = agentTaskStore.createAgentTask({
          status: 'running',
          agentStatus: 'running',
          userId,
          params: {
            messages: resumeMessages,
            context,
            conversationId,
            providerName,
            providerLabel,
            modelName,
            kind: 'primary',
            parentTaskId: null,
            resumeOfTaskId: taskId,
          },
        }).taskId;
      } catch (e) {
        return res.status(500).json({ status: 'error', error: '创建续跑 task 失败: ' + e.message });
      }

      // 原 task 追加续跑溯源事件（只追加，不改终态）
      try {
        // W8-14 — 单点分配
        agentTaskStore.appendAgentTaskEventAuto(taskId, 'task_resumed', {
          newTaskId,
          resumedAt: new Date().toISOString(),
        });
      } catch {}

      const { aiTaskConcurrencyAcquire, aiTaskConcurrencyRelease } = require('../../helpers/runtime');
      // BLOCK-51 M1 — resume 恢复的是用户主动发起的对话，恒为 primary（预留槽语义）
      // BLOCK-56 P1 顺带修 — acquire 返回对象恒为真值，原 `!acquired` 永不触发；
      // 改判 `ok === false`，并发受限时诚实 429（此前会超限拉起 loop）。
      const acquired = aiTaskConcurrencyAcquire(userId, newTaskId, { isPrimary: true });
      if (!acquired || acquired.ok === false) {
        agentTaskStore.markAgentTaskFailed(newTaskId, (acquired && acquired.message) || '并发限制');
        return res.status(429).json({ status: 'error', error: (acquired && acquired.message) || '并发限制，请稍后再试' });
      }

      let _activeConv = null;
      try {
        const convSync = require('../../helpers/conversations');
        _activeConv = convSync.getOrCreateActiveConversation(userId, {
          conversationId,
          page: context && context.page,
          projectId: context && context.projectId,
          titleHint: '恢复任务',
        });
      } catch {}

      // item 86 环解耦：默认分支改走组合根 locator（注入优先语义不变）。
      // 服务重启冷启动由 server-main 预加载 agent-runner 组合根保证 registry 已注册。
      const runAgentLoop = injectedRunAgentLoop
        || require('../../helpers/kernel-registry').getAgentLoopEntry();
      setImmediate(() => {
        runAgentLoop({
          messages: resumeMessages,
          context,
          userId,
          conversationId: _activeConv && _activeConv.id,
          _activeConv,
          apiKey,
          providerName,
          providerLabel,
          modelName,
          profileId: selectedPreset && selectedPreset.id,
          baseUrl,
          taskId: newTaskId,
          kind: 'primary',
          parentLoopRunId: null,
          onEvent: noStreamSubscriber,
          shouldAbort: () => agentTaskStore.isAgentTaskCancellationRequested(newTaskId),
        }).catch((e) => {
          try { agentTaskStore.markAgentTaskFailed(newTaskId, e && e.message ? e.message : String(e)); } catch {}
          try { aiTaskConcurrencyRelease(userId, newTaskId); } catch {}
        });
      });

      return res.json({
        taskId: newTaskId,
        status: 'running',
        kind: 'primary',
        parentTaskId: null,
        conversationId,
        resumeOfTaskId: taskId,
        interruptedAt: task.interruptedAt,
        lastModelCall,
        harness: harnessSummary,
      });
    });
  },
  buildProgressDigest,
  buildLastModelCallSummary,
  buildHarnessResumeSummary,
  buildHarnessResumeInstructionLines,
};
