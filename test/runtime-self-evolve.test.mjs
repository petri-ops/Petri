/**
 * SELF-EVOLVE-RUNTIME S3 定向测试：自进化闭环编排
 * （信号 → 隔离构建 → 校验 → probe → 健康 → 灰度 → 观察窗/回滚 → evidence）。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as slots from '../src/main/runtime-slots.js';
import * as evolve from '../src/main/runtime-self-evolve.js';

const SHELL = '0.0.7';
const IPC = 1;
const PROTO = 'f'.repeat(64);

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function makeSlot(storeRoot, version, extraFiles = {}) {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-evolve-src-'));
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
  assert.equal(slots.markVerified(storeRoot, version, staged.digest).ok, true);
  return staged.slotDir;
}

function activate(storeRoot, version) {
  const entry = slots.listSlots(storeRoot).find((s) => s.version === version);
  assert.equal(slots.activateSlot(storeRoot, version, { digest: entry.digest }).ok, true);
}

function makeDeps(overrides = {}) {
  const calls = [];
  const state = { switched: false, rolledBack: false, buildOk: true, probeOk: true, healthy: true, observeOk: true };
  const deps = {
    buildSlot: async ({ version }) => {
      calls.push(`build:${version}`);
      if (!state.buildOk) return { ok: false, error: 'compile_error' };
      const slotDir = makeSlot(storeRootRef, version, { 'src/migrations/002_add_col.sql': 'ALTER TABLE t ADD COLUMN c TEXT;\n' });
      const entry = slots.listSlots(storeRootRef).find((s) => s.version === version);
      return { ok: true, slotDir, digest: entry.digest };
    },
    probeSlot: async () => {
      calls.push('probe');
      return state.probeOk ? { ok: true } : { ok: false, error: 'probe_missing_pkg' };
    },
    allocatePort: async () => 3111,
    startCandidate: async ({ port }) => {
      calls.push(`start:${port}`);
      return { ok: true, pid: 999 };
    },
    waitHealthyOn: async ({ port }) => {
      calls.push(`healthy:${port}`);
      return state.healthy;
    },
    stopCandidate: async (port) => {
      calls.push(`stop:${port}`);
    },
    switchCandidate: async (version, opts) => {
      calls.push(`switch:${version}:${opts.mode}`);
      if (!state.switchOk && state.switchOk !== undefined) return { ok: false, code: 'switch_failed' };
      state.switched = true;
      return { ok: true, version };
    },
    observe: async () => {
      calls.push('observe');
      return state.observeOk ? { ok: true, samples: 3 } : { ok: false, error: 'error_rate_high' };
    },
    rollback: async () => {
      calls.push('rollback');
      state.rolledBack = true;
      return { ok: true };
    },
    ...overrides,
  };
  return { deps, calls, state };
}

let storeRootRef = null;

function setup(overrides = {}) {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-evolve-store-'));
  storeRootRef = storeRoot;
  makeSlot(storeRoot, '1.0.0');
  activate(storeRoot, '1.0.0');
  const { deps, calls, state } = makeDeps(overrides);
  const orch = evolve.createSelfEvolveOrchestrator({
    storeRoot,
    shellVersion: SHELL,
    ipcContractVersion: IPC,
    protocolSchemaSha256: PROTO,
    evidenceDir: path.join(storeRoot, 'evidence'),
    deps,
  });
  return { storeRoot, orch, calls, state };
}

test('run：闭环成功（构建→迁移→probe→健康→灰度切换→观察窗）+ evidence 落盘', async () => {
  const { orch, calls, state } = setup();
  const result = await orch.run({
    version: '1.1.0',
    signal: { type: 'lesson', id: 'L-42', detail: 'reduce retry storm' },
    reason: 'lesson-driven',
    observationMs: 10,
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.switched, true);
  assert.equal(state.switched, true);
  assert.equal(calls.includes('switch:1.1.0:dual-port'), true);
  assert.equal(calls.includes('stop:3111'), true);
  assert.equal(fs.existsSync(result.evidencePath), true);
  const evidence = JSON.parse(fs.readFileSync(result.evidencePath, 'utf8'));
  assert.equal(evidence.kind, 'petri-self-evolve-evidence');
  assert.equal(evidence.signal.type, 'lesson');
  assert.equal(evidence.ok, true);
  const names = evidence.steps.map((s) => s.name);
  assert.deepEqual(names, ['build', 'migrations', 'probe', 'health', 'switch', 'observe']);
  assert.equal(evidence.steps.every((s) => s.ok), true);
  assert.equal(orch.status().history.at(-1).version, '1.1.0');
});

test('run：构建失败 → 不探测不切换，证据记录 build_failed', async () => {
  const { orch, calls, state } = setup();
  state.buildOk = false;
  const result = await orch.run({ version: '1.1.0', reason: 'x' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'build_failed');
  assert.equal(calls.some((c) => c === 'probe'), false);
  assert.equal(calls.some((c) => c.startsWith('switch:')), false);
  assert.equal(fs.existsSync(result.evidencePath), true);
});

test('run：probe 失败 → 候选槽隔离，不切换', async () => {
  const { storeRoot, orch, calls, state } = setup();
  state.probeOk = false;
  const result = await orch.run({ version: '1.1.0', reason: 'x' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'probe_failed');
  assert.equal(calls.some((c) => c.startsWith('switch:')), false);
  assert.equal(slots.listSlots(storeRoot).some((s) => s.version === '1.1.0'), false);
});

test('run：观察窗不达标 → 自动回滚 + 隔离候选', async () => {
  const { storeRoot, orch, calls, state } = setup();
  state.observeOk = false;
  const result = await orch.run({ version: '1.1.0', reason: 'x', observationMs: 5 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'canary_failed');
  assert.equal(result.rolledBack, true);
  assert.equal(calls.includes('rollback'), true);
  assert.equal(slots.listSlots(storeRoot).some((s) => s.version === '1.1.0'), false);
});

test('run：新增破坏性迁移被门禁拒绝，不探测不切换', async () => {
  const { orch, calls } = setup({
    buildSlot: async ({ version }) => {
      const slotDir = makeSlot(storeRootRef, version, { 'src/migrations/002_drop.sql': 'DROP TABLE t;\n' });
      const entry = slots.listSlots(storeRootRef).find((s) => s.version === version);
      return { ok: true, slotDir, digest: entry.digest };
    },
  });
  const result = await orch.run({ version: '1.1.0', reason: 'x' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'migration_not_expand_only');
  assert.equal(calls.includes('probe'), false);
  assert.equal(calls.some((c) => c.startsWith('switch:')), false);
});
