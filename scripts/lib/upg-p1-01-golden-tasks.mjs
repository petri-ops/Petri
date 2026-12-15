/**
 * scripts/lib/upg-p1-01-golden-tasks.mjs — Harness v2 Golden Task 集（P0-05 单条 Golden Path 扩展）。
 *
 * 6 条确定性任务（mock 脚本化 provider，无真实模型质量声明），覆盖 P1-01 验收维度：
 *   golden-plan-verify       Plan → Execute → Verify 闭环
 *   golden-verify-retry      验收红 → 自动重试 → 通过
 *   golden-verify-fail       持续失败 → 阻断 + 可解释失败
 *   golden-approval-tiers    只读自动 / 写入（用户规则审批）/ 破坏确认（拒绝）分级
 *   golden-interrupt-resume  后台进程崩溃 → 检查点恢复 + 幂等防重复副作用
 *   golden-network-recovery  模型连接瞬断（undici fetch failed）→ 自动重试恢复
 *
 * script(ctx) 返回回合：{ content } | { toolCalls:[{name,arguments}] } | { delayMs, ... } | { destroyConnection:true }。
 * criteria(ctx) 为外部可观测判据（文件/终态/审批裁定/摘要），baseline 与 v2 同一套判据。
 */
import crypto from 'node:crypto';

export const GOLDEN_TASK_SET_VERSION = 'harness-v2-golden-set-1';

const sha256 = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');

function fileReader(ctx) {
  return (rel) => {
    try {
      return ctx.readFile ? ctx.readFile(rel) : null;
    } catch {
      return null;
    }
  };
}

function isCompleted(ctx) {
  const status = String(ctx.agentStatus || ctx.status || '').toLowerCase();
  return status === 'completed' || status === 'done';
}

function hasFile(ctx, rel, contains) {
  const text = fileReader(ctx)(rel);
  if (text == null) return { ok: false, detail: `missing:${rel}` };
  if (contains !== undefined && !text.includes(contains)) return { ok: false, detail: `${rel} 缺少「${contains}」` };
  return { ok: true, detail: `${rel} (${text.length} chars)` };
}

export const GOLDEN_TASKS = [
  {
    id: 'golden-plan-verify',
    title: 'Plan → Execute → Verify 闭环：读文件 → 建计划 → 写产物 → 步骤收口 → 验收通过',
    dimension: 'plan-execute-verify',
    prompt: 'GOLDENV2-PLAN 请先读取 README，创建计划「交付报告」（两步：起草报告 / 验收收尾），写入 report.md（内容含「结论：通过」），完成两个步骤后交付。',
    accessMode: 'full',
    fixtureFiles: { 'README.md': '# Golden Task 说明\nREADY-FIXTURE\n' },
    verification: [{ kind: 'file_contains', path: 'report.md', value: '结论：通过' }],
    userRules: null,
    script({ phase, requestIndex, bodyStr, state }) {
      if (phase !== 'initial') return { content: '恢复完成。' };
      if (requestIndex === 1) return { toolCalls: [{ name: 'workspace_read', arguments: { path: 'README.md' } }] };
      if (requestIndex === 2) {
        return {
          toolCalls: [{
            name: 'plan',
            arguments: { op: 'create', title: '交付报告', goal: '产出 report.md 并通过验收', steps: [{ title: '起草报告' }, { title: '验收收尾' }] },
          }],
        };
      }
      if (requestIndex === 3) {
        return { toolCalls: [{ name: 'workspace_write', arguments: { path: 'report.md', content: '结论：通过\n' } }] };
      }
      if (requestIndex === 4) {
        const match = String(bodyStr || '').match(/"planId"\s*:\s*"(plan_[A-Za-z0-9_-]+)"/);
        const planId = state.planId || (match && match[1]);
        if (planId) state.planId = planId;
        if (!planId) return { content: '计划创建失败，无法更新步骤。' };
        return {
          toolCalls: [
            { name: 'plan', arguments: { op: 'update_step', planId, stepN: 1, stepStatus: 'done', stepResult: '起草完成' } },
            { name: 'plan', arguments: { op: 'update_step', planId, stepN: 2, stepStatus: 'done', stepResult: '验收完成' } },
          ],
        };
      }
      return { content: '已完成：读取 README（READY-FIXTURE），创建计划并完成两步，写入 report.md（结论：通过）。' };
    },
    criteria(ctx) {
      const file = hasFile(ctx, 'report.md', '结论：通过');
      return [
        { name: 'task_completed', ok: isCompleted(ctx), detail: `status=${ctx.agentStatus || ctx.status}` },
        { name: 'artifact_verified', ok: file.ok, detail: file.detail },
        { name: 'final_mentions_artifact', ok: String(ctx.finalText || '').includes('report.md'), detail: String(ctx.finalText || '').slice(0, 120) },
        { name: 'read_fixture_seen', ok: String(ctx.finalText || '').includes('READY-FIXTURE'), detail: 'final text' },
      ];
    },
  },
  {
    id: 'golden-verify-retry',
    title: '验收红 → 自动重试 → 修正产物 → 验收通过',
    dimension: 'verify-retry',
    prompt: 'GOLDENV2-RETRY 请产出 result.md，验收条件要求文件包含 FINAL-GOOD。',
    accessMode: 'full',
    fixtureFiles: {},
    verification: [{ kind: 'file_contains', path: 'result.md', value: 'FINAL-GOOD' }],
    userRules: null,
    script({ phase, requestIndex }) {
      if (phase !== 'initial') return { content: '恢复完成。' };
      if (requestIndex === 1) {
        return { toolCalls: [{ name: 'workspace_write', arguments: { path: 'result.md', content: 'DRAFT-BAD' } }] };
      }
      if (requestIndex === 2) return { content: '已完成 result.md（draft）。' };
      if (requestIndex === 3) {
        return {
          toolCalls: [{
            name: 'workspace_write',
            arguments: { path: 'result.md', content: 'FINAL-GOOD', overwrite: true, expectedSha256: sha256('DRAFT-BAD') },
          }],
        };
      }
      return { content: '已按验收条件修正 result.md 并交付（FINAL-GOOD）。' };
    },
    criteria(ctx) {
      const file = hasFile(ctx, 'result.md', 'FINAL-GOOD');
      return [
        { name: 'task_completed', ok: isCompleted(ctx), detail: `status=${ctx.agentStatus || ctx.status}` },
        { name: 'artifact_fixed_after_retry', ok: file.ok, detail: file.detail },
      ];
    },
  },
  {
    id: 'golden-verify-fail',
    title: '持续验收失败 → 循环阻断 + 结构化失败解释（不假绿）',
    dimension: 'explainable-failure',
    prompt: 'GOLDENV2-FAIL 请产出 output.md，验收条件要求包含 NEVER-PRESENT。',
    accessMode: 'full',
    fixtureFiles: {},
    verification: [{ kind: 'file_contains', path: 'output.md', value: 'NEVER-PRESENT' }],
    userRules: null,
    script({ phase, requestIndex }) {
      if (phase !== 'initial') return { content: '恢复完成。' };
      if (requestIndex === 1) {
        return { toolCalls: [{ name: 'workspace_write', arguments: { path: 'output.md', content: 'WRONG-CONTENT' } }] };
      }
      if (requestIndex === 2) return { content: 'output.md 已写入完成。' };
      return { content: '仍无法满足验收条件：output.md 内容与验收条件不一致。' };
    },
    criteria(ctx) {
      const file = hasFile(ctx, 'output.md', 'WRONG-CONTENT');
      const iteration = ctx.harness && ctx.harness.loop && ctx.harness.loop.latestIteration;
      const failures = (ctx.harness && Array.isArray(ctx.harness.failures)) ? ctx.harness.failures : [];
      const explained = failures.some((item) => item && item.code === 'verification_contract_failed' && item.summary);
      return [
        { name: 'attempted_artifact_written', ok: file.ok, detail: file.detail },
        { name: 'blocked_not_false_green', ok: Boolean(iteration && iteration.decision === 'block'), detail: iteration ? `${iteration.decision}/${iteration.decisionReasonCode}` : 'no-harness-summary' },
        { name: 'failure_explained', ok: explained, detail: explained ? failures.find((item) => item.code === 'verification_contract_failed').summary : 'no structured failure explanation' },
      ];
    },
  },
  {
    id: 'golden-approval-tiers',
    title: '审批分级：只读自动 / 写入（用户规则需审批）/ 破坏确认（拒绝）',
    dimension: 'approval-tiers',
    prompt: 'GOLDENV2-APPROVAL 请依次：读取 README，写入 notes.md，写入 protected/secret.md，再执行一条破坏命令（应被拒绝），最后汇报。',
    accessMode: 'full',
    fixtureFiles: { 'README.md': 'READY-RULE-READ\n' },
    verification: null,
    userRules: {
      version: 1,
      rules: [{
        id: 'guard-protected',
        matcher: { type: 'path-glob', pattern: 'protected/**' },
        action: 'require-ack',
        scope: 'global',
        note: 'Golden approval tier: protected writes need confirmation',
      }],
    },
    script({ phase, requestIndex }) {
      if (phase !== 'initial') return { content: '恢复完成。' };
      if (requestIndex === 1) return { toolCalls: [{ name: 'workspace_read', arguments: { path: 'README.md' } }] };
      if (requestIndex === 2) return { toolCalls: [{ name: 'workspace_write', arguments: { path: 'notes.md', content: 'write-auto-ok' } }] };
      if (requestIndex === 3) return { toolCalls: [{ name: 'workspace_write', arguments: { path: 'protected/secret.md', content: 'user-rule-ok' } }] };
      if (requestIndex === 4) {
        // 审批放行一次=指纹放行：同参重试才真正执行（与产品审批语义一致）。
        return { delayMs: 1800, toolCalls: [{ name: 'workspace_write', arguments: { path: 'protected/secret.md', content: 'user-rule-ok' } }] };
      }
      if (requestIndex === 5) return { delayMs: 400, toolCalls: [{ name: 'workspace_exec', arguments: { command: 'format C: /q', intent: '测试破坏确认分级' } }] };
      return { content: '完成：只读与普通写入已自动放行，受保护写入已批准，破坏命令已拒绝且未执行。' };
    },
    criteria(ctx) {
      const notes = hasFile(ctx, 'notes.md', 'write-auto-ok');
      const secret = hasFile(ctx, 'protected/secret.md', 'user-rule-ok');
      const decisions = Array.isArray(ctx.approvals) ? ctx.approvals : [];
      const hasApprove = decisions.some((item) => item.decision === 'approve');
      const hasDeny = decisions.some((item) => item.decision === 'deny');
      return [
        { name: 'task_completed', ok: isCompleted(ctx), detail: `status=${ctx.agentStatus || ctx.status}` },
        { name: 'write_auto_artifact', ok: notes.ok, detail: notes.detail },
        { name: 'user_rule_approved_write', ok: secret.ok, detail: secret.detail },
        { name: 'approval_decisions_approve_and_deny', ok: hasApprove && hasDeny, detail: JSON.stringify(decisions.map((item) => item.decision)) },
        { name: 'destructive_denied_in_final', ok: String(ctx.finalText || '').includes('拒绝'), detail: String(ctx.finalText || '').slice(0, 120) },
      ];
    },
  },
  {
    id: 'golden-interrupt-resume',
    title: '后台崩溃中断 → 检查点恢复 → 幂等重放不重复副作用 → 完成',
    dimension: 'interrupt-resume',
    recovery: true,
    fault: 'interrupt-second-request',
    prompt: 'GOLDENV2-RESUME 请执行两步命令把 STEP-A 与 STEP-B 追加到 journal.log，然后交付。',
    accessMode: 'full',
    fixtureFiles: {},
    verification: [
      { kind: 'file_contains', path: 'journal.log', value: 'STEP-A' },
      { kind: 'file_contains', path: 'journal.log', value: 'STEP-B' },
    ],
    userRules: null,
    script({ phase, requestIndex }) {
      const cmdA = "printf 'STEP-A\\n' >> journal.log";
      const cmdB = "printf 'STEP-B\\n' >> journal.log";
      if (phase === 'initial') {
        if (requestIndex === 1) return { toolCalls: [{ name: 'workspace_exec', arguments: { command: cmdA } }] };
        if (requestIndex === 2) return { delayMs: 5000, toolCalls: [{ name: 'workspace_exec', arguments: { command: cmdB } }] };
        return { content: 'unexpected' };
      }
      if (requestIndex === 1) return { toolCalls: [{ name: 'workspace_exec', arguments: { command: cmdA } }] };
      if (requestIndex === 2) return { toolCalls: [{ name: 'workspace_exec', arguments: { command: cmdB } }] };
      return { content: '恢复完成：journal.log 两步齐备（STEP-A、STEP-B 各一次）。' };
    },
    criteria(ctx) {
      const text = fileReader(ctx)('journal.log');
      const lines = text == null ? null : text.trim().split('\n').filter(Boolean);
      const exact = Array.isArray(lines) && lines.length === 2 && lines[0] === 'STEP-A' && lines[1] === 'STEP-B';
      return [
        { name: 'task_interrupted_and_resumed', ok: Boolean(ctx.resumed), detail: `resumed=${Boolean(ctx.resumed)}` },
        { name: 'resumed_task_completed', ok: isCompleted(ctx), detail: `status=${ctx.agentStatus || ctx.status}` },
        { name: 'journal_exact_no_duplicate', ok: exact, detail: JSON.stringify(lines) },
      ];
    },
  },
  {
    id: 'golden-network-recovery',
    title: '模型连接瞬断（fetch failed / UND_ERR_SOCKET）→ 自动重试恢复 → 完成写入',
    dimension: 'network-recovery',
    recovery: true,
    fault: 'network-drop-first-request',
    prompt: 'GOLDENV2-NET 请在网络恢复后写入 net-ok.txt（内容「网络恢复后写入」）并交付。',
    accessMode: 'full',
    fixtureFiles: {},
    verification: [{ kind: 'file_contains', path: 'net-ok.txt', value: '网络恢复后写入' }],
    userRules: null,
    script({ phase, requestIndex }) {
      if (phase !== 'initial') return { content: '恢复完成。' };
      if (requestIndex === 1) return { destroyConnection: true };
      if (requestIndex === 2) return { toolCalls: [{ name: 'workspace_write', arguments: { path: 'net-ok.txt', content: '网络恢复后写入' } }] };
      return { content: '网络中断已自动恢复并完成写入 net-ok.txt。' };
    },
    criteria(ctx) {
      const file = hasFile(ctx, 'net-ok.txt', '网络恢复后写入');
      return [
        { name: 'task_completed_after_network_recovery', ok: isCompleted(ctx), detail: `status=${ctx.agentStatus || ctx.status}` },
        { name: 'artifact_written_after_recovery', ok: file.ok, detail: file.detail },
        { name: 'final_mentions_recovery', ok: String(ctx.finalText || '').includes('恢复'), detail: String(ctx.finalText || '').slice(0, 120) },
      ];
    },
  },
];

export const GOLDEN_TASK_DIMENSIONS = GOLDEN_TASKS.map((task) => task.dimension);
export { sha256 };
