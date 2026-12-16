#!/usr/bin/env node
/**
 * scripts/host-sdk-release-pin.mjs — REL-1 版本 pin 校验（启动前/发布前 fail-closed）。
 *
 * 校验：代码 commit/tag（record）、Node 绝对路径与已测版本、protocol v1 schema SHA、
 * host-sdk 1.0 freeze 记录与包 exports、EVAL-1 基线绑定/发布门结果。
 * 只读校验/生成本地 release pin record；不发布、不自动改云上配置。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PIN_SCHEMA_VERSION = 1;
export const PIN_MANIFEST_KIND = 'host-sdk-release-pin';
export const PIN_RECORD_KIND = 'host-sdk-release-pin-record';
export const PIN_MANIFEST_PATH = path.join(ROOT, 'test', 'host-sdk-release-pin.json');
const PROTOCOL_SCHEMA_REL = 'host/packages/kernel/sdk/protocol.v1.schema.json';
const PROTOCOL_FREEZE_REL = 'host/packages/kernel/sdk/protocol.v1.freeze.json';
const HOST_SDK_FREEZE_REL = 'host/packages/host-sdk/host-sdk.v1.freeze.json';
const HOST_SDK_PACKAGES = ['host-protocol', 'host-tools', 'host-policy', 'host-runtime', 'host-run-state', 'host-sdk'];
const EVAL_GATE_KIND = 'host-sdk-eval-gate-result';
const EVAL_REPORT_KIND = 'host-sdk-eval-report';

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function parseArgs(argv) {
  const args = new Map();
  let i = 0;
  while (i < argv.length) {
    const arg = argv.at(i);
    if (!arg.startsWith('--')) { i += 1; continue; }
    const eq = arg.indexOf('=');
    if (eq > 0) { args.set(arg.slice(2, eq), arg.slice(eq + 1)); i += 1; continue; }
    const key = arg.slice(2);
    const next = argv.at(i + 1);
    if (next && !next.startsWith('--')) { args.set(key, next); i += 2; }
    else { args.set(key, true); i += 1; }
  }
  return args;
}

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function currentCommit() {
  return git(['rev-parse', 'HEAD']);
}

function resolveRef(ref) {
  if (!ref) return '';
  return git(['rev-parse', '--verify', `${ref}^{commit}`]);
}

export function resolveNodeRuntime(nodeBinInput) {
  const nodeBin = nodeBinInput === undefined || nodeBinInput === null || nodeBinInput === true
    ? process.execPath
    : String(nodeBinInput);
  if (!nodeBin || !path.isAbsolute(nodeBin)) {
    return { ok: false, error: 'node_bin_not_absolute', nodeBin };
  }
  if (!fs.existsSync(nodeBin)) return { ok: false, error: 'node_bin_missing', nodeBin };
  let version = '';
  try {
    version = execFileSync(nodeBin, ['--version'], { encoding: 'utf8' }).trim();
  } catch {
    return { ok: false, error: 'node_bin_unexecutable', nodeBin };
  }
  return { ok: true, absolutePath: path.resolve(nodeBin), version };
}

export function validatePinManifest(manifestPath = PIN_MANIFEST_PATH, options = {}) {
  const failures = [];
  const addFailure = (code, detail) => failures.push({ code, detail: String(detail || '') });
  const manifestPathAbs = path.resolve(manifestPath);
  let manifest = null;
  try {
    manifest = readJson(manifestPathAbs);
  } catch (error) {
    return { ok: false, failures: [{ code: 'manifest_unreadable', detail: error && error.message ? error.message : 'read failed' }], snapshot: null };
  }
  if (!manifest || manifest.schemaVersion !== PIN_SCHEMA_VERSION || manifest.kind !== PIN_MANIFEST_KIND) {
    addFailure('manifest_invalid', 'schemaVersion/kind mismatch');
  }
  const snapshot = {
    protocolVersion: manifest.protocolVersion,
    kernelContractVersion: manifest.kernelContractVersion,
    hostSdkVersion: manifest.hostSdkVersion,
    protocolSchemaSha256: null,
    hostSdkFreezeSha256: null,
    node: null,
    evalBaseline: null,
  };

  const protocolSchemaPath = path.join(ROOT, PROTOCOL_SCHEMA_REL);
  const protocolFreezePath = path.join(ROOT, PROTOCOL_FREEZE_REL);
  const hostSdkFreezePath = path.join(ROOT, HOST_SDK_FREEZE_REL);
  let protocolSchemaSha = '';
  try { protocolSchemaSha = sha256File(protocolSchemaPath); } catch { addFailure('protocol_schema_unreadable', PROTOCOL_SCHEMA_REL); }
  snapshot.protocolSchemaSha256 = protocolSchemaSha;
  if (manifest.protocolVersion !== 1) addFailure('protocol_version_invalid', `manifest=${manifest.protocolVersion}`);
  if (manifest.kernelContractVersion !== 1) addFailure('kernel_contract_invalid', `manifest=${manifest.kernelContractVersion}`);
  if (manifest.hostSdkVersion !== '1.0.0') addFailure('host_sdk_version_invalid', `manifest=${manifest.hostSdkVersion}`);
  if (protocolSchemaSha && manifest.protocolSchemaSha256 !== protocolSchemaSha) {
    addFailure('protocol_schema_sha_mismatch', `manifest=${manifest.protocolSchemaSha256} actual=${protocolSchemaSha}`);
  }
  if (protocolSchemaSha !== 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483') {
    addFailure('protocol_schema_not_frozen_sha', protocolSchemaSha);
  }
  try {
    const protocolFreeze = readJson(protocolFreezePath);
    if (protocolFreeze.schemaSha256 !== protocolSchemaSha) addFailure('protocol_freeze_sha_mismatch', String(protocolFreeze.schemaSha256));
  } catch {
    addFailure('protocol_freeze_unreadable', PROTOCOL_FREEZE_REL);
  }

  let hostSdkFreeze = null;
  let hostSdkFreezeSha = '';
  try {
    hostSdkFreezeSha = sha256File(hostSdkFreezePath);
    hostSdkFreeze = readJson(hostSdkFreezePath);
  } catch {
    addFailure('host_sdk_freeze_unreadable', HOST_SDK_FREEZE_REL);
  }
  snapshot.hostSdkFreezeSha256 = hostSdkFreezeSha;
  if (manifest.hostSdkFreezeSha256 !== hostSdkFreezeSha) {
    addFailure('host_sdk_freeze_sha_mismatch', `manifest=${manifest.hostSdkFreezeSha256} actual=${hostSdkFreezeSha}`);
  }
  if (hostSdkFreeze) {
    if (hostSdkFreeze.status !== 'frozen') addFailure('host_sdk_freeze_not_frozen', String(hostSdkFreeze.status));
    if (hostSdkFreeze.hostSdkVersion !== '1.0.0' || hostSdkFreeze.apiVersion !== 1 || hostSdkFreeze.protocolVersion !== 1 || hostSdkFreeze.kernelContractVersion !== 1) {
      addFailure('host_sdk_freeze_version_invalid', `version=${hostSdkFreeze.hostSdkVersion}`);
    }
    if (hostSdkFreeze.protocolSchemaSha256 !== protocolSchemaSha) addFailure('host_sdk_freeze_protocol_mismatch', String(hostSdkFreeze.protocolSchemaSha256));
    if (!Array.isArray(hostSdkFreeze.packages) || hostSdkFreeze.packages.length !== HOST_SDK_PACKAGES.length) {
      addFailure('host_sdk_freeze_packages_invalid', String(Array.isArray(hostSdkFreeze.packages) ? hostSdkFreeze.packages.length : 'non-array'));
    } else {
      const frozenNames = hostSdkFreeze.packages.map((item) => item && item.name).sort();
      const expectedNames = HOST_SDK_PACKAGES.map((name) => `@petri/${name}`).sort();
      if (JSON.stringify(frozenNames) !== JSON.stringify(expectedNames)) addFailure('host_sdk_freeze_package_names', frozenNames.join(','));
      for (const item of hostSdkFreeze.packages) {
        if (!item || typeof item.path !== 'string') { addFailure('host_sdk_freeze_package_invalid', 'missing path'); continue; }
        try {
          const pkgRel = item.path.replace(/^core\/packages\//, 'host/packages/');
          const pkg = readJson(path.join(ROOT, pkgRel, 'package.json'));
          if (pkg.name !== item.name || pkg.version !== item.version || pkg.private !== true) {
            addFailure('host_sdk_package_mismatch', `${item.name} pkg=${pkg.version} frozen=${item.version}`);
          }
          const mod = require(path.join(ROOT, pkgRel, 'index.js'));
          const actualExports = Object.keys(mod).sort();
          const frozenExports = Array.isArray(item.exports) ? item.exports.slice().sort() : [];
          if (JSON.stringify(actualExports) !== JSON.stringify(frozenExports)) {
            addFailure('host_sdk_package_exports_mismatch', item.name);
          }
        } catch (error) {
          addFailure('host_sdk_package_unreadable', `${item.name}: ${error && error.message ? error.message : 'error'}`);
        }
      }
    }
  }

  const runtime = resolveNodeRuntime(options.nodeBin);
  if (!runtime.ok) addFailure(runtime.error, String(runtime.nodeBin || ''));
  else {
    snapshot.node = { absolutePath: runtime.absolutePath, version: runtime.version };
    const nodePolicy = manifest.node && typeof manifest.node === 'object' ? manifest.node : {};
    const tested = Array.isArray(nodePolicy.testedVersions) ? nodePolicy.testedVersions.map(String) : [];
    const major = Number(String(runtime.version).replace(/^v/, '').split('.')[0]);
    if (!tested.includes(runtime.version)) addFailure('node_version_not_tested', `${runtime.version}; tested=${tested.join(',')}`);
    if (!Number.isFinite(major) || major < Number(nodePolicy.minMajor || 24)) addFailure('node_major_too_old', runtime.version);
  }

  const evalBaselineRel = manifest.evalBaseline && typeof manifest.evalBaseline.path === 'string'
    ? manifest.evalBaseline.path
    : 'test/host-sdk-eval-baseline.json';
  const evalBaselinePath = path.join(ROOT, evalBaselineRel);
  try {
    const baseline = readJson(evalBaselinePath);
    const baselineSha = sha256File(evalBaselinePath);
    const bindingSha = baseline.binding && baseline.binding.protocolSchemaSha256 ? String(baseline.binding.protocolSchemaSha256) : null;
    snapshot.evalBaseline = {
      path: evalBaselineRel, sha256: baselineSha, schemaVersion: baseline.schemaVersion, kind: baseline.kind,
      bindingProtocolSchemaSha256: bindingSha,
    };
    if (baseline.schemaVersion !== PIN_SCHEMA_VERSION || baseline.kind !== 'host-sdk-eval-baseline') addFailure('eval_baseline_invalid', evalBaselineRel);
    if (!bindingSha || bindingSha !== protocolSchemaSha) addFailure('eval_baseline_schema_mismatch', String(bindingSha));
    if (!baseline.budgets || baseline.budgets.minSuccessRatePct !== 100) addFailure('eval_baseline_budgets_invalid', 'minSuccessRatePct');
    if (manifest.evalBaseline && manifest.evalBaseline.kind && manifest.evalBaseline.kind !== baseline.kind) addFailure('eval_baseline_kind_mismatch', String(baseline.kind));
  } catch (error) {
    addFailure('eval_baseline_unreadable', `${evalBaselineRel}: ${error && error.message ? error.message : 'error'}`);
  }

  if (manifest.runbook && !fs.existsSync(path.join(ROOT, manifest.runbook))) {
    addFailure('runbook_missing', manifest.runbook);
  }
  if (options.commit) {
    const head = currentCommit();
    if (!head) addFailure('git_head_unavailable', 'not a git worktree');
    else if (head !== String(options.commit)) addFailure('commit_mismatch', `expected=${options.commit} actual=${head}`);
  }
  return { ok: failures.length === 0, failures, manifestPath: manifestPathAbs, manifestSha256: sha256File(manifestPathAbs), snapshot };
}

function validateEvalGateResult(gate, snapshot) {
  const failures = [];
  if (!gate || gate.kind !== EVAL_GATE_KIND || gate.schemaVersion !== 1) {
    failures.push({ code: 'eval_gate_invalid', detail: 'required host-sdk-eval-gate-result v1' });
    return { failures, summary: null };
  }
  if (gate.ok !== true || (Array.isArray(gate.failures) && gate.failures.length > 0)) {
    failures.push({ code: 'eval_gate_failed', detail: `ok=${gate.ok} failures=${Array.isArray(gate.failures) ? gate.failures.length : '?'}` });
  }
  const report = gate.report;
  if (!report || report.kind !== EVAL_REPORT_KIND || report.schemaVersion !== 1) {
    failures.push({ code: 'eval_gate_report_invalid', detail: 'missing report' });
    return { failures, summary: null };
  }
  const reportSchema = report.binding && report.binding.protocolSchemaSha256 ? String(report.binding.protocolSchemaSha256) : '';
  if (reportSchema !== snapshot.protocolSchemaSha256) failures.push({ code: 'eval_gate_protocol_mismatch', detail: reportSchema });
  if (!report.ok && report.ok !== true) failures.push({ code: 'eval_gate_report_not_ok', detail: 'report.ok' });
  const summary = {
    ok: gate.ok === true,
    kind: gate.kind,
    protocolSchemaSha256: reportSchema,
    scenarios: Array.isArray(report.scenarios) ? report.scenarios.length : 0,
    successRatePct: report.summary ? report.summary.successRatePct : null,
    totalTokens: report.summary && report.summary.usage ? report.summary.usage.totalTokens : null,
    costCNY: report.summary && report.summary.usage ? report.summary.usage.costCNY : null,
    p95Ms: report.summary && report.summary.latencyMs ? report.summary.latencyMs.p95Ms : null,
  };
  return { failures, summary };
}

export function buildReleaseRecord(options = {}) {
  const manifestResult = validatePinManifest(options.manifestPath || PIN_MANIFEST_PATH, { nodeBin: options.nodeBin });
  if (!manifestResult.ok) return { ok: false, failures: manifestResult.failures };
  const commit = currentCommit();
  if (!commit) return { ok: false, failures: [{ code: 'git_head_unavailable', detail: 'not a git worktree' }] };
  let tag = options.tag ? String(options.tag) : null;
  if (tag) {
    const tagCommit = resolveRef(`refs/tags/${tag}`);
    if (!tagCommit) return { ok: false, failures: [{ code: 'tag_not_found', detail: tag }] };
    if (tagCommit !== commit) return { ok: false, failures: [{ code: 'tag_commit_mismatch', detail: `tag=${tag} tagCommit=${tagCommit} head=${commit}` }] };
  }
  const gatePath = options.gateResultPath ? path.resolve(options.gateResultPath) : null;
  if (!gatePath || !fs.existsSync(gatePath)) {
    return { ok: false, failures: [{ code: 'eval_gate_result_missing', detail: String(options.gateResultPath || '') }] };
  }
  let gate = null;
  try { gate = readJson(gatePath); } catch (error) {
    return { ok: false, failures: [{ code: 'eval_gate_result_unreadable', detail: error && error.message ? error.message : 'read failed' }] };
  }
  const gateResult = validateEvalGateResult(gate, manifestResult.snapshot);
  if (gateResult.failures.length > 0) return { ok: false, failures: gateResult.failures };
  const runtime = resolveNodeRuntime(options.nodeBin);
  const record = {
    schemaVersion: PIN_SCHEMA_VERSION,
    kind: PIN_RECORD_KIND,
    status: 'pinned',
    generatedAt: new Date().toISOString(),
    manifest: { path: path.relative(ROOT, manifestResult.manifestPath).split(path.sep).join('/'), sha256: manifestResult.manifestSha256 },
    code: { commit, tag, ref: tag || commit },
    node: { absolutePath: runtime.absolutePath, version: runtime.version },
    protocolVersion: manifestResult.snapshot.protocolVersion,
    kernelContractVersion: manifestResult.snapshot.kernelContractVersion,
    hostSdkVersion: manifestResult.snapshot.hostSdkVersion,
    protocolSchemaSha256: manifestResult.snapshot.protocolSchemaSha256,
    hostSdkFreezeSha256: manifestResult.snapshot.hostSdkFreezeSha256,
    evalBaseline: manifestResult.snapshot.evalBaseline,
    evalGate: gateResult.summary,
  };
  return { ok: true, failures: [], record };
}

export function validateReleaseRecord(recordPath, options = {}) {
  const failures = [];
  const addFailure = (code, detail) => failures.push({ code, detail: String(detail || '') });
  let record = null;
  try { record = readJson(path.resolve(recordPath)); } catch (error) {
    return { ok: false, failures: [{ code: 'record_unreadable', detail: error && error.message ? error.message : 'read failed' }] };
  }
  if (!record || record.schemaVersion !== PIN_SCHEMA_VERSION || record.kind !== PIN_RECORD_KIND || record.status !== 'pinned') {
    addFailure('record_invalid', 'schemaVersion/kind/status mismatch');
  }
  const manifestPath = options.manifestPath || PIN_MANIFEST_PATH;
  const manifestResult = validatePinManifest(manifestPath, { nodeBin: options.nodeBin });
  let manifestSha = '';
  try { manifestSha = sha256File(path.resolve(manifestPath)); } catch { manifestSha = ''; }
  if (record.manifest && record.manifest.sha256 && record.manifest.sha256 !== manifestSha) {
    addFailure('manifest_sha_changed_since_pin', `${record.manifest.sha256} != ${manifestSha}`);
  }
  if (!manifestResult.ok) for (const failure of manifestResult.failures) addFailure(`env_${failure.code}`, failure.detail);
  const snapshot = manifestResult.snapshot || {};

  const requestedCommit = options.commit ? String(options.commit) : '';
  const head = currentCommit();
  const actualCommit = requestedCommit || head;
  if (!actualCommit) addFailure('commit_unavailable', 'provide --commit or run inside git worktree');
  else if (!record.code || record.code.commit !== actualCommit) addFailure('commit_mismatch', `record=${record.code && record.code.commit} actual=${actualCommit}`);
  if (record.code && record.code.tag) {
    const tagCommit = resolveRef(`refs/tags/${record.code.tag}`);
    if (!tagCommit) addFailure('tag_unresolvable', String(record.code.tag));
    else if (tagCommit !== record.code.commit) addFailure('tag_commit_mismatch', `tag=${record.code.tag} commit=${tagCommit}`);
  }

  const runtime = resolveNodeRuntime(options.nodeBin);
  if (!runtime.ok) addFailure(runtime.error, String(runtime.nodeBin || ''));
  else if (record.node) {
    if (record.node.version !== runtime.version) addFailure('record_node_version_mismatch', `record=${record.node.version} actual=${runtime.version}`);
    if (record.node.absolutePath !== runtime.absolutePath) addFailure('record_node_path_mismatch', `record=${record.node.absolutePath} actual=${runtime.absolutePath}`);
  }
  const compareField = (name, expected, actual) => {
    if (expected === undefined || expected !== actual) addFailure(`record_${name}_mismatch`, `record=${expected} actual=${actual}`);
  };
  compareField('protocolVersion', record.protocolVersion, snapshot.protocolVersion);
  compareField('kernelContractVersion', record.kernelContractVersion, snapshot.kernelContractVersion);
  compareField('hostSdkVersion', record.hostSdkVersion, snapshot.hostSdkVersion);
  compareField('protocolSchemaSha256', record.protocolSchemaSha256, snapshot.protocolSchemaSha256);
  compareField('hostSdkFreezeSha256', record.hostSdkFreezeSha256, snapshot.hostSdkFreezeSha256);
  const evalBaseline = record.evalBaseline;
  if (!evalBaseline || !snapshot.evalBaseline) addFailure('record_eval_baseline_missing', '');
  else {
    if (evalBaseline.sha256 !== snapshot.evalBaseline.sha256) addFailure('eval_baseline_sha_changed', '');
    if (evalBaseline.bindingProtocolSchemaSha256 !== snapshot.evalBaseline.bindingProtocolSchemaSha256) addFailure('eval_baseline_binding_mismatch', '');
  }
  const gate = record.evalGate;
  if (!gate || gate.ok !== true || gate.protocolSchemaSha256 !== snapshot.protocolSchemaSha256) {
    addFailure('record_eval_gate_invalid', `ok=${gate && gate.ok}`);
  }
  if (gate && (Number(gate.successRatePct) < 100 || gate.scenarios !== 7)) {
    addFailure('record_eval_gate_scope_invalid', `scenarios=${gate.scenarios} success=${gate.successRatePct}`);
  }
  return { ok: failures.length === 0, failures, record, snapshot };
}

function parseNodeBinArg(args) {
  const value = args.get('node-bin');
  return typeof value === 'string' ? value : undefined;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const jsonMode = args.get('json') === true;
  const manifestPath = typeof args.get('manifest') === 'string' ? path.resolve(args.get('manifest')) : PIN_MANIFEST_PATH;
  const nodeBin = parseNodeBinArg(args);
  try {
    if (args.get('write-record') === true) {
      const out = typeof args.get('out') === 'string' ? path.resolve(args.get('out')) : '';
      const gateResultPath = typeof args.get('eval-gate-result') === 'string' ? args.get('eval-gate-result') : '';
      if (!out || !gateResultPath) {
        process.stderr.write('[release:host-sdk:pin] --write-record requires --out and --eval-gate-result\n');
        process.exitCode = 2;
        return;
      }
      const result = buildReleaseRecord({ manifestPath, nodeBin, gateResultPath, tag: typeof args.get('tag') === 'string' ? args.get('tag') : null });
      if (!result.ok) {
        if (jsonMode) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        else for (const failure of result.failures) process.stderr.write(`[release:host-sdk:pin] FAIL ${failure.code}: ${failure.detail}\n`);
        process.exitCode = 1;
        return;
      }
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, `${JSON.stringify(result.record, null, 2)}\n`);
      if (jsonMode) process.stdout.write(`${JSON.stringify({ ok: true, record: result.record, out }, null, 2)}\n`);
      else process.stdout.write(`[release:host-sdk:pin] record written ${out} (commit=${result.record.code.ref} node=${result.record.node.version} schema=${result.record.protocolSchemaSha256.slice(0, 12)}…)\n`);
      return;
    }
    if (typeof args.get('record') === 'string') {
      const result = validateReleaseRecord(args.get('record'), { manifestPath, nodeBin, commit: typeof args.get('commit') === 'string' ? args.get('commit') : '' });
      if (jsonMode) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      else if (result.ok) process.stdout.write(`[release:host-sdk:pin] PASS record verified (commit=${result.record.code.ref} node=${result.record.node.version})\n`);
      else for (const failure of result.failures) process.stderr.write(`[release:host-sdk:pin] FAIL ${failure.code}: ${failure.detail}\n`);
      process.exitCode = result.ok ? 0 : 1;
      return;
    }
    const result = validatePinManifest(manifestPath, { nodeBin, commit: typeof args.get('commit') === 'string' ? args.get('commit') : '' });
    if (jsonMode) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    else if (result.ok) process.stdout.write(`[release:host-sdk:pin] PASS (node=${result.snapshot.node.version} schema=${result.snapshot.protocolSchemaSha256.slice(0, 12)}… freeze=${result.snapshot.hostSdkFreezeSha256.slice(0, 12)}…)\n`);
    else for (const failure of result.failures) process.stderr.write(`[release:host-sdk:pin] FAIL ${failure.code}: ${failure.detail}\n`);
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    process.stderr.write(`[release:host-sdk:pin] error: ${error && error.message ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
