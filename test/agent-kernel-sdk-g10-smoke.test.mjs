/**
 * KERNEL-SDK-G10-LOCAL-ENDPOINT-SMOKE HK-01 — 本地 DeepSeek OpenAI-compatible 端点 smoke 元数据证据与密钥零泄漏。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readEvidenceText } from '../scripts/asset-archive.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const EVIDENCE_REL = 'acceptance/agent-kernel-sdk-g10-smoke/KERNEL-SDK-G10-SMOKE.json';
const SCRIPT_REL = 'scripts/agent-kernel-sdk-g10-smoke.mjs';

test('G-10 本地端点 smoke：元数据证据字段完整且成功记录', () => {
  const evidence = JSON.parse(read(EVIDENCE_REL));
  assert.equal(evidence.schemaVersion, 1);
  assert.equal(evidence.kind, 'kernel-sdk-g10-local-smoke-evidence');
  assert.equal(evidence.workPackage, 'KERNEL-SDK-G10-LOCAL-ENDPOINT-SMOKE');
  assert.equal(evidence.decision, 'C');
  assert.deepEqual(evidence.profile, {
    id: 'deepseek-chat',
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
  });
  assert.equal(evidence.credential.source, "credential-store.get('deepseek')");
  assert.equal(evidence.credential.provided, true);
  assert.equal(evidence.credential.redacted, true);
  assert.equal(evidence.credential.persisted, false);
  assert.equal(evidence.result.ok, true);
  assert.equal(evidence.result.status, 'completed');
  assert.equal(evidence.result.exitCode, 0);
  assert.equal(evidence.result.steps, 1);
  assert.equal(evidence.result.toolCalls, 0);
  assert.ok(Number.isFinite(evidence.result.durationMs) && evidence.result.durationMs > 0);
  assert.ok(evidence.result.usage && evidence.result.usage.inputTokens > 0);
  assert.ok(evidence.result.usage.outputTokens > 0);
  assert.equal(evidence.external.networkCall, true);
  assert.equal(evidence.external.succeeded, true);
});

test('G-10 本地端点 smoke：证据与脚本无密钥/密文/Authorization 泄漏', () => {
  const evidenceRaw = read(EVIDENCE_REL);
  assert.doesNotMatch(evidenceRaw, /enc:v1:/, 'evidence 不得含凭据密文');
  assert.doesNotMatch(evidenceRaw, /\bsk-[A-Za-z0-9_-]{8,}\b/, 'evidence 不得含 API key');
  assert.doesNotMatch(evidenceRaw, /Bearer\s+[A-Za-z0-9._~+/=-]+/i, 'evidence 不得含 Authorization');
  assert.equal(evidenceRaw.includes('"apiKey"'), false, 'evidence 不得写 apiKey 字段');
  const script = read(SCRIPT_REL);
  assert.match(script, /credential-store\.js/);
  assert.match(script, /credentialStore\.get\('deepseek'\)/);
  assert.match(script, /KERNEL_CLI_API_KEY: secret/);
  assert.match(script, /secret = ''/);
  assert.match(script, /fs\.rmSync\(tmp/);
  assert.equal(script.includes('console.log(secret'), false, '脚本不得打印密钥');
  assert.doesNotMatch(script, /\bsk-[A-Za-z0-9_-]{8,}\b/);
});
