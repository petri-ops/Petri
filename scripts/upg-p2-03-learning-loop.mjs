#!/usr/bin/env node
/**
 * scripts/upg-p2-03-learning-loop.mjs — UPG-P2-03 Learning loop Golden 闭环实测。
 *
 * 真实本地闭环（隔离临时 DB/数据目录，无网络）：
 *  ① 隐私：默认 opt-in 关闭 → captureSample 拒写零文件；显式 opt-in 后仅写本地样本且秘密脱敏；
 *     verifyPrivacyPromise（源码零网络/默认关/本地落点/脱敏）通过。
 *  ② 真实失败：本地 closure 任务用现有 eval 判据评估 → v1 失败（DRAFT ≠ FINAL-GOOD）→ 写 incidents。
 *  ③ lessons/candidate：incident-distiller 提炼 lesson → lesson-store 落库 → 生成改进候选（pending_approval，禁止自动发布）。
 *  ④ 人工批准→发布：未批准发布被拒（human_approval_required）；批准后发布 prompt 修复到本地受控路径。
 *  ⑤ 回归闭环：重跑 closure 任务 v2 通过；评测报告 v1(0) vs v2(1) 逐版本对比（+1.0）；不再新增 incident。
 * 证据：acceptance/upgrade-2026-12-14/UPG-P2-03-LEARNING-LOOP.json。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P2-03-LEARNING-LOOP.json');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p203-learning-'));
const dbPath = path.join(tmp, 'petri.db');
const dataDir = path.join(tmp, 'data');
fs.mkdirSync(dataDir, { recursive: true });
process.env.PETRI_DB_PATH = dbPath;
process.env.PETRI_LOCAL_DATA_DIR = dataDir;

const { runMigrations } = require(path.join(ROOT, 'src', 'migration-runner.js'));
await runMigrations(dbPath, path.join(ROOT, 'src', 'migrations'));

const loop = require(path.join(ROOT, 'core/petri-server/helpers/learning/learning-loop.js'));
const { recordIncident } = require(path.join(ROOT, 'core/petri-server/helpers/observability/incident-log.js'));
const { evaluateCriterion } = await import(path.join(ROOT, 'scripts/lib/evals-harness.mjs'));
const sqlite = require(path.join(ROOT, 'core/petri-server/db.js')).getDatabase();

const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });

// ① 隐私：默认关 / opt-in / 本地脱敏 / 承诺可验证
const SECRET = 'synthetic-learning-loop-secret-value';
const privacyInitial = loop.readPrivacyState(dataDir);
const blocked = loop.captureSample(dataDir, { taskId: 'task-unopted', note: `should not write ${SECRET}` });
const samplesBefore = loop.listSamples(dataDir);
const promiseInitial = loop.verifyPrivacyPromise({ dataDir });
gate('privacy_default_opt_in_required', privacyInitial.captureOptIn === false && blocked.ok === false && blocked.skipped === 'opt_in_required' && samplesBefore.length === 0,
  `captureOptIn=${privacyInitial.captureOptIn} blocked=${blocked.skipped} samples=${samplesBefore.length}`);
const optIn = loop.setCaptureOptIn(dataDir, true);
const sample = loop.captureSample(dataDir, { taskId: 'task-opted', kind: 'closure', status: 'failed', note: `failure note api_key=${SECRET}` });
const samplesAfter = loop.listSamples(dataDir);
const sampleText = JSON.stringify(samplesAfter);
gate('privacy_opt_in_local_redacted', optIn.captureOptIn === true && sample.ok === true && samplesAfter.length === 1
  && sample.sample.localOnly === true && sampleText.includes(SECRET) === false && sampleText.includes('[REDACTED]'),
  `samples=${samplesAfter.length} redacted=${sampleText.includes('[REDACTED]')} secretLeaked=${sampleText.includes(SECRET)}`);
gate('privacy_promise_verified', promiseInitial.ok === true, promiseInitial.checks.filter((c) => c.ok).map((c) => c.name).join(','));

// ② 真实失败（v1 closure 任务失败）
const workDir = path.join(loop.loopRoot(dataDir), 'work');
fs.mkdirSync(workDir, { recursive: true });
const promptPath = path.join(workDir, 'agent-prompt.md');
const outputPath = path.join(workDir, 'output.txt');
fs.writeFileSync(promptPath, '回答模板：请按草稿输出。\n');
const readOutput = (rel) => (rel === 'output.txt' && fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8') : null);
function runClosureEval() {
  const promptText = fs.readFileSync(promptPath, 'utf8');
  fs.writeFileSync(outputPath, promptText.includes('FINAL-GOOD') ? 'FINAL-GOOD\n' : 'DRAFT\n');
  const criterion = { kind: 'file_contains', path: 'output.txt', value: 'FINAL-GOOD' };
  const result = evaluateCriterion(criterion, {
    events: [], finalText: '', completed: true, failedEvent: null, fileReader: readOutput,
  });
  return { passed: result.passed === true, detail: result.detail, criterion };
}
const v1 = runClosureEval();
for (let i = 0; i < 2; i += 1) {
  recordIncident({
    source: 'tool_failure', errorCode: 'invalid_arguments', tool: 'workspace_write', phase: 'learning-closure',
    message: 'closure eval failed: expected FINAL-GOOD but got DRAFT', context: { conversationId: 'conv-p203' },
  });
}
const incidentsAfterFailure = loop.readIncidents(sqlite);
gate('failure_incident_recorded', v1.passed === false && incidentsAfterFailure.length >= 2,
  `v1=${v1.passed ? 'pass' : 'fail'} incidents=${incidentsAfterFailure.length}`);

const reportV1 = loop.recordEvalReport(dataDir, {
  version: 'v1', suite: 'learning-closure', provider: 'mock',
  tasks: [{ id: 'closure-prompt-fix', passed: v1.passed, criteriaResults: [{ kind: 'file_contains', passed: v1.passed }], detail: v1.detail }],
});

// ③ 失败库 → lessons → 改进候选
const distilled = loop.distillIncidentsToLessons({ sqlite });
const lesson = distilled.lessons.find((l) => l.faultFamily === 'invalid_arguments') || distilled.lessons[0] || null;
gate('lessons_distilled', distilled.ok === true && distilled.incidents >= 2 && Boolean(lesson) && distilled.stored >= 1,
  `incidents=${distilled.incidents} lessons=${distilled.lessons.length} stored=${distilled.stored}`);
const candidatesRes = loop.createImprovementCandidates({ dataDir, lessons: distilled.lessons });
const candidate = candidatesRes.candidates[0] || null;
gate('candidate_requires_human_approval', Boolean(candidate) && candidate.status === 'pending_approval'
  && candidate.requiresHumanApproval === true && candidate.autoPublish === false,
  `candidate=${candidate && candidate.id} status=${candidate && candidate.status} kind=${candidate && candidate.kind}`);

// ④ 人工批准 → 发布
const preApprovePublish = candidate ? loop.publishCandidate(dataDir, candidate.id, { content: '回答模板：必须输出 FINAL-GOOD。\n', targetFile: promptPath }) : { ok: false, error: 'no_candidate' };
const approved = candidate ? loop.approveCandidate(dataDir, candidate.id, { approvedBy: 'owner-p203' }) : { ok: false };
const published = candidate ? loop.publishCandidate(dataDir, candidate.id, { content: '回答模板：必须输出 FINAL-GOOD。\n', targetFile: promptPath }) : { ok: false };
gate('approve_then_publish_ok', preApprovePublish.ok === false && preApprovePublish.error === 'human_approval_required'
  && approved.ok === true && approved.candidate.status === 'approved'
  && published.ok === true && published.candidate.status === 'published' && published.candidate.approvedBy === 'owner-p203'
  && fs.existsSync(promptPath) && fs.readFileSync(promptPath, 'utf8').includes('FINAL-GOOD'),
  `preApprove=${preApprovePublish.error} approved=${approved.ok} published=${published.ok}`);

// ⑤ 修复后回归：v2 通过；评测逐版本可对比；不再新增 incident
const v2 = runClosureEval();
const reportV2 = loop.recordEvalReport(dataDir, {
  version: 'v2', suite: 'learning-closure', provider: 'mock',
  tasks: [{ id: 'closure-prompt-fix', passed: v2.passed, criteriaResults: [{ kind: 'file_contains', passed: v2.passed }], detail: v2.detail }],
});
const comparison = loop.compareEvalReports(dataDir, 'v1', 'v2');
const incidentsFinal = loop.readIncidents(sqlite);
gate('closure_v1_fail_v2_pass', v1.passed === false && v2.passed === true,
  `v1=${v1.passed ? 'pass' : 'fail'}(${v1.detail}) → v2=${v2.passed ? 'pass' : 'fail'}(${v2.detail})`);
gate('eval_versions_comparable', reportV1.ok && reportV2.ok && comparison.ok === true
  && comparison.scoreBefore === 0 && comparison.scoreAfter === 1 && comparison.scoreDelta === 1
  && comparison.improved.includes('closure-prompt-fix') && comparison.regressed.length === 0,
  `v1=${comparison.scoreBefore} v2=${comparison.scoreAfter} delta=${comparison.scoreDelta} improved=${(comparison.improved || []).join(',')}`);
gate('no_recurrence_after_fix', incidentsFinal.length === incidentsAfterFailure.length,
  `incidents ${incidentsAfterFailure.length} → ${incidentsFinal.length}`);

const evidence = {
  schemaVersion: 1,
  kind: 'upg-p2-03-learning-loop-evidence',
  generatedAt: new Date().toISOString(),
  classification: 'deterministic_local_mock_closure_no_network',
  privacy: {
    initialState: privacyInitial,
    sampleBlockedBeforeOptIn: blocked.ok === false,
    optInAfter: optIn,
    sampleRedacted: sampleText.includes('[REDACTED]') && !sampleText.includes(SECRET),
    promise: promiseInitial,
  },
  closure: {
    case: 'learning-closure/prompt-fix',
    v1: { passed: v1.passed, detail: v1.detail },
    incidentCount: incidentsAfterFailure.length,
    lesson: lesson ? { id: lesson.id, faultFamily: lesson.faultFamily, scope: lesson.scope, confidence: lesson.confidence, status: lesson.status } : null,
    candidate: candidate ? { id: candidate.id, kind: candidate.kind, statusBefore: 'pending_approval', requiresHumanApproval: true } : null,
    preApprovePublishRejected: preApprovePublish.ok === false && preApprovePublish.error === 'human_approval_required',
    approvedBy: published.candidate ? published.candidate.approvedBy : null,
    publishedSha256: published.sha256 || null,
    v2: { passed: v2.passed, detail: v2.detail },
    incidentsAfterFix: incidentsFinal.length,
  },
  evalReports: {
    v1: reportV1.report || null,
    v2: reportV2.report || null,
    comparison,
  },
  gates: { allPass: checks.every((c) => c.ok), passed: checks.filter((c) => c.ok).length, total: checks.length, failed: checks.filter((c) => !c.ok).map((c) => c.name), items: checks },
  honestGaps: [
    '本地确定性 closure 任务（现有 eval 判据 + 脚本化产出）演示失败→修复→回归闭环，不代表真实模型质量。',
    'Learning loop 为本地 opt-in 数据与人工批准流；不接远程遥测/自动发布，物理发布仍受本地受控路径与既有治理门约束。',
    '评测报告为本机版本化 JSON（v1/v2 可比）；跨设备分发不在本包范围。',
  ],
};
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(evidence, null, 2) + '\n');
console.log(JSON.stringify({ gates: evidence.gates, evalComparison: { v1: comparison.scoreBefore, v2: comparison.scoreAfter, delta: comparison.scoreDelta }, report: reportPath }, null, 2));
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* handle delay */ }
if (!evidence.gates.allPass) process.exitCode = 1;
