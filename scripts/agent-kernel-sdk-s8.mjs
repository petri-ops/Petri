#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-s8.mjs — KERNEL-SDK-S8 Golden（approval 策略/权限、incident-log、preflight 工厂化）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'agent-kernel-sdk-s8', 'KERNEL-SDK-S8.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s8-'));

try {
  const fakeDataPaths = { dataFile: (name) => path.join(tmp, name), resolveDataDir: () => tmp };
  // 1. trust-policy / tool-approval-policy
  const trustAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/approval/trust-policy.js'));
  const trust = trustAdapter.createTrustPolicy({ dataPaths: fakeDataPaths });
  const trustWrite = trust.writeStore({ defaultLevel: 'trusted', projects: [{ project: 'p1', level: 'untrusted' }] });
  const tapAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/approval/tool-approval-policy.js'));
  const tap = tapAdapter.createToolApprovalPolicy({ dataPaths: fakeDataPaths });
  const tapWrite = tap.writeStore({ version: 1, tools: { workspace_exec: 'ask', generate_image: 'deny' } });
  const oldTrust = require(path.join(ROOT, 'core/petri-server/helpers/approval/trust-policy.js'));
  const oldTap = require(path.join(ROOT, 'core/petri-server/helpers/approval/tool-approval-policy.js'));
  gate('approval_policy_adapters', typeof trustAdapter.createTrustPolicy === 'function' && trustWrite.ok === true
    && trust.levelForProject('p1') === 'untrusted' && trust.applyTrustCeiling('full', 'untrusted') === 'read'
    && typeof tapAdapter.createToolApprovalPolicy === 'function' && tapWrite.ok === true
    && tap.modeFor('workspace_exec') === 'ask' && tap.modeFor('generate.image') === 'deny'
    && typeof oldTrust.readStore === 'function' && typeof oldTap.modeFor === 'function'
    && !read('core/packages/kernel-adapters/approval/trust-policy.js').includes('shared-backend')
    && !read('core/packages/kernel-adapters/approval/tool-approval-policy.js').includes('shared-backend'),
  `trustWrite=${trustWrite.ok} p1=${trust.levelForProject('p1')} tapWrite=${tapWrite.ok} mode=${tap.modeFor('workspace_exec')}`);

  // 2. permissions / guest-permissions
  const site = new Map();
  const fakeDb = {
    getSiteSetting(key) { return site.has(key) ? { value: site.get(key) } : null; },
    setSiteSetting(key, value) { site.set(key, value); },
    getUserById(id) { return id === 'u-data' ? { id, role: 'user', permissions: JSON.stringify({ data: true }) } : null; },
  };
  const guestAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/approval/guest-permissions.js'));
  const guest = guestAdapter.createGuestPermissions({ dbMod: fakeDb });
  const permAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/approval/permissions.js'));
  const perms = permAdapter.createPermissions({ dbMod: fakeDb, getGuestPermissions: () => guest });
  let nextCalls = 0;
  let status = 0;
  perms.moduleGate({ path: '/api/ai/chat', method: 'POST', user: null }, { status(code) { status = code; return { json() {} }; } }, () => { nextCalls += 1; });
  const guestDeny = nextCalls === 0 && status === 403;
  perms.moduleGate({ path: '/api/ai/chat', method: 'POST', user: { id: 'u-data', role: 'user' } }, { status() {}, call: 0 }, () => { nextCalls += 1; });
  const userAllow = nextCalls === 1;
  gate('permissions_guest_adapters', typeof guestAdapter.createGuestPermissions === 'function'
    && typeof permAdapter.createPermissions === 'function' && guest.canGuest('docs') === true && guest.canGuest('copilot') === false
    && guestDeny && userAllow && perms.routeRequiresModuleGate({ path: '/api/ai/health', method: 'GET' }) === false
    && !read('core/packages/kernel-adapters/approval/permissions.js').includes("require('../../db')")
    && !read('core/packages/kernel-adapters/approval/guest-permissions.js').includes("require('../../db')"),
  `guestDeny=${guestDeny} userAllow=${userAllow} docs=${guest.canGuest('docs')}`);

  // 3. incident-log
  const incidentAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/observability/incident-log.js'));
  const captured = [];
  let logged = 0;
  let failDb = false;
  const incident = incidentAdapter.createIncidentLog({
    normalizeIncidentFingerprint: (input) => ({ fingerprint: `fp:${input.source}`, normalized: 'norm' }),
    getDatabase: () => ({ prepare() { return { run(...a) { if (failDb) throw new Error('db'); captured.push(a); } }; } }),
    logError: () => { logged += 1; },
    env: { EVO_DEBUG: '1' },
  });
  incident.recordIncident({ source: 'tool_failure', errorCode: 'E1', message: 'raw' });
  failDb = true;
  incident.recordIncident({ source: 'reject', errorCode: 'E2', message: 'raw' });
  const oldIncident = require(path.join(ROOT, 'core/petri-server/helpers/observability/incident-log.js'));
  gate('incident_log_adapter', typeof incidentAdapter.createIncidentLog === 'function'
    && captured.length === 1 && captured[0][0] === 'fp:tool_failure'
    && incident.incidentWriteStats().failures === 1 && logged === 1
    && typeof oldIncident.recordIncident === 'function'
    && !read('core/packages/kernel-adapters/observability/incident-log.js').includes("require('../../../shared-backend"),
  `captured=${captured.length} failures=${incident.incidentWriteStats().failures} logged=${logged}`);

  // 4. preflight
  const preflightAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/tools/preflight.js'));
  const bin = path.join(tmp, 'Rscript');
  fs.writeFileSync(bin, '#!/bin/sh\n');
  const preflight = preflightAdapter.createPreflight({
    interpreterLabel: (lang) => `interp:${lang}`,
    missingRuntimeCommandName: (lang) => `missing:${lang}`,
    resolveLifecycleDurations: () => ({ zombieTimeoutMs: 111, heartbeatIntervalMs: 222 }),
  });
  const oldPreflight = require(path.join(ROOT, 'core/petri-server/helpers/tools-executor/preflight.js'));
  gate('preflight_adapter', typeof preflightAdapter.createPreflight === 'function'
    && preflight.ZOMBIE_TIMEOUT_MS === 111 && preflight.HEARTBEAT_INTERVAL_MS === 222
    && preflight.evaluateRuntimePreflight({ binPath: bin }, 'R').ready === true
    && preflight.evaluateRuntimePreflight({}, 'R').ready === false
    && typeof oldPreflight.evaluateRuntimePreflight === 'function'
    && !read('core/packages/kernel-adapters/tools/preflight.js').includes('shared-backend')
    && !read('core/packages/kernel-adapters/tools/preflight.js').includes('process-lifecycle'),
  `zombie=${preflight.ZOMBIE_TIMEOUT_MS} binReady=${preflight.evaluateRuntimePreflight({ binPath: bin }, 'R').ready}`);

  // 5. boundaries
  const kernelBoundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  const kernelSummary = JSON.parse(kernelBoundary.stdout || '{}');
  const adapterBoundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-adapters-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  const adapterSummary = JSON.parse(adapterBoundary.stdout || '{}');
  gate('boundary_gates', kernelBoundary.status === 0 && kernelSummary.ok === true && kernelSummary.violations.length === 0
    && adapterBoundary.status === 0 && adapterSummary.ok === true && adapterSummary.violations.length === 0
    && kernelSummary.filesScanned >= 74 && adapterSummary.filesScanned >= 27,
  `kernel=${kernelSummary.filesScanned} files/0 violations; adapters=${adapterSummary.filesScanned} files/0 violations`);

  const evidence = {
    schemaVersion: 1,
    kind: 'kernel-sdk-s8-evidence',
    generatedAt: new Date().toISOString(),
    migrated: {
      trustPolicy: 'core/packages/kernel-adapters/approval/trust-policy.js',
      toolApprovalPolicy: 'core/packages/kernel-adapters/approval/tool-approval-policy.js',
      permissions: 'core/packages/kernel-adapters/approval/permissions.js',
      guestPermissions: 'core/packages/kernel-adapters/approval/guest-permissions.js',
      incidentLog: 'core/packages/kernel-adapters/observability/incident-log.js',
      preflight: 'core/packages/kernel-adapters/tools/preflight.js',
    },
    boundary: { kernel: kernelSummary, adapters: adapterSummary },
    gates: { allPass: checks.every((c) => c.ok), passed: checks.filter((c) => c.ok).length, total: checks.length, failed: checks.filter((c) => !c.ok).map((c) => c.name), items: checks },
    remainingHostModules: [
      'core/petri-server/helpers/tools-executor.js（966 行）与 tools-executor/{active-job,job-support,job-run-finalizer,private-file-handlers,ssh-direct-cluster}.js',
      'core/petri-server/helpers/agent-resilience.js、conversation-compaction.js、memory/memory-vectors.js',
      'core/petri-server/helpers/tools-executor/{tool-result-misc? 已迁}/其余深层 host store；observability/{funnel-log,job-events} 等',
    ],
    honestGaps: [
      'S8 迁移 approval 策略/权限、incident-log、preflight 共 6 模块；tools-executor 核心与 job-run-finalizer 等、agent-resilience/conversation-compaction/memory-vectors 等仍留宿主（下一批 G-17）。',
      'G-03 Java Runtime、G-04 独立仓/npm 发布、G-07 完整安装包重打、G-09 协议正式冻结、G-10 线上 Provider 保持外部/待 owner。',
    ],
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
  if (!evidence.gates.allPass) process.exitCode = 1;
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
