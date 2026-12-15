/**
 * test/upg-p1-01-harness-v2.test.mjs — UPG-P1-01 Harness v2 HK-01 门禁。
 *
 * 覆盖：
 *  1. 审批分级：只读自动 / 写入审批 / 破坏确认 + 用户规则（纯分类 + policy 附加字段）。
 *  2. 产物验证：pre-image 快照 / 校验 / 回滚 / 契约检查 / 摘要可读。
 *  3. Harness 运行态：每产物验证、失败自动重试一次、回滚、checkpoint 往返、恢复幂等重放、失败解释。
 *  4. 网络瞬断识别：undici fetch failed + cause code/message 归为瞬断并重试。
 *  5. 主链集成：runLoop 验收红 → 自动重试 → 写对产物 → complete（checkpoint 含 harnessState）。
 *  6. resume 摘要/指令 helper + harness 可观测端点注册。
 *  7. Golden Task 验收证据（UPG-P1-01-HARNESS-V2.json）：6/6、恢复 100%、基线对照提升、门禁全绿。
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-upg-p101-'));
process.env.PETRI_DB_PATH = path.join(tmpRoot, 'petri.db');
process.env.PETRI_LOCAL_DATA_DIR = path.join(tmpRoot, 'data');
const { runMigrations } = require(path.join(ROOT, 'src', 'migration-runner.js'));
await runMigrations(process.env.PETRI_DB_PATH, path.join(ROOT, 'src', 'migrations'));

const approvalTiers = require(path.join(ROOT, 'core/petri-server/helpers/harness/approval-tiers.js'));
const artifactVerify = require(path.join(ROOT, 'core/petri-server/helpers/harness/artifact-verify.js'));
const harnessStateMod = require(path.join(ROOT, 'core/petri-server/helpers/harness/harness-state.js'));
const networkRetry = require(path.join(ROOT, 'core/petri-server/helpers/web/network-retry.js'));
const policy = require(path.join(ROOT, 'core/petri-server/agent-tools/agent-tool-policy.js'));
const resumeRoute = require(path.join(ROOT, 'core/petri-server/routes/ai-agent/resume.js'));
const { runLoop } = require(path.join(ROOT, 'core/petri-server/loop-orchestrator.js'));
const db = require(path.join(ROOT, 'core/petri-server/db.js'));

const WORKSPACE_CONTRACT = { sideEffect: 'workspace-write', riskTier: 'R1', resources: ['project.files'] };
const READ_CONTRACT = { sideEffect: 'none', riskTier: 'R0', resources: [] };
const EXEC_CONTRACT = { sideEffect: 'execution', riskTier: 'R2', resources: ['process'] };

after(() => {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* Windows handle delay */ }
});

describe('approval tiers — read auto / write approval / destructive confirm + user rules', () => {
  it('classifies read/write/destructive with requirement + explanation', () => {
    const read = approvalTiers.classifyApprovalTier({ mutating: false, contract: READ_CONTRACT });
    assert.equal(read.tier, 'read');
    assert.equal(read.requirement, 'auto');
    assert.match(approvalTiers.explainTier(read, { toolName: 'workspace_read' }), /只读调用自动放行/);

    const write = approvalTiers.classifyApprovalTier({ mutating: true, contract: WORKSPACE_CONTRACT });
    assert.equal(write.tier, 'write');
    assert.equal(write.requirement, 'approval');

    const destructive = approvalTiers.classifyApprovalTier({
      mutating: true,
      contract: EXEC_CONTRACT,
      guard: { flagged: true, dimension: 'command', guardKey: 'cmd:format', detail: '命令「format」命中系统级破坏命令维度' },
    });
    assert.equal(destructive.tier, 'destructive');
    assert.equal(destructive.requirement, 'confirm');
    assert.equal(destructive.reasonCode, 'guard:command');
    assert.match(approvalTiers.explainTier(destructive, { guard: { detail: '命令「format」命中系统级破坏命令维度' } }), /破坏级确认/);
  });

  it('user rules override write tier explanation (require-ack / deny / allow)', () => {
    const ack = approvalTiers.classifyApprovalTier({
      mutating: true,
      contract: WORKSPACE_CONTRACT,
      userRule: { rule: { id: 'guard-protected', action: 'require-ack' }, guardKey: 'rule:guard-protected' },
    });
    assert.equal(ack.tier, 'write');
    assert.equal(ack.requirement, 'approval');
    assert.equal(ack.reasonCode, 'user_rule_require_ack');
    const deny = approvalTiers.classifyApprovalTier({
      mutating: true,
      contract: WORKSPACE_CONTRACT,
      userRule: { rule: { id: 'deny-all', action: 'deny' }, guardKey: 'rule:deny-all' },
    });
    assert.equal(deny.requirement, 'deny');
    const allow = approvalTiers.classifyApprovalTier({
      mutating: true,
      contract: WORKSPACE_CONTRACT,
      userRule: { rule: { id: 'allow-all', action: 'allow' }, guardKey: 'rule:allow-all' },
    });
    assert.equal(allow.requirement, 'auto');
    assert.equal(allow.reasonCode, 'user_rule_allow');
  });

  it('policy + enrichDecisionWithTier attaches tier fields without changing allow/deny decisions', () => {
    const ctx = { accessMode: 'full' };
    const read = policy.enrichDecisionWithTier(
      policy.decideAgentToolCall({ name: 'workspace_read', args: { path: 'a.txt' }, ctx, contract: READ_CONTRACT }),
      { name: 'workspace_read', args: { path: 'a.txt' }, ctx, contract: READ_CONTRACT }
    );
    assert.equal(read.decision, 'allow');
    assert.equal(read.approvalTier, 'read');
    assert.equal(read.tierRequirement, 'auto');

    const write = policy.enrichDecisionWithTier(
      policy.decideAgentToolCall({ name: 'workspace_write', args: { path: 'a.txt', content: 'x' }, ctx, contract: WORKSPACE_CONTRACT }),
      { name: 'workspace_write', args: { path: 'a.txt', content: 'x' }, ctx, contract: WORKSPACE_CONTRACT }
    );
    assert.equal(write.decision, 'allow');
    assert.equal(write.approvalTier, 'write');

    const destructiveArgs = { command: 'format C: /q' };
    const guarded = policy.enrichDecisionWithTier(
      policy.decideAgentToolCall({ name: 'workspace_exec', args: destructiveArgs, ctx, contract: EXEC_CONTRACT }),
      { name: 'workspace_exec', args: destructiveArgs, ctx, contract: EXEC_CONTRACT }
    );
    assert.equal(guarded.decision, 'deny');
    assert.equal(guarded.error, 'dynamic_guard_triggered');
    assert.equal(guarded.approvalTier, 'destructive');
    assert.equal(guarded.tierRequirement, 'confirm');
    assert.ok(guarded.tierExplanation.includes('破坏级确认'));
  });
});

describe('artifact verify — pre-image / verify / rollback / task contract', () => {
  it('verifies workspace_write content + sha256 and detects tampering', () => {
    const ws = fs.mkdtempSync(path.join(tmpRoot, 'ws-verify-'));
    const args = { path: 'out.txt', content: 'hello-verify' };
    const pre = artifactVerify.capturePreImage({ workspaceRoot: ws, toolName: 'workspace_write', args });
    assert.equal(pre.existed, false);
    fs.writeFileSync(path.join(ws, 'out.txt'), 'hello-verify', 'utf8');
    const result = { ok: true, path: 'out.txt', sha256: artifactVerify.sha256Text('hello-verify'), sizeBytes: 12 };
    const ok = artifactVerify.verifyMutation({ workspaceRoot: ws, toolName: 'workspace_write', args, result });
    assert.equal(ok.required, true);
    assert.equal(ok.verified, true);
    assert.ok(ok.checks.some((check) => check.name === 'content_sha256' && check.ok === true));

    const tampered = artifactVerify.verifyMutation({
      workspaceRoot: ws,
      toolName: 'workspace_write',
      args: { path: 'out.txt', content: 'expected-different' },
      result,
    });
    assert.equal(tampered.verified, false);
    assert.ok(artifactVerify.summarizeChecks(tampered.checks).includes('content_sha256'));
  });

  it('restorePreImage rolls back created file to prior content', () => {
    const ws = fs.mkdtempSync(path.join(tmpRoot, 'ws-rollback-'));
    fs.writeFileSync(path.join(ws, 'a.txt'), 'original', 'utf8');
    const pre = artifactVerify.capturePreImage({ workspaceRoot: ws, toolName: 'workspace_write', args: { path: 'a.txt', content: 'new' } });
    assert.equal(pre.existed, true);
    fs.writeFileSync(path.join(ws, 'a.txt'), 'new', 'utf8');
    const restored = artifactVerify.restorePreImage(pre);
    assert.equal(restored.ok, true);
    assert.equal(fs.readFileSync(path.join(ws, 'a.txt'), 'utf8'), 'original');
    const ws2 = fs.mkdtempSync(path.join(tmpRoot, 'ws-rollback2-'));
    const freshPre = artifactVerify.capturePreImage({ workspaceRoot: ws2, toolName: 'workspace_write', args: { path: 'fresh.txt', content: 'x' } });
    fs.writeFileSync(path.join(ws2, 'fresh.txt'), 'x', 'utf8');
    artifactVerify.restorePreImage(freshPre);
    assert.equal(fs.existsSync(path.join(ws2, 'fresh.txt')), false);
  });

  it('verifyTaskContract evaluates file_exists / file_contains / file_sha256 / file_min_bytes', () => {
    const ws = fs.mkdtempSync(path.join(tmpRoot, 'ws-contract-'));
    fs.writeFileSync(path.join(ws, 'report.md'), '结论：通过\nFINAL', 'utf8');
    const contract = [
      { kind: 'file_exists', path: 'report.md' },
      { kind: 'file_contains', path: 'report.md', value: '结论：通过' },
      { kind: 'file_sha256', path: 'report.md', sha256: artifactVerify.sha256Text('结论：通过\nFINAL') },
      { kind: 'file_min_bytes', path: 'report.md', bytes: 10 },
    ];
    const ok = artifactVerify.verifyTaskContract(contract, { workspaceRoot: ws });
    assert.equal(ok.configured, true);
    assert.equal(ok.ok, true);
    const bad = artifactVerify.verifyTaskContract([{ kind: 'file_contains', path: 'missing.md', value: 'x' }], { workspaceRoot: ws });
    assert.equal(bad.ok, false);
    assert.match(artifactVerify.summarizeChecks(bad.failures), /file_contains\(missing\.md\)/);
    const escape = artifactVerify.verifyTaskContract([{ kind: 'file_exists', path: '../outside.txt' }], { workspaceRoot: ws });
    assert.equal(escape.ok, false);
    assert.match(escape.checks[0].detail, /path_outside_workspace/);
  });
});

describe('harness run state — per-artifact verification, retry, rollback, checkpoint, idempotent replay, explanation', () => {
  it('retries once then rolls back tampered artifact and records explainable failure', () => {
    const ws = fs.mkdtempSync(path.join(tmpRoot, 'ws-state-'));
    fs.writeFileSync(path.join(ws, 'target.txt'), 'original', 'utf8');
    const state = harnessStateMod.createHarnessRunState({ workspaceRoot: ws, loopRunId: 'loop-test-1' });
    const args = { path: 'target.txt', content: 'new-content' };
    const pre = state.preImageFor('workspace_write', args);
    fs.writeFileSync(path.join(ws, 'target.txt'), 'tampered-content', 'utf8');
    const lyingResult = { ok: true, path: 'target.txt', sha256: artifactVerify.sha256Text('tampered-content'), sizeBytes: 16 };
    const first = state.completeAction({ name: 'workspace_write', args, result: lyingResult, preImage: pre });
    assert.equal(first.needsRetry, true);
    assert.equal(first.retryUsed, 1);
    const second = state.completeAction({ name: 'workspace_write', args, result: lyingResult, preImage: pre });
    assert.equal(second.rolledBack, true);
    assert.equal(second.failure.code, 'artifact_verification_failed');
    assert.equal(fs.readFileSync(path.join(ws, 'target.txt'), 'utf8'), 'original');
    assert.equal(state.hasPendingFailure(), true);
    assert.match(state.pendingFailureSummary(), /产物验证未通过/);
  });

  it('verified write clears pending failure and checkpoint roundtrip supports idempotent replay', () => {
    const ws = fs.mkdtempSync(path.join(tmpRoot, 'ws-state2-'));
    const contract = [{ kind: 'file_contains', path: 'good.md', value: 'OK' }];
    const state = harnessStateMod.createHarnessRunState({ workspaceRoot: ws, loopRunId: 'loop-test-2', verificationContract: contract });
    const args = { path: 'good.md', content: 'OK' };
    const pre = state.preImageFor('workspace_write', args);
    fs.writeFileSync(path.join(ws, 'good.md'), 'OK', 'utf8');
    const result = { ok: true, path: 'good.md', sha256: artifactVerify.sha256Text('OK'), sizeBytes: 2 };
    const outcome = state.completeAction({ name: 'workspace_write', args, result, preImage: pre });
    assert.equal(outcome.verified, true);
    assert.equal(state.hasPendingFailure(), false);
    assert.equal(state.verifyContract().ok, true);
    const snapshot = state.toCheckpoint();
    assert.equal(snapshot.artifacts.length, 1);
    assert.equal(snapshot.completedActions.length, 1);

    const restored = harnessStateMod.createHarnessRunState({ workspaceRoot: ws, loopRunId: 'loop-test-3', restored: snapshot });
    const replay = restored.lookupReplay('workspace_write', args);
    assert.ok(replay, 'restored state replays completed action');
    assert.equal(replay.replay.path, 'good.md');
    assert.equal(restored.lookupReplay('workspace_write', { path: 'other.md', content: 'x' }), null);
    const summary = restored.summaryForResume();
    assert.equal(summary.verifiedArtifacts.length, 1);
    assert.equal(summary.completedActions, 1);
    assert.equal(resumeRoute.buildHarnessResumeSummary(snapshot).verifiedArtifacts.length, 1);
    const lines = resumeRoute.buildHarnessResumeInstructionLines(resumeRoute.buildHarnessResumeSummary(snapshot));
    assert.ok(lines.some((line) => line.includes('已验证产物')));
    assert.ok(lines.some((line) => line.includes('已完成动作 1 项')));
  });

  it('decision verifier votes ready/blocked and explainHarnessFailure yields structured explanations', async () => {
    const ws = fs.mkdtempSync(path.join(tmpRoot, 'ws-vote-'));
    const state = harnessStateMod.createHarnessRunState({
      workspaceRoot: ws,
      verificationContract: [{ kind: 'file_exists', path: 'need.md' }],
    });
    const verifier = harnessStateMod.makeHarnessDecisionVerifier(state);
    assert.equal((await verifier()).verdict, 'blocked');
    fs.writeFileSync(path.join(ws, 'need.md'), 'x', 'utf8');
    assert.equal((await verifier()).verdict, 'ready');
    const none = harnessStateMod.createHarnessRunState({ workspaceRoot: ws });
    assert.equal((await harnessStateMod.makeHarnessDecisionVerifier(none)()).verdict, 'unavailable');
    const explained = harnessStateMod.explainHarnessFailure({
      source: 'verification-contract',
      contractResult: { configured: true, ok: false, checks: [], failures: [{ kind: 'file_exists', path: 'need.md', ok: false, detail: 'not_a_file' }] },
    });
    assert.equal(explained.code, 'verification_contract_failed');
    assert.ok(explained.summary.includes('file_exists(need.md)'));
    assert.ok(explained.nextAction);
  });
});

describe('network retry — fetch failed with cause classified as transient', () => {
  it('recognises undici fetch-failed/cause errors and retries to success', async () => {
    const fetchFailed = Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET', message: 'other side closed' } });
    assert.equal(networkRetry.isTransientNetworkError(fetchFailed), true);
    assert.equal(networkRetry.isTransientNetworkError(new Error('validation failed')), false);
    let calls = 0;
    const result = await networkRetry.callProviderWithNetworkRetry(async () => {
      calls += 1;
      if (calls === 1) throw fetchFailed;
      return 'ok-after-retry';
    }, { retries: 1, baseDelayMs: 1 });
    assert.equal(result, 'ok-after-retry');
    assert.equal(calls, 2);
  });
});

describe('loop integration — verification gate auto-retry on real runLoop', () => {
  it('rejects premature completion, retries automatically, verifies artifact, persists harness checkpoint', async () => {
    const ws = fs.mkdtempSync(path.join(tmpRoot, 'ws-loop-'));
    const project = db.createProject({ name: 'P101 Test Project', workspacePath: ws, modality: 'general' });
    db.getDatabase().prepare('UPDATE projects SET user_id=? WHERE id=?').run('u_p101', project.id);
    const conversationId = `conv_p101_${Date.now()}`;
    const taskId = `task_p101_${Date.now()}`;
    const events = [];
    let round = 0;
    const provider = async () => {
      round += 1;
      if (round === 1) {
        return { choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_p101_1', type: 'function', function: { name: 'workspace_write', arguments: JSON.stringify({ path: 'notes.md', content: 'draft' }) } }] }, finish_reason: 'tool_calls' }] };
      }
      if (round === 2) return { choices: [{ message: { role: 'assistant', content: '完成：已写入 notes.md' }, finish_reason: 'stop' }] };
      if (round === 3) {
        return { choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_p101_2', type: 'function', function: { name: 'workspace_write', arguments: JSON.stringify({ path: 'result.md', content: 'FINAL' }) } }] }, finish_reason: 'tool_calls' }] };
      }
      return { choices: [{ message: { role: 'assistant', content: '交付完成：result.md（FINAL）' }, finish_reason: 'stop' }] };
    };
    const result = await runLoop({
      messages: [{ role: 'user', content: '请产出 result.md，验收条件要求包含 FINAL。' }],
      toolCtx: { accessMode: 'full', userId: 'u_p101', projectId: project.id, conversationId, taskId },
      shouldAbort: () => false,
      emitToolResult: () => {},
      emitAssistant: (event) => events.push(event),
      emitDone: () => {},
      callChatProvider: provider,
      config: {
        userId: 'u_p101',
        modelName: 'test-model',
        kind: 'primary',
        contextWindow: 24000,
        executionPolicy: { allowExecution: false },
        context: { projectId: project.id, verification: [{ kind: 'file_contains', path: 'result.md', value: 'FINAL' }] },
        tools: [],
      },
    });
    assert.equal(round, 4, 'auto-retried once after verification red then finalized');
    assert.equal(result.loopState, 'completed');
    assert.equal(fs.readFileSync(path.join(ws, 'result.md'), 'utf8'), 'FINAL');
    assert.ok(events.some((event) => event.event === 'harness_verification_retry' && event.attempt === 1));
    assert.ok(events.some((event) => event.event === 'harness_failure' && event.explanation && event.explanation.code === 'verification_contract_failed'));
    assert.ok(events.some((event) => event.event === 'harness_artifact_verified' && event.path === 'result.md'));
    assert.ok(events.some((event) => event.event === 'harness_approval_tier' && event.tier === 'write'));
    assert.ok(result.loopRunId, 'loop run started at loop start (main chain)');
    const checkpoint = db.getLatestContextCheckpoint(project.id, conversationId);
    assert.ok(checkpoint && checkpoint.harnessState, 'harnessState persisted in loop checkpoint');
    assert.ok(checkpoint.harnessState.artifacts.some((item) => item.path === 'result.md' && item.verified));
    assert.ok(checkpoint.harnessState.completedActions.length >= 2);
    const iterations = db.listLoopIterations(result.loopRunId, { limit: 20 });
    assert.ok(iterations.some((iteration) => iteration.decision === 'complete'));
  });
});

describe('observability route + resume cold-path contract', () => {
  it('harness observability endpoint registered under ai-agent subdomains', () => {
    const aiAgentIndex = require(path.join(ROOT, 'core/petri-server/routes/ai-agent/index.js'));
    const routes = [];
    const fakeApp = {
      post: (url) => routes.push({ method: 'POST', url }),
      get: (url) => routes.push({ method: 'GET', url }),
      put: (url) => routes.push({ method: 'PUT', url }),
    };
    aiAgentIndex.register(fakeApp);
    assert.ok(routes.some((route) => route.method === 'GET' && route.url === '/api/ai/agent/task/:taskId/harness'));
    assert.equal(typeof aiAgentIndex._submodules.harness.register, 'function');
  });

  it('cold resume path: server-main preloads agent-runner; resume uses kernel-registry (no direct require)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'core/petri-server/routes/ai-agent/resume.js'), 'utf8');
    assert.match(src, /kernel-registry'\)\.getAgentLoopEntry\(\)/);
    assert.doesNotMatch(src, /require\(['"][^'"]*agent-runner['"]\)/);
    const serverMain = fs.readFileSync(path.join(ROOT, 'core/petri-server/server-main.js'), 'utf8');
    assert.match(serverMain, /require\('\.\/agent-runner'\)/);
    assert.match(src, /harnessResume: true/);
  });
});

describe('golden task acceptance evidence — UPG-P1-01-HARNESS-V2.json', () => {
  const evidencePath = path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P1-01-HARNESS-V2.json');
  const evidence = JSON.parse(fs.readFileSync(evidencePath, 'utf8'));

  it('all gates green + golden set 6/6 + recovery 100% + explainable failure 1/1', () => {
    assert.equal(evidence.kind, 'upg-p1-01-harness-v2');
    assert.equal(evidence.allPass, true);
    assert.ok(Array.isArray(evidence.gates) && evidence.gates.length === 8);
    for (const gate of evidence.gates) assert.equal(gate.ok, true, `${gate.name}: ${gate.detail}`);
    assert.equal(evidence.modes.v2.metrics.total, 6);
    assert.equal(evidence.modes.v2.metrics.passed, 6);
    assert.equal(evidence.modes.v2.metrics.recoveryRate, 1);
    assert.equal(evidence.modes.v2.metrics.explainableFailureRate, 1);
    assert.ok(evidence.modes.v2.records.every((record) => Array.isArray(record.checks) && record.checks.length > 0 && record.checks.every((check) => check.ok)));
  });

  it('baseline comparison shows improved success rate, recovery, interventions and explainability', () => {
    assert.equal(evidence.baselineRef, '0cfdec7cf');
    assert.ok(evidence.modes.baseline, 'baseline mode recorded');
    const v2 = evidence.modes.v2.metrics;
    const base = evidence.modes.baseline.metrics;
    assert.ok(v2.successRate > base.successRate, `success ${v2.successRate} > ${base.successRate}`);
    assert.ok(v2.recoveryRate > base.recoveryRate, `recovery ${v2.recoveryRate} > ${base.recoveryRate}`);
    assert.ok(v2.manualInterventionsPerTask < base.manualInterventionsPerTask, `interventions ${v2.manualInterventionsPerTask} < ${base.manualInterventionsPerTask}`);
    assert.ok(v2.explainableFailureRate > base.explainableFailureRate, `explainable ${v2.explainableFailureRate} > ${base.explainableFailureRate}`);
  });

  it('v2 records carry harness summaries: plan verify, approval tiers, verify retry/fail, interrupt replay, network recovery', () => {
    const records = Object.fromEntries(evidence.modes.v2.records.map((record) => [record.id, record]));
    assert.ok(records['golden-plan-verify'].harness.artifacts.includes('report.md'));
    assert.ok(records['golden-plan-verify'].harness.plan);
    assert.ok(records['golden-verify-retry'].harness.verification.verifiedEvents >= 2);
    assert.ok(records['golden-verify-retry'].harness.verificationRetries >= 1, 'verify red triggered automatic retry');
    assert.equal(records['golden-verify-fail'].harness.latestIteration.decision, 'block');
    assert.ok(records['golden-verify-fail'].harness.failures.some((item) => item.code === 'verification_contract_failed' && item.summary));
    const tiers = records['golden-approval-tiers'].harness.approvals.tiers;
    assert.ok(tiers.read >= 1 && tiers.write >= 2 && tiers.destructive >= 1, JSON.stringify(tiers));
    assert.ok(records['golden-approval-tiers'].harness.approvals.tierEvents.some((event) => event.tier === 'destructive' && event.requirement === 'confirm'));
    assert.equal(records['golden-interrupt-resume'].resumed, true);
    assert.ok(records['golden-interrupt-resume'].harness.idempotentReplays >= 1, 'resume replay deduped completed action');
    assert.ok(records['golden-interrupt-resume'].checks.every((check) => check.ok));
    assert.equal(records['golden-network-recovery'].passed, true);
  });
});
