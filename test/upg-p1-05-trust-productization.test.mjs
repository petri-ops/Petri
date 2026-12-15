/**
 * test/upg-p1-05-trust-productization.test.mjs — UPG-P1-05 信任产品化 HK-01 门禁。
 *
 * 覆盖：产物可读来源链（输入/命令/模型/审批/文件 diff/验证/复现）、证据包导出与
 * 离线校验（HTTP 同源 helper + CLI 子进程 + 篡改必红 + 路径穿越拒绝）、出网/凭据/权限/
 * 沙箱概览（无密钥、三档分级计数）、旧审计/敏感字段脱敏、Golden 证据门禁。
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-upg-p105-'));
process.env.PETRI_DB_PATH = path.join(tmpRoot, 'petri.db');
process.env.PETRI_LOCAL_DATA_DIR = path.join(tmpRoot, 'data');
const MigrationDb = require(path.join(ROOT, 'node_modules', 'better-sqlite3'));
const boot = new MigrationDb(process.env.PETRI_DB_PATH);
const migrationsDir = path.join(ROOT, 'src', 'migrations');
for (const f of fs.readdirSync(migrationsDir).filter((x) => x.endsWith('.sql')).sort()) {
  boot.exec(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
}
boot.close();

const db = require(path.join(ROOT, 'core/petri-server/db.js'));
const sqlite = db.getDatabase();
const store = require(path.join(ROOT, 'core/petri-server/agent-task-store.js'));
const { recordAiUsage } = require(path.join(ROOT, 'core/petri-server/helpers/ai-usage.js'));
const { logMemoryOutbound } = require(path.join(ROOT, 'core/petri-server/helpers/memory/memory-outbound.js'));
const { buildTaskProvenance } = require(path.join(ROOT, 'core/petri-server/helpers/trust/artifact-provenance.js'));
const { createEvidenceBundle, verifyEvidenceBundle, isSafeRelativeArtifactPath } = require(path.join(ROOT, 'core/petri-server/helpers/trust/evidence-bundle.js'));
const { buildTrustOverview } = require(path.join(ROOT, 'core/petri-server/helpers/trust/trust-overview.js'));
const { TOOL_DEFS } = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-defs.js'));

const USER = 'u-p105';
const PROJECT = 'proj-p105';
const CONV = 'conv-p105';
const TASK = 'task-p105-1';
const WORKSPACE = path.join(tmpRoot, 'workspace');
const ARTIFACT = 'artifact.md';
const SECRET = 'synthetic-p105-secret-value-do-not-leak';

function sha(text) { return crypto.createHash('sha256').update(text).digest('hex'); }

sqlite.prepare('INSERT INTO projects (id, name, status, created_at, updated_at, workspace_path, user_id) VALUES (?,?,?,?,?,?,?)')
  .run(PROJECT, 'P105', 'active', '2026-12-15T00:00:00Z', '2026-12-15T00:00:00Z', WORKSPACE, USER);
fs.mkdirSync(WORKSPACE, { recursive: true });
const artifactText = '# 证据自证\n结论：可信。\n';
fs.writeFileSync(path.join(WORKSPACE, ARTIFACT), artifactText, 'utf8');

store.insertAgentTask({
  taskId: TASK,
  userId: USER,
  params: {
    conversationId: CONV,
    context: { projectId: PROJECT },
    messages: [{ role: 'user', content: '请产出 artifact.md（含结论：可信）' }],
  },
});
let seq = 0;
const append = (eventType, payload) => {
  seq += 1;
  store.appendAgentTaskEvent(TASK, seq, eventType, { event: eventType, ...payload });
};
append('tool_call', { name: 'workspace_write', callId: 'call_w1', iteration: 1, args: { path: ARTIFACT, content: artifactText, apiKey: SECRET } });
append('tool_result', {
  name: 'workspace_write', callId: 'call_w1', summary: 'ok',
  toolResult: {
    callId: 'call_w1', tool: 'workspace_write', status: 'success', terminationReason: 'success',
    data: { path: ARTIFACT, sha256: sha(artifactText), sizeBytes: artifactText.length },
    changeDiff: { added: 2, removed: 0, truncated: false, hunks: [{ oldStart: 1, newStart: 1, lines: ['+# 证据自证', '+结论：可信。'] }] },
  },
});
append('permission.resolved', { requestId: 'req-1', tool: 'workspace_write', decision: 'approve', requirement: 'approval', reasonCode: 'write_policy' });
append('harness_approval_tier', { tool: 'workspace_write', tier: 'write', requirement: 'approval', reasonCode: 'write_policy' });
append('harness_artifact_verified', { tool: 'workspace_write', path: ARTIFACT, sha256: sha(artifactText), bytes: artifactText.length, checks: 3 });
recordAiUsage({
  userId: USER, taskId: TASK, kind: 'agent_iter', model: 'deepseek-chat', provider: 'deepseek',
  promptTokens: 200, completionTokens: 60, latencyMs: 500, costCny: 0.001, costStatus: 'estimated',
});
logMemoryOutbound(sqlite, { userId: USER, purpose: 'memory_search_embedding', provider: 'model-gateway', model: 'text-embedding-v3', chars: 12, count: 1, status: 'unavailable' });

after(() => {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* Windows handle delay */ }
});

describe('产物可读来源链（provenance）', () => {
  it('输入/命令/模型/审批/diff/验证/复现 七节齐全，敏感参数脱敏', () => {
    const prov = buildTaskProvenance({ taskId: TASK, userId: USER, artifactPath: ARTIFACT, sqlite });
    assert.equal(prov.ok, true);
    assert.equal(prov.items.length, 1);
    const item = prov.items[0];
    assert.equal(item.path, ARTIFACT);
    assert.equal(item.artifact.verified, true);
    assert.equal(item.artifact.sha256, sha(artifactText));
    assert.match(item.sections.input.userRequest, /artifact\.md/);
    assert.equal(item.sections.commands.length, 1);
    assert.equal(item.sections.commands[0].tool, 'workspace_write');
    assert.equal(item.sections.commands[0].argsSummary.includes(SECRET), false, '命令参数摘要必须脱敏');
    assert.match(item.sections.commands[0].argsSummary, /\[REDACTED\]/);
    assert.equal(item.sections.models.length, 1);
    assert.equal(item.sections.models[0].model, 'deepseek-chat');
    assert.ok(item.sections.approvals.length >= 2);
    assert.equal(item.sections.fileDiff.available, true);
    assert.equal(item.sections.fileDiff.added, 2);
    assert.equal(item.sections.verification.length >= 1, true);
    const steps = item.sourceChain.map((s) => s.step);
    for (const required of ['input', 'command', 'approval', 'model', 'diff', 'verify']) {
      assert.ok(steps.includes(required), `来源链缺 ${required}`);
    }
    assert.ok(Array.isArray(item.reproduction.steps) && item.reproduction.steps.some((s) => s.includes('workspace_write')));
  });

  it('越权/不存在诚实拒绝', () => {
    assert.equal(buildTaskProvenance({ taskId: TASK, userId: 'someone-else', sqlite }).error, 'forbidden');
    assert.equal(buildTaskProvenance({ taskId: 'missing-task', userId: USER, sqlite }).error, 'not_found');
  });
});

describe('证据包导出与离线校验', () => {
  it('导出包含产物内容 + bundleHash；离线校验通过', () => {
    const bundle = createEvidenceBundle({ taskId: TASK, userId: USER, artifactPath: ARTIFACT, sqlite });
    assert.equal(bundle.ok, undefined);
    assert.equal(bundle.kind, 'petri-evidence-bundle');
    assert.equal(bundle.artifacts.length, 1);
    assert.equal(bundle.artifacts[0].content, artifactText);
    assert.equal(bundle.artifacts[0].sha256, sha(artifactText));
    assert.equal(bundle.artifacts[0].contentStatus, 'included');
    assert.ok(/^[a-f0-9]{64}$/.test(bundle.bundleHash));
    const verification = verifyEvidenceBundle(bundle);
    assert.equal(verification.ok, true, JSON.stringify(verification.issues));
    assert.equal(verification.contentChecked, 1);
    assert.equal(verification.checks.some((c) => c.name === 'provenance_readable' && c.ok), true);
    const file = path.join(tmpRoot, 'bundle.json');
    fs.writeFileSync(file, JSON.stringify(bundle));
    const cliOut = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'evidence-bundle-verify.mjs'), file], { cwd: ROOT, encoding: 'utf8' });
    const cliResult = JSON.parse(cliOut);
    assert.equal(cliResult.ok, true);
  });

  it('安全回归：篡改内容/hash/路径穿越/来源链缺失 一律判红', () => {
    const bundle = createEvidenceBundle({ taskId: TASK, userId: USER, artifactPath: ARTIFACT, sqlite });
    const tamperedContent = {
      ...bundle,
      artifacts: [{ ...bundle.artifacts[0], content: `${bundle.artifacts[0].content}篡改` }],
    };
    const v1 = verifyEvidenceBundle(tamperedContent);
    assert.equal(v1.ok, false);
    assert.ok(v1.issues.some((i) => i.name === 'bundle_hash' || i.name === 'artifact_content_integrity'));
    const badHash = { ...bundle, bundleHash: '0'.repeat(64) };
    assert.equal(verifyEvidenceBundle(badHash).ok, false);
    const badPath = {
      ...bundle,
      artifacts: [{ ...bundle.artifacts[0], path: '../escape.txt' }],
    };
    assert.equal(isSafeRelativeArtifactPath('../escape.txt'), false);
    assert.equal(verifyEvidenceBundle(badPath).ok, false);
    const noProv = { ...bundle, provenance: { items: [], sourceChain: [] } };
    assert.equal(verifyEvidenceBundle(noProv).ok, false);
    const file = path.join(tmpRoot, 'tampered.json');
    fs.writeFileSync(file, JSON.stringify(tamperedContent));
    let failed = false;
    try {
      execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'evidence-bundle-verify.mjs'), file], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      failed = true;
      assert.notEqual(error.status, 0);
    }
    assert.equal(failed, true, '篡改证据包 CLI 必须非零退出');
  });
});

describe('信任概览（出网记录 / 凭据 / 权限 / 沙箱）', () => {
  it('三档权限计数 + 凭据状态（无密钥）+ 出网/记忆审计 + 沙箱说明', () => {
    const overview = buildTrustOverview({ userId: USER, sqlite });
    assert.equal(overview.ok, true);
    assert.equal(overview.localFirst, true);
    assert.equal(overview.permissions.total, TOOL_DEFS.length);
    const tiers = overview.permissions.tiers;
    assert.ok(tiers.readAuto > 0 && tiers.writeApproval > 0 && tiers.destructiveConfirm > 0);
    assert.equal(tiers.readAuto + tiers.writeApproval + tiers.destructiveConfirm, TOOL_DEFS.length);
    assert.ok(overview.credentials && typeof overview.credentials.profilesTotal === 'number');
    assert.equal(JSON.stringify(overview.credentials).includes('apiKey'), false);
    assert.equal(JSON.stringify(overview.credentials).includes(SECRET), false);
    assert.ok(overview.outbound.memory.length >= 1);
    assert.equal(overview.outbound.memory[0].purpose, 'memory_search_embedding');
    assert.ok(typeof overview.sandbox.workspaceBoundary === 'string' && overview.sandbox.workspaceBoundary.length > 0);
    assert.ok(typeof overview.sandbox.networkBoundary === 'string' && overview.sandbox.networkBoundary.length > 0);
  });
});

describe('UPG-P1-05 Golden 信任证据门禁', () => {
  it('证据 JSON：11/11 门禁全绿 + 证据包离线校验 + 篡改必红 + 无密钥泄漏', () => {
    const file = path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P1-05-TRUST-PRODUCTIZATION.json');
    assert.ok(fs.existsSync(file), '缺少 UPG-P1-05-TRUST-PRODUCTIZATION.json');
    const ev = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(ev.gates.allPass, true, `门禁失败：${JSON.stringify(ev.gates.failed)}`);
    assert.equal(ev.evidenceBundle.verifyHttp.ok, true);
    assert.equal(ev.evidenceBundle.verifyCli.exitCode, 0);
    assert.ok(ev.provenance.steps.includes('diff'));
    assert.equal(ev.gates.items.some((g) => g.name === 'no_secret_leak' && g.ok), true);
    const bundleFile = path.join(ROOT, ev.evidenceBundle.path);
    assert.ok(fs.existsSync(bundleFile), '缺少 Golden 证据包 JSON');
    assert.equal(verifyEvidenceBundle(JSON.parse(fs.readFileSync(bundleFile, 'utf8'))).ok, true, '验收证据包离线校验必须通过');
  });
});
