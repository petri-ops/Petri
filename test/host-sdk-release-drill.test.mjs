/**
 * REL-1 HK-01 — 版本 pin 校验（fail-closed）、灰度高程/服务回滚/state 快照回滚本地演练。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PIN_SCRIPT = path.join(ROOT, 'scripts', 'host-sdk-release-pin.mjs');
const DRILL_SCRIPT = path.join(ROOT, 'scripts', 'host-sdk-release-drill.mjs');
const MANIFEST = path.join(ROOT, 'test', 'host-sdk-release-pin.json');
const pinMod = await import(pathToFileURL(PIN_SCRIPT).href);
const drillMod = await import(pathToFileURL(DRILL_SCRIPT).href);
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
const tempDir = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

function runScript(script, args, env = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, HOST_SDK_EVAL_REAL_OPT_IN: '', ...env },
  });
}

test('REL-1 pin manifest：版本/schema/freeze/Node/EVAL-1 基线绑定 PASS，错 env fail-closed', () => {
  const manifest = readJson(MANIFEST);
  assert.equal(manifest.protocolSchemaSha256, 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483');
  assert.equal(manifest.hostSdkVersion, '1.0.0');
  assert.equal(manifest.protocolVersion, 1);
  assert.ok(manifest.node.testedVersions.includes(process.version));
  const result = pinMod.validatePinManifest(MANIFEST);
  assert.equal(result.ok, true, JSON.stringify(result.failures));
  assert.equal(result.snapshot.node.version, process.version);
  assert.equal(result.snapshot.node.absolutePath, path.resolve(process.execPath));
  assert.equal(result.snapshot.hostSdkFreezeSha256, manifest.hostSdkFreezeSha256);
  assert.equal(result.snapshot.evalBaseline.bindingProtocolSchemaSha256, manifest.protocolSchemaSha256);

  const cli = runScript(PIN_SCRIPT, ['--json']);
  assert.equal(cli.status, 0, cli.stderr || cli.stdout);
  assert.equal(JSON.parse(cli.stdout).ok, true);

  const wrongCommit = runScript(PIN_SCRIPT, ['--commit', '0000000000000000000000000000000000000000']);
  assert.equal(wrongCommit.status, 1);
  assert.ok(wrongCommit.stderr.includes('commit_mismatch'));

  const relativeNode = pinMod.resolveNodeRuntime('node');
  assert.equal(relativeNode.ok, false);
  assert.equal(relativeNode.error, 'node_bin_not_absolute');
  const missingNode = pinMod.resolveNodeRuntime('/definitely/not/a/node/bin');
  assert.equal(missingNode.ok, false);
  assert.equal(missingNode.error, 'node_bin_missing');

  const tmp = tempDir('petri-rel-pin-neg-');
  try {
    const badSchemaManifest = { ...manifest, protocolSchemaSha256: '0'.repeat(64), runbook: null };
    const p1 = path.join(tmp, 'm-bad-schema.json');
    writeJson(p1, badSchemaManifest);
    const r1 = pinMod.validatePinManifest(p1);
    assert.equal(r1.ok, false);
    assert.ok(r1.failures.some((item) => item.code === 'protocol_schema_sha_mismatch'));

    const badFreezeManifest = { ...manifest, hostSdkFreezeSha256: '1'.repeat(64), runbook: null };
    const p2 = path.join(tmp, 'm-bad-freeze.json');
    writeJson(p2, badFreezeManifest);
    const r2 = pinMod.validatePinManifest(p2);
    assert.equal(r2.ok, false);
    assert.ok(r2.failures.some((item) => item.code === 'host_sdk_freeze_sha_mismatch'));

    const badNodeManifest = { ...manifest, node: { minMajor: 24, testedVersions: ['v0.0.0'] }, runbook: null };
    const p3 = path.join(tmp, 'm-bad-node.json');
    writeJson(p3, badNodeManifest);
    const r3 = pinMod.validatePinManifest(p3);
    assert.equal(r3.ok, false);
    assert.ok(r3.failures.some((item) => item.code === 'node_version_not_tested'));

    const badEvalManifest = { ...manifest, evalBaseline: { ...manifest.evalBaseline, path: 'test/missing-eval-baseline.json' }, runbook: null };
    const p4 = path.join(tmp, 'm-bad-eval.json');
    writeJson(p4, badEvalManifest);
    const r4 = pinMod.validatePinManifest(p4);
    assert.equal(r4.ok, false);
    assert.ok(r4.failures.some((item) => item.code === 'eval_baseline_unreadable'));

    const badRunbookManifest = { ...manifest, runbook: 'docs/missing-runbook.md' };
    const p5 = path.join(tmp, 'm-bad-runbook.json');
    writeJson(p5, badRunbookManifest);
    const r5 = pinMod.validatePinManifest(p5);
    assert.equal(r5.ok, false);
    assert.ok(r5.failures.some((item) => item.code === 'runbook_missing'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('REL-1 pin record：写记录需 EVAL-1 gate 通过；记录校验对 commit/tag/Node/schema/evalGate 篡改 fail-closed', { timeout: 60000 }, () => {
  const tmp = tempDir('petri-rel-record-');
  try {
    const gatePath = path.join(tmp, 'eval-gate.json');
    const evalGate = runScript(path.join(ROOT, 'scripts', 'host-sdk-eval.mjs'), ['--gate', `--out=${gatePath}`]);
    assert.equal(evalGate.status, 0, evalGate.stderr || evalGate.stdout);
    const gate = readJson(gatePath);
    assert.equal(gate.ok, true);

    const recordPath = path.join(tmp, 'release-pin-record.json');
    const write = runScript(PIN_SCRIPT, ['--write-record', `--out=${recordPath}`, `--eval-gate-result=${gatePath}`]);
    assert.equal(write.status, 0, write.stderr || write.stdout);
    const record = readJson(recordPath);
    assert.equal(record.kind, pinMod.PIN_RECORD_KIND);
    assert.equal(record.protocolSchemaSha256, 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483');
    assert.equal(record.node.version, process.version);
    assert.equal(record.node.absolutePath, path.resolve(process.execPath));
    assert.equal(record.evalGate.ok, true);
    assert.equal(record.evalGate.scenarios, 7);
    assert.equal(record.evalGate.successRatePct, 100);
    assert.ok(record.code.commit && record.code.commit.length >= 7);
    assert.equal(JSON.stringify(record).includes('HOST_SDK_EVAL_REAL'), false);
    assert.equal(JSON.stringify(record).includes('KERNEL_PROTOCOL_TOKEN'), false);

    const check = pinMod.validateReleaseRecord(recordPath);
    assert.equal(check.ok, true, JSON.stringify(check.failures));
    const cliCheck = runScript(PIN_SCRIPT, ['--record', recordPath]);
    assert.equal(cliCheck.status, 0, cliCheck.stderr || cliCheck.stdout);

    const tamper = (mutate) => {
      const copy = JSON.parse(JSON.stringify(record));
      mutate(copy);
      const file = path.join(tmp, `tamper-${Math.random().toString(36).slice(2)}.json`);
      writeJson(file, copy);
      const result = pinMod.validateReleaseRecord(file);
      assert.equal(result.ok, false);
      return result.failures.map((item) => item.code);
    };
    assert.ok(tamper((r) => { r.code.commit = '0000000000000000000000000000000000000000'; }).includes('commit_mismatch'));
    assert.ok(tamper((r) => { r.code.tag = 'no-such-tag'; }).includes('tag_unresolvable'));
    assert.ok(tamper((r) => { r.node.version = 'v0.0.0'; }).includes('record_node_version_mismatch'));
    assert.ok(tamper((r) => { r.node.absolutePath = '/opt/petri/node-v24/bin/node'; }).includes('record_node_path_mismatch'));
    assert.ok(tamper((r) => { r.protocolSchemaSha256 = '0'.repeat(64); }).includes('record_protocolSchemaSha256_mismatch'));
    assert.ok(tamper((r) => { r.evalGate.ok = false; }).includes('record_eval_gate_invalid'));
    assert.ok(tamper((r) => { r.evalBaseline.sha256 = '0'.repeat(64); }).includes('eval_baseline_sha_changed'));

    const badGatePath = path.join(tmp, 'bad-gate.json');
    const badGate = JSON.parse(JSON.stringify(gate));
    badGate.ok = false;
    badGate.failures = [{ code: 'token_budget_exceeded', detail: 'red sample' }];
    writeJson(badGatePath, badGate);
    const recordFromBad = path.join(tmp, 'bad-record.json');
    const badWrite = runScript(PIN_SCRIPT, ['--write-record', `--out=${recordFromBad}`, `--eval-gate-result=${badGatePath}`]);
    assert.equal(badWrite.status, 1);
    assert.ok(badWrite.stderr.includes('eval_gate_failed'));
    assert.equal(fs.existsSync(recordFromBad), false);

    const missingGate = runScript(PIN_SCRIPT, ['--write-record', `--out=${path.join(tmp, 'missing-gate-record.json')}`, `--eval-gate-result=${path.join(tmp, 'missing.json')}`]);
    assert.equal(missingGate.status, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('REL-1 本地演练：EVAL gate→pin→canary→full→服务/客户端回滚→state 快照回滚，任务/state 保留', { timeout: 120000 }, () => {
  const tmp = tempDir('petri-rel-drill-test-');
  try {
    assert.equal(drillMod.isCanaryAllowed({ stage: 'canary', allowList: ['127.0.0.1'] }, '127.0.0.1'), true);
    assert.equal(drillMod.isCanaryAllowed({ stage: 'canary', allowList: ['127.0.0.1'] }, '198.51.100.7'), false);
    assert.equal(drillMod.isCanaryAllowed({ stage: 'full', allowList: ['*'] }, '198.51.100.7'), true);

    const run = runScript(DRILL_SCRIPT, [`--out=${tmp}`]);
    assert.equal(run.status, 0, run.stderr || run.stdout);
    assert.ok(run.stdout.includes('[release:host-sdk:drill] PASS'));
    for (const file of ['RELEASE-PIN-RECORD.json', 'EVAL-GATE-RESULT.json', 'RELEASE-DRILL-RESULT.json']) {
      assert.equal(fs.existsSync(path.join(tmp, file)), true, `${file} missing`);
    }
    const result = readJson(path.join(tmp, 'RELEASE-DRILL-RESULT.json'));
    assert.equal(result.kind, 'host-sdk-release-drill-result');
    assert.equal(result.status, 'passed');
    assert.equal(result.ok, true);
    assert.deepEqual(result.stages.map((item) => item.name), [
      'eval_gate', 'release_pin', 'canary_to_full', 'deploy_rel_b', 'service_and_client_rollback', 'state_snapshot_rollback',
    ]);
    assert.equal(result.evalGate.ok, true);
    assert.equal(result.evalGate.scenarios, 7);
    assert.equal(result.pin.ok, true);
    assert.equal(result.pin.protocolSchemaSha256, 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483');
    assert.equal(result.pin.hostSdkVersion, '1.0.0');
    assert.equal(result.canary.stages[0].localSourceHttpStatus, 403);
    assert.equal(result.canary.stages[1].localSourceHttpStatus, 200);
    assert.equal(result.canary.stages[1].rpcDescribeStatus, 200);
    assert.equal(result.canary.stages[2].localSourceHttpStatus, 200);
    assert.equal(result.canary.pureChecks.canaryDeniesExternal, false);
    assert.equal(result.canary.pureChecks.fullAllowsExternal, true);
    assert.equal(result.serviceRollback.ok, true);
    assert.equal(result.serviceRollback.pidSwitched, true);
    assert.equal(result.serviceRollback.currentAfterRollback, result.serviceRollback.previousRelease);
    assert.deepEqual(result.serviceRollback.tasksRetained, ['rel-task-1', 'rel-task-2']);
    assert.equal(result.clientRollback.ok, true);
    assert.equal(result.stateSnapshotRollback.ok, true);
    assert.deepEqual(result.stateSnapshotRollback.tasksAfterRestore, ['rel-task-1']);
    assert.equal(result.stateSnapshotRollback.resumedServiceTaskStatus, 'completed');
    assert.deepEqual(result.stateTasks.afterReleaseA, ['rel-task-1']);
    assert.deepEqual(result.stateTasks.afterReleaseB, ['rel-task-1', 'rel-task-2']);
    assert.deepEqual(result.stateTasks.afterStateSnapshotRestore, ['rel-task-1']);
    const recordText = fs.readFileSync(path.join(tmp, 'RELEASE-PIN-RECORD.json'), 'utf8');
    const drillText = fs.readFileSync(path.join(tmp, 'RELEASE-DRILL-RESULT.json'), 'utf8');
    for (const text of [recordText, drillText]) {
      assert.equal(text.includes('KERNEL_PROTOCOL_TOKEN'), false);
      assert.equal(text.includes('Bearer '), false);
    }
    const pkg = readJson(path.join(ROOT, 'package.json'));
    assert.ok(pkg.scripts['release:host-sdk:pin']);
    assert.ok(pkg.scripts['release:host-sdk:drill']);
    const runbook = fs.readFileSync(path.join(ROOT, 'docs', 'rel-1-host-sdk-version-pin-canary-rollback-2026-12-15.md'), 'utf8');
    for (const expected of ['systemctl restart petri-kernel-protocol', 'ln -sfn /opt/petri/releases/', 'nginx -t && systemctl reload nginx', 'state.json', 'release:host-sdk:drill']) {
      assert.ok(runbook.includes(expected), `runbook missing ${expected}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
