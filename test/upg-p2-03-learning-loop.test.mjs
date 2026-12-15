/**
 * test/upg-p2-03-learning-loop.test.mjs — UPG-P2-03 Learning loop HK-01 门禁。
 *
 * 覆盖：本地轨迹采集 opt-in 默认关（未 opt-in 拒写零文件）/ 样本脱敏 / 隐私承诺可验证；
 * 真实失败 incident → lesson → 改进候选（禁止自动发布）→ 人工批准 → 发布；
 * 未批准发布拒绝 + 发布路径越界拒绝；版本化评测报告分数可对比；Golden 证据门禁。
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-upg-p203-'));
const dbPath = path.join(tmp, 'petri.db');
const dataDir = path.join(tmp, 'data');
fs.mkdirSync(dataDir, { recursive: true });
process.env.PETRI_DB_PATH = dbPath;
process.env.PETRI_LOCAL_DATA_DIR = dataDir;
const { runMigrations } = require(path.join(ROOT, 'src', 'migration-runner.js'));
await runMigrations(dbPath, path.join(ROOT, 'src', 'migrations'));

const loop = require(path.join(ROOT, 'core/petri-server/helpers/learning/learning-loop.js'));
const { recordIncident } = require(path.join(ROOT, 'core/petri-server/helpers/observability/incident-log.js'));
const sqlite = require(path.join(ROOT, 'core/petri-server/db.js')).getDatabase();

after(() => {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows handle delay */ }
});

describe('Learning loop 隐私承诺（本地 opt-in）', () => {
  it('默认关闭：未 opt-in 拒绝采集且零文件写入；verifyPrivacyPromise 通过', () => {
    assert.equal(loop.readPrivacyState(dataDir).captureOptIn, false);
    const probe = loop.captureSample(dataDir, { taskId: 't1', note: 'x' });
    assert.equal(probe.ok, false);
    assert.equal(probe.skipped, 'opt_in_required');
    assert.equal(fs.existsSync(path.join(loop.loopRoot(dataDir), 'samples')), false);
    const promise = loop.verifyPrivacyPromise({ dataDir });
    assert.equal(promise.ok, true, JSON.stringify(promise.checks));
    assert.ok(promise.checks.some((c) => c.name === 'no_network_in_learning_loop' && c.ok));
    assert.ok(promise.checks.some((c) => c.name === 'capture_requires_opt_in' && c.ok));
  });

  it('显式 opt-in 后仅写本地样本，秘密字段脱敏', () => {
    const set = loop.setCaptureOptIn(dataDir, true);
    assert.equal(set.captureOptIn, true);
    const secret = 'synthetic-learning-secret-value';
    const captured = loop.captureSample(dataDir, { taskId: 't2', kind: 'trajectory', status: 'failed', note: `token api_key=${secret}` });
    assert.equal(captured.ok, true);
    assert.match(captured.file, /learning-loop[\\/]samples[\\/]/);
    assert.equal(JSON.stringify(captured.sample).includes(secret), false);
    assert.ok(captured.sample.note.includes('[REDACTED]'));
    const samples = loop.listSamples(dataDir);
    assert.equal(samples.length, 1);
    loop.setCaptureOptIn(dataDir, false);
  });
});

describe('失败 → lesson → 候选 → 人工批准 → 发布', () => {
  it('incidents 提炼 lessons 与候选（pending_approval，禁止自动发布）', () => {
    recordIncident({ source: 'tool_failure', errorCode: 'invalid_arguments', tool: 'workspace_write', phase: 'p2-03-test', message: 'failed once', context: { conversationId: 'conv-t' } });
    recordIncident({ source: 'tool_failure', errorCode: 'invalid_arguments', tool: 'workspace_write', phase: 'p2-03-test', message: 'failed twice', context: { conversationId: 'conv-t' } });
    const distilled = loop.distillIncidentsToLessons({ sqlite });
    assert.equal(distilled.ok, true);
    assert.ok(distilled.incidents >= 2);
    assert.ok(distilled.lessons.length >= 1);
    assert.ok(distilled.stored >= 1);
    const created = loop.createImprovementCandidates({ dataDir, lessons: distilled.lessons });
    assert.ok(created.candidates.length >= 1);
    const candidate = created.candidates[0];
    assert.equal(candidate.status, 'pending_approval');
    assert.equal(candidate.requiresHumanApproval, true);
    assert.equal(candidate.autoPublish, false);
    assert.match(candidate.id, /^cand_/);
  });

  it('未批准发布拒绝；批准后发布成功；越界目标拒绝', () => {
    const candidate = loop.listCandidates(dataDir)[0];
    const denied = loop.publishCandidate(dataDir, candidate.id, { content: 'x' });
    assert.equal(denied.ok, false);
    assert.equal(denied.error, 'human_approval_required');
    const approved = loop.approveCandidate(dataDir, candidate.id, { approvedBy: 'owner-test' });
    assert.equal(approved.ok, true);
    assert.equal(approved.candidate.status, 'approved');
    assert.equal(approved.candidate.approvedBy, 'owner-test');
    const escape = loop.publishCandidate(dataDir, candidate.id, { content: 'x', targetFile: path.join(os.tmpdir(), 'p203-escape.md') });
    assert.equal(escape.ok, false);
    assert.equal(escape.error, 'publish_target_outside_learning_loop');
    const inside = path.join(loop.loopRoot(dataDir), 'work', 'prompt.md');
    const published = loop.publishCandidate(dataDir, candidate.id, { content: '# 修复后的提示\n必须输出 FINAL-GOOD。\n', targetFile: inside });
    assert.equal(published.ok, true);
    assert.equal(published.candidate.status, 'published');
    assert.ok(fs.existsSync(inside));
    assert.match(published.sha256, /^[a-f0-9]{64}$/);
    const republish = loop.publishCandidate(dataDir, candidate.id, { content: '再次发布' });
    assert.equal(republish.ok, true, '已发布候选可幂等再发布（仍须已批准状态）');
    assert.equal(loop.approveCandidate(dataDir, 'cand_missing0000', {}).error, 'candidate_not_found');
    assert.equal(loop.approveCandidate(dataDir, '../bad', {}).error, 'invalid_candidate_id');
  });
});

describe('版本化评测报告逐版本可对比', () => {
  it('v1→v2 分数 delta 与逐任务 improved/regressed 可计算', () => {
    const r1 = loop.recordEvalReport(dataDir, {
      version: 'v1', suite: 'closure', provider: 'mock',
      tasks: [
        { id: 'task-a', passed: false, criteriaResults: [{ kind: 'file_contains', passed: false }] },
        { id: 'task-b', passed: true, criteriaResults: [{ kind: 'file_contains', passed: true }] },
      ],
    });
    const r2 = loop.recordEvalReport(dataDir, {
      version: 'v2', suite: 'closure', provider: 'mock',
      tasks: [
        { id: 'task-a', passed: true, criteriaResults: [{ kind: 'file_contains', passed: true }] },
        { id: 'task-b', passed: true, criteriaResults: [{ kind: 'file_contains', passed: true }] },
        { id: 'task-c', passed: true, criteriaResults: [{ kind: 'file_contains', passed: true }] },
      ],
    });
    assert.equal(r1.ok && r2.ok, true);
    assert.equal(r1.report.score, 0.5);
    assert.equal(r2.report.score, 1);
    const cmp = loop.compareEvalReports(dataDir, 'v1', 'v2');
    assert.equal(cmp.ok, true);
    assert.equal(cmp.scoreDelta, 0.5);
    assert.deepEqual(cmp.improved, ['task-a']);
    assert.deepEqual(cmp.regressed, []);
    assert.ok(cmp.deltas.some((d) => d.id === 'task-c' && d.status === 'new'));
    assert.equal(loop.compareEvalReports(dataDir, 'v1', 'v9').ok, false);
    assert.equal(loop.recordEvalReport(dataDir, { version: '../bad' }).ok, false);
    assert.equal(loop.listEvalReports(dataDir).length, 2);
  });
});

describe('UPG-P2-03 Golden 学习闭环证据门禁', () => {
  it('证据 JSON：10/10 门禁全绿 + v1 失败→修复→v2 通过 + 评测分数可对比 + 隐私承诺', () => {
    const file = path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P2-03-LEARNING-LOOP.json');
    assert.ok(fs.existsSync(file), '缺少 UPG-P2-03-LEARNING-LOOP.json');
    const ev = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(ev.gates.allPass, true, `门禁失败：${JSON.stringify(ev.gates.failed)}`);
    assert.equal(ev.closure.v1.passed, false);
    assert.equal(ev.closure.v2.passed, true);
    assert.equal(ev.closure.preApprovePublishRejected, true);
    assert.equal(ev.evalReports.comparison.scoreDelta, 1);
    assert.equal(ev.privacy.promise.ok, true);
    assert.equal(ev.privacy.sampleRedacted, true);
  });
});
