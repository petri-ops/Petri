/**
 * EVAL-1 HK-01 — Host SDK 评估门禁与性能/成本基线（OBS-1 口径复用/可复现/红绿样本/opt-in 真实模型保护）。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts', 'host-sdk-eval.mjs');
const BASELINE = path.join(ROOT, 'test', 'host-sdk-eval-baseline.json');
const SCHEMA = path.join(ROOT, 'core', 'packages', 'kernel', 'sdk', 'protocol.v1.schema.json');
const evalMod = await import(pathToFileURL(SCRIPT).href);
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const clone = (value) => JSON.parse(JSON.stringify(value));

function makeGoodReport(baseline) {
  const binding = { ...evalMod.getEvalBinding(), sourceCommit: baseline.binding.sourceCommit };
  const scenarios = Object.entries(baseline.scenarios).map(([id, base]) => ({
    id, ok: true, durationMs: base.medianMs, usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costCNY: 0 }, details: {},
  }));
  return {
    schemaVersion: evalMod.EVAL_SCHEMA_VERSION,
    kind: evalMod.EVAL_REPORT_KIND,
    generatedAt: new Date().toISOString(),
    mode: 'local',
    binding,
    scenarios,
    summary: {
      total: scenarios.length,
      passed: scenarios.length,
      failed: 0,
      successRatePct: 100,
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: baseline.budgets.maxTotalTokens, costCNY: baseline.budgets.maxCostCNY, callsWithUsage: 0 },
      latencyMs: { count: scenarios.length, avgMs: 1, p95Ms: 1, maxMs: 1 },
      observabilitySchemaVersion: 1,
      healthy: true,
      alerts: [],
    },
  };
}

test('EVAL-1 基线与绑定：schema/kind/协议 v1 schema SHA/Node 版本/7 场景齐备且可复现', () => {
  const baseline = readJson(BASELINE);
  const binding = evalMod.getEvalBinding();
  const schemaSha = crypto.createHash('sha256').update(fs.readFileSync(SCHEMA)).digest('hex');
  assert.equal(baseline.schemaVersion, 1);
  assert.equal(baseline.kind, evalMod.EVAL_BASELINE_KIND);
  assert.equal(baseline.mode, 'local');
  assert.equal(baseline.binding.protocolVersion, 1);
  assert.equal(baseline.binding.protocolSchemaSha256, schemaSha);
  assert.equal(baseline.binding.protocolSchemaSha256, 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483');
  assert.equal(baseline.binding.node, process.version, '基线 Node 版本绑定应匹配本机');
  assert.equal(binding.protocolSchemaSha256, baseline.binding.protocolSchemaSha256);
  assert.equal(binding.node, baseline.binding.node);
  assert.ok(typeof binding.sourceCommit === 'string' && binding.sourceCommit.length >= 7);
  const expected = ['protocol_handshake', 'task_flow', 'tool_callback', 'approval_flow', 'cancel_flow', 'reconnect_flow', 'resume_flow'];
  assert.deepEqual(Object.keys(baseline.scenarios).sort(), expected.slice().sort());
  const baselineById = new Map(Object.entries(baseline.scenarios));
  for (const id of expected) {
    const item = baselineById.get(id);
    assert.ok(item, `${id} baseline item missing`);
    assert.equal(item.ok, true, `${id} baseline ok`);
    assert.ok(Number.isFinite(item.medianMs) && item.medianMs >= 0);
    assert.ok(Number.isFinite(item.tolerancePct) && item.tolerancePct >= 0);
    assert.ok(Number.isFinite(item.absoluteSlackMs) && item.absoluteSlackMs >= 0);
  }
  assert.equal(baseline.budgets.minSuccessRatePct, 100);
  assert.ok(baseline.budgets.maxTotalTokens >= 1);
  assert.ok(Number.isFinite(baseline.budgets.maxCostCNY));
  assert.equal(JSON.stringify(baseline).includes('KERNEL_PROTOCOL_TOKEN'), false, '基线不得记录凭据字段');
});

test('EVAL-1 门禁红/绿样本：成功/延迟/成本/令牌/绑定/缺失场景均按阈值判定', () => {
  const baseline = readJson(BASELINE);
  const good = makeGoodReport(baseline);
  const goodResult = evalMod.evaluateEvalGate(good, baseline);
  assert.equal(goodResult.ok, true, JSON.stringify(goodResult.failures));
  assert.deepEqual(goodResult.failures, []);
  assert.deepEqual(goodResult.warnings.filter((item) => item.code === 'source_commit_drift'), []);

  const slow = clone(good);
  const [[firstId, firstBase]] = Object.entries(baseline.scenarios);
  const slowRow = slow.scenarios.find((item) => item.id === firstId);
  slowRow.durationMs = Math.max(60000, firstBase.medianMs + 100000);
  assert.ok(evalMod.evaluateEvalGate(slow, baseline).failures.some((item) => item.code === 'latency_budget_exceeded'));

  const failedScenario = clone(good);
  failedScenario.scenarios[0].ok = false;
  failedScenario.scenarios[0].error = { code: 'boom', message: 'failed' };
  assert.ok(evalMod.evaluateEvalGate(failedScenario, baseline).failures.some((item) => item.code === 'scenario_failed'));

  const overTokens = clone(good);
  overTokens.summary.usage.totalTokens = baseline.budgets.maxTotalTokens + 1;
  assert.ok(evalMod.evaluateEvalGate(overTokens, baseline).failures.some((item) => item.code === 'token_budget_exceeded'));

  const overCost = clone(good);
  overCost.summary.usage.costCNY = 0.01;
  assert.ok(evalMod.evaluateEvalGate(overCost, baseline).failures.some((item) => item.code === 'cost_budget_exceeded'));

  const lowSuccess = clone(good);
  lowSuccess.summary.successRatePct = 50;
  assert.ok(evalMod.evaluateEvalGate(lowSuccess, baseline).failures.some((item) => item.code === 'success_rate_below_min'));

  const missing = clone(good);
  missing.scenarios = missing.scenarios.filter((item) => item.id !== firstId);
  assert.ok(evalMod.evaluateEvalGate(missing, baseline).failures.some((item) => item.code === 'scenario_missing'));

  const wrongSchema = clone(good);
  wrongSchema.binding.protocolSchemaSha256 = '0'.repeat(64);
  assert.ok(evalMod.evaluateEvalGate(wrongSchema, baseline).failures.some((item) => item.code === 'protocol_schema_mismatch'));

  const wrongNode = clone(good);
  wrongNode.binding.node = 'v0.0.0';
  assert.ok(evalMod.evaluateEvalGate(wrongNode, baseline).failures.some((item) => item.code === 'node_version_mismatch'));

  const drift = clone(good);
  drift.binding.sourceCommit = 'deadbeef';
  const driftResult = evalMod.evaluateEvalGate(drift, baseline);
  assert.equal(driftResult.ok, true);
  assert.ok(driftResult.warnings.some((item) => item.code === 'source_commit_drift'));

  assert.equal(evalMod.evaluateEvalGate(good, null).ok, false);
});

test('EVAL-1 CLI 门禁：本地 suite 绿且与 OBS-1 口径一致；超预算红样本失败；真实模型默认 opt-in 拒绝', { timeout: 60000 }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-eval-cli-'));
  try {
    const outGood = path.join(tmp, 'gate-good.json');
    const envNoReal = { ...process.env, HOST_SDK_EVAL_REAL_OPT_IN: '' };
    const good = spawnSync(process.execPath, [SCRIPT, '--gate', `--out=${outGood}`], { cwd: ROOT, encoding: 'utf8', env: envNoReal });
    assert.equal(good.status, 0, good.stderr || good.stdout);
    assert.ok(good.stdout.includes('[eval:host-sdk:gate] PASS'));
    const gate = readJson(outGood);
    assert.equal(gate.kind, evalMod.EVAL_GATE_KIND);
    assert.equal(gate.ok, true);
    assert.equal(gate.failures.length, 0);
    assert.equal(gate.report.kind, evalMod.EVAL_REPORT_KIND);
    assert.equal(gate.report.scenarios.length, 7);
    assert.ok(gate.report.scenarios.every((item) => item.ok === true));
    assert.equal(gate.report.summary.successRatePct, 100);
    assert.equal(gate.report.summary.total, 7);
    assert.equal(gate.report.summary.observabilitySchemaVersion, 1);
    assert.equal(gate.report.observability.schemaVersion, 1);
    assert.equal(gate.report.observability.usage.totalTokens, gate.report.summary.usage.totalTokens, 'summary usage 必须与 OBS-1 snapshot 一致');
    assert.equal(gate.report.observability.usage.costCNY, gate.report.summary.usage.costCNY);
    assert.equal(gate.report.observability.latencyMs.task.p95Ms, gate.report.summary.latencyMs.p95Ms, 'summary latency 必须与 OBS-1 口径一致');
    assert.ok(gate.report.observability.counts.tasks.completed === 7);
    assert.equal(gate.report.binding.protocolSchemaSha256, 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483');
    assert.equal(gate.report.binding.protocolVersion, 1);
    assert.equal(JSON.stringify(gate).includes('KERNEL_PROTOCOL_TOKEN'), false);

    const badBaseline = readJson(BASELINE);
    badBaseline.budgets.maxTotalTokens = 0;
    const badPath = path.join(tmp, 'bad-baseline.json');
    fs.writeFileSync(badPath, `${JSON.stringify(badBaseline, null, 2)}\n`);
    const outBad = path.join(tmp, 'gate-bad.json');
    const bad = spawnSync(process.execPath, [SCRIPT, '--gate', `--baseline=${badPath}`, `--out=${outBad}`], { cwd: ROOT, encoding: 'utf8', env: envNoReal });
    assert.equal(bad.status, 1, bad.stderr || bad.stdout);
    assert.ok(bad.stdout.includes('[eval:host-sdk:gate] FAIL'));
    const badGate = readJson(outBad);
    assert.equal(badGate.ok, false);
    assert.ok(badGate.failures.some((item) => item.code === 'token_budget_exceeded'));

    const denied = spawnSync(process.execPath, [SCRIPT, '--include-real', '--gate'], {
      cwd: ROOT, encoding: 'utf8', env: envNoReal,
    });
    assert.equal(denied.status, 2);
    assert.ok(denied.stderr.includes('HOST_SDK_EVAL_REAL_OPT_IN=1'), '无 owner opt-in 必须拒绝真实模型评测');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
