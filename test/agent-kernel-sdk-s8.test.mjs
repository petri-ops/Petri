/**
 * KERNEL-SDK-S8 HK-01 — 深层宿主模块（approval 策略/权限、incident-log、preflight）工厂化与薄 binder。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('S8 trust-policy / tool-approval-policy adapter：注入 dataPaths，旧路径薄 binder', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s8-policy-'));
  try {
    const fakeDataPaths = { dataFile: (name) => path.join(tmp, name), resolveDataDir: () => tmp };
    const trustAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/approval/trust-policy.js'));
    assert.equal(typeof trustAdapter.createTrustPolicy, 'function');
    const trustText = read('core/packages/kernel-adapters/approval/trust-policy.js');
    assert.ok(!trustText.includes('shared-backend'));
    assert.ok(!trustText.includes("require('../../../packages/"));
    const trust = trustAdapter.createTrustPolicy({ dataPaths: fakeDataPaths });
    assert.equal(trust.policyFilePath(), path.join(tmp, 'trust-policy.json'));
    assert.deepEqual(trust.readStore(), { version: 1, defaultLevel: 'inherit', projects: [] });
    const written = trust.writeStore({ defaultLevel: 'trusted', projects: [{ project: 'p1', level: 'untrusted' }] });
    assert.equal(written.ok, true);
    assert.equal(trust.levelForProject('p1'), 'untrusted');
    assert.equal(trust.levelForProject('unknown'), 'trusted');
    assert.equal(trust.applyTrustCeiling('full', 'untrusted'), 'read');
    assert.equal(trust.applyTrustCeiling('read', 'untrusted'), 'read');
    const oldTrust = require(path.join(ROOT, 'core/petri-server/helpers/approval/trust-policy.js'));
    assert.ok(read('core/petri-server/helpers/approval/trust-policy.js').includes('createTrustPolicy'));
    assert.equal(typeof oldTrust.readStore, 'function');
    assert.equal(typeof oldTrust.applyTrustCeiling, 'function');

    const tapAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/approval/tool-approval-policy.js'));
    assert.equal(typeof tapAdapter.createToolApprovalPolicy, 'function');
    const tapText = read('core/packages/kernel-adapters/approval/tool-approval-policy.js');
    assert.ok(!tapText.includes('shared-backend'));
    assert.ok(!tapText.includes("require('../agent/"));
    const tap = tapAdapter.createToolApprovalPolicy({ dataPaths: fakeDataPaths });
    assert.equal(tap.policyFilePath(), path.join(tmp, 'tool-approval-policy.json'));
    const w2 = tap.writeStore({ version: 1, tools: { workspace_exec: 'ask', generate_image: 'deny' } });
    assert.equal(w2.ok, true);
    assert.equal(tap.modeFor('workspace_exec'), 'ask');
    assert.equal(tap.modeFor('generate.image'), 'deny');
    assert.equal(tap.modeFor('unknown_tool'), 'allow');
    const oldTap = require(path.join(ROOT, 'core/petri-server/helpers/approval/tool-approval-policy.js'));
    assert.equal(typeof oldTap.readStore, 'function');
    assert.equal(typeof oldTap.modeFor, 'function');
    assert.ok(read('core/petri-server/helpers/approval/tool-approval-policy.js').includes('createToolApprovalPolicy'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('S8 permissions / guest-permissions adapter：注入 dbMod + 游客权限，模块门行为可测', () => {
  const site = new Map();
  const fakeDb = {
    getSiteSetting(key) { return site.has(key) ? { value: site.get(key) } : null; },
    setSiteSetting(key, value) { site.set(key, value); },
    getUserById(id) {
      if (id === 'u-data') return { id, role: 'user', permissions: JSON.stringify({ data: true }) };
      if (id === 'u-none') return { id, role: 'user', permissions: JSON.stringify({}) };
      return null;
    },
  };
  const guestAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/approval/guest-permissions.js'));
  assert.equal(typeof guestAdapter.createGuestPermissions, 'function');
  const guest = guestAdapter.createGuestPermissions({ dbMod: fakeDb });
  assert.equal(guest.canGuest('docs'), true);
  assert.equal(guest.canGuest('copilot'), false);
  guest.setGuestPermissions({ copilot: true });
  assert.equal(guest.canGuest('copilot'), true);
  guest.setGuestPermissions({});
  assert.equal(guest.canGuest('copilot'), false);
  const guestText = read('core/packages/kernel-adapters/approval/guest-permissions.js');
  assert.ok(!guestText.includes("require('../../db')"));
  assert.ok(!guestText.includes('shared-backend'));

  const permAdapter = require(path.join(ROOT, 'core/packages/kernel-adapters/approval/permissions.js'));
  assert.equal(typeof permAdapter.createPermissions, 'function');
  const perms = permAdapter.createPermissions({ dbMod: fakeDb, getGuestPermissions: () => guest });
  assert.equal(typeof perms.effectivePermissions({ id: 'u-data', role: 'user', permissions: JSON.stringify({ data: true }) }).data, 'boolean');
  assert.equal(perms.routeRequiresModuleGate({ path: '/api/ai/health', method: 'GET' }), false);
  assert.equal(perms.routeRequiresModuleGate({ path: '/api/ai/chat', method: 'POST' }), true);
  let nextCalled = 0;
  let statusCode = 0;
  const res = { status(code) { statusCode = code; return { json() {} }; } };
  perms.moduleGate({ path: '/api/ai/chat', method: 'POST', user: null }, res, () => { nextCalled += 1; });
  assert.equal(nextCalled, 0);
  assert.equal(statusCode, 403);
  perms.moduleGate({ path: '/api/ai/chat', method: 'POST', user: { id: 'u-data', role: 'user' } }, res, () => { nextCalled += 1; });
  assert.equal(nextCalled, 1);
  const permText = read('core/packages/kernel-adapters/approval/permissions.js');
  assert.ok(!permText.includes("require('../../db')"));
  assert.ok(!permText.includes("require('./guest-permissions')"));
  assert.ok(permText.includes('tools_only'));
  assert.ok(read('core/petri-server/helpers/approval/permissions.js').includes('createPermissions'));
  assert.ok(read('core/petri-server/helpers/approval/guest-permissions.js').includes('createGuestPermissions'));
});

test('S8 incident-log adapter：注入 db/normalize/logError/env，失败计数与 DEBUG 留痕保持', () => {
  const adapter = require(path.join(ROOT, 'core/packages/kernel-adapters/observability/incident-log.js'));
  assert.equal(typeof adapter.createIncidentLog, 'function');
  const text = read('core/packages/kernel-adapters/observability/incident-log.js');
  assert.ok(!text.includes("require('../../../shared-backend"));
  assert.ok(!text.includes('process.env'));
  const captured = [];
  let logged = 0;
  let failDb = false;
  const log = adapter.createIncidentLog({
    normalizeIncidentFingerprint: (input) => ({ fingerprint: `fp:${input.source}:${input.errorCode}`, normalized: String(input.message).slice(0, 10) }),
    getDatabase: () => ({
      prepare(sql) {
        return { run(...args) { if (failDb) throw new Error('db down'); captured.push({ sql, args }); } };
      },
    }),
    logError: () => { logged += 1; },
    env: { EVO_DEBUG: '1' },
  });
  log.recordIncident({ source: 'tool_failure', errorCode: 'E1', tool: 't', phase: 'exec', message: 'boom raw secret', context: { conversationId: 'c1' } });
  assert.equal(captured.length, 1);
  assert.equal(captured[0].args[0], 'fp:tool_failure:E1');
  assert.equal(log.incidentWriteStats().failures, 0);
  log.recordIncident({ source: 'unknown_source', errorCode: 'E2' });
  assert.equal(captured.length, 1, '白名单外 source 不落库');
  failDb = true;
  log.recordIncident({ source: 'reject', errorCode: 'E3', message: 'x' });
  assert.equal(log.incidentWriteStats().failures, 1);
  assert.equal(logged, 1);
  log._resetIncidentStats();
  assert.equal(log.incidentWriteStats().failures, 0);
  const old = require(path.join(ROOT, 'core/petri-server/helpers/observability/incident-log.js'));
  assert.equal(typeof old.recordIncident, 'function');
  assert.equal(typeof old._setIncidentDb, 'function');
  assert.ok(read('core/petri-server/helpers/observability/incident-log.js').includes('createIncidentLog'));
});

test('S8 preflight adapter：注入 script-host-languages + lifecycle，旧 binder 常量/行为一致', () => {
  const adapter = require(path.join(ROOT, 'core/packages/kernel-adapters/tools/preflight.js'));
  assert.equal(typeof adapter.createPreflight, 'function');
  const text = read('core/packages/kernel-adapters/tools/preflight.js');
  assert.ok(!text.includes('shared-backend'));
  assert.ok(!text.includes('process-lifecycle'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s8-preflight-'));
  try {
    const bin = path.join(tmp, 'Rscript');
    fs.writeFileSync(bin, '#!/bin/sh\n');
    const pf = adapter.createPreflight({
      interpreterLabel: (lang) => `interp:${lang}`,
      missingRuntimeCommandName: (lang) => `missing:${lang}`,
      resolveLifecycleDurations: () => ({ zombieTimeoutMs: 12345, heartbeatIntervalMs: 678 }),
    });
    assert.equal(pf.ZOMBIE_TIMEOUT_MS, 12345);
    assert.equal(pf.HEARTBEAT_INTERVAL_MS, 678);
    assert.equal(pf.evaluateRuntimePreflight({ binPath: bin }, 'R').ready, true);
    const missing = pf.evaluateRuntimePreflight({ binPath: path.join(tmp, 'missing') }, 'R');
    assert.equal(missing.ready, false);
    assert.match(missing.reason, /可执行文件不存在/);
    const noBin = pf.evaluateRuntimePreflight({}, 'R');
    assert.equal(noBin.ready, false);
    assert.match(noBin.reason, /missing:R/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const old = require(path.join(ROOT, 'core/petri-server/helpers/tools-executor/preflight.js'));
  assert.equal(typeof old.evaluateRuntimePreflight, 'function');
  assert.equal(typeof old.ZOMBIE_TIMEOUT_MS, 'number');
  assert.ok(read('core/petri-server/helpers/tools-executor/preflight.js').includes('createPreflight'));
});

test('S8 边界门禁：kernel 74 文件 0 违规；adapters 27 文件 0 违规', () => {
  const k = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  const a = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-adapters-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(k.status, 0, k.stderr || k.stdout);
  assert.equal(a.status, 0, a.stderr || a.stdout);
  const ks = JSON.parse(k.stdout);
  const as = JSON.parse(a.stdout);
  assert.equal(ks.violations.length, 0);
  assert.equal(as.violations.length, 0);
  assert.ok(ks.filesScanned >= 74);
  assert.ok(as.filesScanned >= 27);
});
