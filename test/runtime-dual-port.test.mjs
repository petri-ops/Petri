/**
 * SELF-EVOLVE-RUNTIME S2 定向测试：双端口零排队切换 + 迁移 expand-only 门禁。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as slots from '../src/main/runtime-slots.js';
import * as dual from '../src/main/runtime-dual-port.js';

const SHELL = '0.0.7';
const IPC = 1;
const PROTO = 'f'.repeat(64);

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function makeSlot(storeRoot, version, extraFiles = {}) {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-dual-src-'));
  const files = {
    'host/server/server.js': `// server ${version}\n`,
    'frontend/dist/index.html': `<html>${version}</html>`,
    'src/migrations/001_init.sql': 'CREATE TABLE t (id INTEGER);\n',
    ...extraFiles,
  };
  const entries = [];
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(src, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
    entries.push({ path: rel, sha256: sha256(Buffer.from(content)), size: Buffer.byteLength(content) });
  }
  const manifest = {
    schemaVersion: 1,
    kind: 'petri-runtime-manifest',
    runtimeVersion: version,
    protocolSchemaSha256: PROTO,
    minShellVersion: SHELL,
    ipcContractVersion: IPC,
    depsDigest: 'a'.repeat(64),
    entrypoints: { server: 'host/server/server.js', frontendDist: 'frontend/dist', packagesDir: 'host/packages' },
    files: entries,
    builtAt: '2026-12-17T00:00:00.000Z',
    channel: 'test',
    commit: 'abcdef0',
  };
  const staged = slots.stageSlot(storeRoot, { version, manifest, sourceDir: src });
  assert.equal(staged.ok, true, JSON.stringify(staged.errors));
  const verified = slots.markVerified(storeRoot, version, staged.digest);
  assert.equal(verified.ok, true);
  return staged.slotDir;
}

function makeDeps(initial = {}) {
  const events = [];
  const calls = [];
  const state = { activePort: 3001, oldAlive: true, candidateHealthy: true, oldWork: { total: 0 }, ...initial };
  const deps = {
    probeSlot: async () => ({ ok: true }),
    snapshot: async () => ({ ok: true, bytes: 10 }),
    spawnCandidate: async ({ port }) => {
      calls.push(`spawn:${port}`);
      events.push(`spawn:${port}`);
    },
    waitHealthyOn: async ({ port }) => {
      calls.push(`healthy:${port}`);
      events.push(`healthy:${port}`);
      return state.candidateHealthy;
    },
    getActiveWorkOn: async (port) => {
      calls.push(`work:${port}`);
      if (state.onWorkPoll) state.onWorkPoll();
      return state.oldWork;
    },
    drainCandidate: async (port) => {
      calls.push(`drain_candidate:${port}`);
      state.candidateDrained = port;
    },
    drainOldPrimary: async (port) => {
      calls.push(`drain_old:${port}`);
      state.oldAlive = false;
      events.push(`drain_old:${port}`);
    },
    getActivePort: () => state.activePort,
    setActivePort: (port) => {
      state.activePort = port;
    },
    allocatePort: async () => 3002,
    notify: (evt) => events.push(`event:${evt.type}`),
  };
  return { deps, calls, events, state };
}

test('switchDual：候选备用端口健康后切指针，旧端口在途排空后退役（零排队）', async () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-dual-store-'));
  makeSlot(storeRoot, '1.0.0');
  makeSlot(storeRoot, '1.1.0');
  slots.activateSlot(storeRoot, '1.0.0', { digest: slots.listSlots(storeRoot).find((s) => s.version === '1.0.0').digest });
  const { deps, calls, events, state } = makeDeps();
  state.oldWork = { total: 2 };
  let polls = 0;
  state.onWorkPoll = () => {
    polls += 1;
    if (polls >= 2) state.oldWork = { total: 0 };
  };
  const switcher = dual.createDualPortSwitcher({
    storeRoot,
    shellVersion: SHELL,
    ipcContractVersion: IPC,
    protocolSchemaSha256: PROTO,
    deps,
  });
  const result = await switcher.switchDual('1.1.0', { reason: 'test', drainTimeoutMs: 1000, pollIntervalMs: 5 });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.previous, '1.0.0');
  assert.equal(result.fromPort, 3001);
  assert.equal(result.toPort, 3002);
  assert.equal(result.oldDrained, true);
  assert.equal(result.oldDrainTimedOut, false);
  assert.equal(state.activePort, 3002);
  assert.equal(slots.readCurrent(storeRoot).version, '1.1.0');
  assert.equal(state.oldAlive, false);
  // 新端口健康检查先于旧端口排水
  const healthyIdx = events.indexOf('healthy:3002');
  const drainIdx = events.indexOf('drain_old:3001');
  assert.equal(healthyIdx >= 0 && drainIdx > healthyIdx, true, events.join(','));
  assert.equal(calls.includes('drain_candidate:3002'), false);
  assert.equal(events.includes('event:dual_active'), true);
  assert.equal(events.includes('event:old_drained'), true);
});

test('switchDual：迁移非 expand-only（新增破坏性/改写存量）被门禁拒绝且指针不变', async () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-dual-store-'));
  makeSlot(storeRoot, '1.0.0');
  makeSlot(storeRoot, '1.1.0', { 'src/migrations/002_bad.sql': 'DROP TABLE t;\n' });
  makeSlot(storeRoot, '1.2.0', { 'src/migrations/001_init.sql': 'CREATE TABLE t2 (id INTEGER);\n' });
  slots.activateSlot(storeRoot, '1.0.0', { digest: slots.listSlots(storeRoot).find((s) => s.version === '1.0.0').digest });
  const { deps, calls } = makeDeps();
  const switcher = dual.createDualPortSwitcher({
    storeRoot,
    shellVersion: SHELL,
    ipcContractVersion: IPC,
    protocolSchemaSha256: PROTO,
    deps,
  });
  const bad = await switcher.switchDual('1.1.0');
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'migration_not_expand_only');
  assert.equal(bad.errors.some((e) => e.includes('002_bad.sql')), true);
  const rewritten = await switcher.switchDual('1.2.0');
  assert.equal(rewritten.ok, false);
  assert.equal(rewritten.code, 'migration_not_expand_only');
  assert.equal(rewritten.errors.some((e) => e.includes('migration_rewritten:001_init.sql')), true);
  assert.equal(calls.some((c) => c.startsWith('spawn:')), false);
});

test('switchDual：候选健康失败 → 隔离候选、指针/旧端口不变', async () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-dual-store-'));
  makeSlot(storeRoot, '1.0.0');
  makeSlot(storeRoot, '1.1.0');
  slots.activateSlot(storeRoot, '1.0.0', { digest: slots.listSlots(storeRoot).find((s) => s.version === '1.0.0').digest });
  const { deps, calls, state } = makeDeps({ candidateHealthy: false });
  const switcher = dual.createDualPortSwitcher({
    storeRoot,
    shellVersion: SHELL,
    ipcContractVersion: IPC,
    protocolSchemaSha256: PROTO,
    deps,
  });
  const result = await switcher.switchDual('1.1.0', { healthTimeoutMs: 50 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'health_failed');
  assert.equal(result.pointerUnchanged, true);
  assert.equal(slots.readCurrent(storeRoot).version, '1.0.0');
  assert.equal(state.activePort, 3001);
  assert.equal(calls.includes('drain_candidate:3002'), true);
  assert.equal(slots.listSlots(storeRoot).some((s) => s.version === '1.1.0'), false);
});

test('findFreePort：返回可用端口', async () => {
  const port = await dual.findFreePort();
  assert.equal(Number.isInteger(port) && port > 0, true);
});
