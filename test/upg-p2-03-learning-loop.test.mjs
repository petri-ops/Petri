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

const loop = require(path.join(ROOT, 'server/helpers/learning/learning-loop.js'));
const { recordIncident } = require(path.join(ROOT, 'server/helpers/observability/incident-log.js'));
const sqlite = require(path.join(ROOT, 'server/db.js')).getDatabase();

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
    assert.equal(loop.rejectCandidate(dataDir, candidate.id, { reason: 'late' }).error, 'candidate_already_published');
  });

  it('显式 db 隔离、rollback 状态保护、storeErrors 可见与 reject 拒发', async () => {
    const isoDbPath = path.join(tmp, 'iso.db');
    await runMigrations(isoDbPath, path.join(ROOT, 'src', 'migrations'));
    const Database = require('better-sqlite3');
    const isoDb = new Database(isoDbPath);
    try {
      isoDb.prepare(
        `INSERT INTO incidents (fingerprint, source, error_code, tool, phase, normalized, conversation_id, created_at)
         VALUES (?, 'tool_failure', 'requires_sha256', 'workspace_write', 'iso', 'sha missing', 'c1', '2026-12-25T00:00:00Z'),
                (?, 'tool_failure', 'requires_sha256', 'workspace_write', 'iso', 'sha missing', 'c2', '2026-12-25T00:01:00Z')`
      ).run('fp_iso_rollback_01', 'fp_iso_rollback_01');

      const d1 = loop.distillIncidentsToLessons({ sqlite: isoDb });
      assert.equal(d1.ok, true);
      assert.equal(d1.stored, 1);
      assert.equal(d1.storeErrors, 0);
      assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM lessons WHERE source_fingerprint = ?').get('fp_iso_rollback_01').n, 0, '显式 db 隔离不污染全局库');

      isoDb.prepare("UPDATE lessons SET status = 'rollback' WHERE source_fingerprint = ?").run('fp_iso_rollback_01');
      const d2 = loop.distillIncidentsToLessons({ sqlite: isoDb });
      assert.equal(d2.ok, true);
      assert.equal(isoDb.prepare('SELECT status FROM lessons WHERE source_fingerprint = ?').get('fp_iso_rollback_01').status, 'rollback', '重蒸馏不得覆盖 rollback');

      const cands = loop.createImprovementCandidates({ dataDir, lessons: d2.lessons }).candidates;
      const cand = cands[0];
      const rej = loop.rejectCandidate(dataDir, cand.id, { rejectedBy: 'owner-test', reason: 'bad api_key=rej-secret-123' });
      assert.equal(rej.ok, true);
      assert.equal(rej.candidate.status, 'rejected');
      assert.equal(rej.candidate.rejectReason.includes('rej-secret-123'), false, '驳回原因须脱敏');
      assert.equal(loop.publishCandidate(dataDir, cand.id, { content: 'x' }).error, 'human_approval_required');
      assert.equal(loop.approveCandidate(dataDir, cand.id, { approvedBy: 'owner-test' }).error, 'candidate_not_pending');
      assert.equal(loop.createImprovementCandidates({ dataDir, lessons: d2.lessons }).candidates[0].status, 'rejected', '幂等更新保留 rejected 状态');

      // 写入失败必须如实返回 ok:false 与 storeErrors>0
      const brokenDb = {
        prepare(sql) {
          if (/FROM incidents/i.test(sql)) {
            return {
              all: () => [{
                fingerprint: 'fp_broken_store_01', source: 'tool_failure', error_code: 'handler_error',
                tool: 'workspace_exec', phase: 'broken', normalized: 'boom', conversation_id: 'cb', created_at: '2026-12-25T00:00:00Z',
              }],
            };
          }
          throw new Error('simulated_db_readonly');
        },
      };
      const bad = loop.distillIncidentsToLessons({ sqlite: brokenDb });
      assert.equal(bad.ok, false);
      assert.equal(bad.stored, 0);
      assert.equal(bad.storeErrors, 1);
      assert.match(bad.storeErrorSamples[0], /simulated_db_readonly/);
    } finally {
      isoDb.close();
    }
  });

  it('HTTP 路由：distill → reject 拒发(409) / approve → publish(200)', async () => {
    const express = require('express');
    const http = require('node:http');
    const registerLearningLoopRoutes = require(path.join(ROOT, 'server/routes/learning-loop.js'));
    const app = express();
    registerLearningLoopRoutes(app);
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}/api/harness/learning-loop`;
    try {
      recordIncident({ source: 'tool_failure', errorCode: 'command_not_found', tool: 'workspace_exec', phase: 'http-test', message: 'missing jq', context: { conversationId: 'conv-http' } });
      const distillRes = await fetch(`${base}/distill`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ limit: 50 }),
      });
      assert.equal(distillRes.status, 200);
      const distilled = await distillRes.json();
      assert.equal(distilled.ok, true);
      assert.ok(distilled.stored >= 1);
      const target = distilled.candidates.find((c) => c.faultFamily === 'missing_binary');
      assert.ok(target, '应产出 missing_binary 候选');
      assert.equal(target.status, 'pending_approval');

      const pubDenied = await fetch(`${base}/candidates/${target.id}/publish`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      assert.equal(pubDenied.status, 409);

      const rejRes = await fetch(`${base}/candidates/${target.id}/reject`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'not needed yet' }),
      });
      assert.equal(rejRes.status, 200);
      assert.equal((await rejRes.json()).candidate.status, 'rejected');

      const pubAfterRej = await fetch(`${base}/candidates/${target.id}/publish`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      assert.equal(pubAfterRej.status, 409);

      recordIncident({ source: 'tool_failure', errorCode: 'timeout', tool: 'workspace_exec', phase: 'http-test', message: 'timed out', context: { conversationId: 'conv-http-2' } });
      const distill2 = await (await fetch(`${base}/distill`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ limit: 50 }),
      })).json();
      const approveTarget = distill2.candidates.find((c) => c.faultFamily === 'transient_timeout');
      assert.ok(approveTarget, '应产出 transient_timeout 候选');
      const appRes = await fetch(`${base}/candidates/${approveTarget.id}/approve`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ approvedBy: 'owner-http' }),
      });
      assert.equal(appRes.status, 200);
      const pubRes = await fetch(`${base}/candidates/${approveTarget.id}/publish`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
      });
      assert.equal(pubRes.status, 200);
      assert.equal((await pubRes.json()).candidate.status, 'published');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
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
