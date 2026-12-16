/**
 * RUNTIME-HOTSWAP P3 定向测试：蓝绿槽切换编排器（src/main/runtime-slot-controller.js）。
 * 依赖注入假后端，真实槽目录（runtime-slots）验证指针/隔离/事件顺序。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as slots from '../src/main/runtime-slots.js';
import * as ctrl from '../src/main/runtime-slot-controller.js';

const SHELL = '0.0.7';
const IPC = 1;
const PROTO = 'f'.repeat(64);

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function makeSlot(storeRoot, version, manifestOverrides = {}) {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ctrl-src-'));
  const files = {
    'host/server/server.js': `// server ${version}\n`,
    'frontend/dist/index.html': `<html>${version}</html>`,
    'host/packages/kernel/package.json': '{"name":"@petri/kernel"}\n',
  };
  const entries = [];
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(src, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    entries.push({ path: rel, sha256: sha256(Buffer.from(content)), size: Buffer.byteLength(content) });
  }
  const manifest = {
    schemaVersion: 1,
    kind: 'petri-runtime-manifest',
    runtimeVersion: version,
    protocolSchemaSha256: PROTO,
    minShellVersion: '0.0.7',
    ipcContractVersion: 1,
    depsDigest: 'b'.repeat(64),
    entrypoints: { server: 'host/server/server.js', frontendDist: 'frontend/dist', packagesDir: 'host/packages' },
    channel: 'stable',
    commit: 'abcdef1',
    builtAt: '2026-12-16T00:00:00.000Z',
    files: entries,
    ...manifestOverrides,
  };
  const staged = slots.stageSlot(storeRoot, { version, manifest, sourceDir: src });
  assert.equal(staged.ok, true, JSON.stringify(staged.errors));
  const verified = slots.markVerified(storeRoot, version, staged.digest);
  assert.equal(verified.ok, true, JSON.stringify(verified.errors));
  return { version, digest: staged.digest, manifest };
}

function makeHarness({ storeRoot, probeOk = true, healthy = true, snapshotOk = true, activeTotal = 0 } = {}) {
  const events = [];
  const runtime = {
    probeOk,
    healthy,
    snapshotOk,
    activeTotal,
    runningSlot: null,
    spawned: [],
    drainGate: null,
  };
  const deps = {
    async probeSlot(slotDir) {
      events.push(`probe:${path.basename(slotDir)}`);
      return runtime.probeOk ? { ok: true } : { ok: false, error: 'probe_failed_stub' };
    },
    async getActiveWork() {
      events.push('activeWork');
      return { total: runtime.activeTotal, counts: {} };
    },
    async snapshot() {
      events.push('snapshot');
      return runtime.snapshotOk ? { ok: true } : { ok: false, error: 'snapshot_failed_stub' };
    },
    async drainActive() {
      events.push('drain');
      if (runtime.drainGate) await runtime.drainGate;
      runtime.runningSlot = null;
    },
    async spawnSlot(slotDir) {
      events.push(`spawn:${path.basename(slotDir)}`);
      runtime.spawned.push(path.basename(slotDir));
      runtime.runningSlot = slotDir;
    },
    async waitHealthy() {
      events.push('waitHealthy');
      return runtime.healthy;
    },
    notify(evt) {
      events.push(`event:${evt.type}`);
    },
  };
  const controller = ctrl.createSlotController({
    storeRoot,
    shellVersion: SHELL,
    ipcContractVersion: IPC,
    protocolSchemaSha256: PROTO,
    deps,
  });
  return { controller, events, runtime };
}

test('evaluateCompatibility：壳版本/IPC 契约/协议摘要三项判定', () => {
  const manifest = { minShellVersion: '0.0.7', ipcContractVersion: 1, protocolSchemaSha256: PROTO };
  assert.deepEqual(
    ctrl.evaluateCompatibility({ manifest, shellVersion: '0.0.7', ipcContractVersion: 1, protocolSchemaSha256: PROTO }),
    { ok: true, errors: [] },
  );
  const tooOld = ctrl.evaluateCompatibility({ manifest, shellVersion: '0.0.6', ipcContractVersion: 1, protocolSchemaSha256: PROTO });
  assert.equal(tooOld.ok, false);
  assert.ok(tooOld.errors.some((e) => e.startsWith('shell_too_old:')));
  const ipc = ctrl.evaluateCompatibility({ manifest, shellVersion: '0.0.8', ipcContractVersion: 2, protocolSchemaSha256: PROTO });
  assert.equal(ipc.ok, false);
  assert.ok(ipc.errors.some((e) => e.startsWith('ipc_contract_mismatch:')));
  const proto = ctrl.evaluateCompatibility({ manifest, shellVersion: '0.0.8', ipcContractVersion: 1, protocolSchemaSha256: 'e'.repeat(64) });
  assert.equal(proto.ok, false);
  assert.deepEqual(proto.errors, ['protocol_schema_mismatch']);
  assert.equal(ctrl.evaluateCompatibility({ manifest: null }).ok, false);
});

test('parseProbeOutput：解析标记行，缺失/损坏拒绝', () => {
  assert.deepEqual(ctrl.parseProbeOutput('noise\n__PETRI_RUNTIME_PROBE__ {"ok":true,"protocolVersion":"1"}\n'), {
    ok: true,
    protocolVersion: '1',
  });
  assert.equal(ctrl.parseProbeOutput('nothing').ok, false);
  assert.equal(ctrl.parseProbeOutput('__PETRI_RUNTIME_PROBE__ {bad').ok, false);
});

test('首次激活：事件顺序 probing → activeWork → snapshot → drain → spawn → waitHealthy → switched', async () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ctrl-'));
  makeSlot(storeRoot, '1.0.0');
  const { controller, events, runtime } = makeHarness({ storeRoot });
  const res = await controller.switchTo('1.0.0');
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.version, '1.0.0');
  assert.equal(res.previous, null);
  assert.deepEqual(events, [
    'event:probing',
    'probe:1.0.0',
    'snapshot',
    'event:draining',
    'drain',
    'event:activating',
    'spawn:1.0.0',
    'waitHealthy',
    'event:switched',
  ]);
  assert.equal(slots.readCurrent(storeRoot).version, '1.0.0');
  assert.equal(runtime.runningSlot, path.join(slots.runtimePaths(storeRoot).slots, '1.0.0'));
  const status = await controller.status();
  assert.equal(status.ok, true);
  assert.equal(status.activeSlot.version, '1.0.0');
  assert.equal(status.slots.length, 1);
  assert.equal(status.lastSwitch.version, '1.0.0');
});

test('idle 边界：有在途工作返回 busy 不切；force 可越过；同版本 noop', async () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ctrl-'));
  makeSlot(storeRoot, '1.0.0');
  makeSlot(storeRoot, '1.1.0');
  const { controller, events, runtime } = makeHarness({ storeRoot });
  assert.equal((await controller.switchTo('1.0.0')).ok, true);

  runtime.activeTotal = 2;
  events.length = 0;
  const busy = await controller.switchTo('1.1.0');
  assert.equal(busy.ok, false);
  assert.equal(busy.code, 'busy');
  assert.equal(busy.activeWork.total, 2);
  assert.equal(slots.readCurrent(storeRoot).version, '1.0.0');
  assert.ok(!events.includes('probe:1.1.0'));

  const forced = await controller.switchTo('1.1.0', { force: true });
  assert.equal(forced.ok, true, JSON.stringify(forced));
  assert.equal(forced.previous, '1.0.0');

  const noop = await controller.switchTo('1.1.0');
  assert.deepEqual(noop, { ok: true, noop: true, version: '1.1.0' });
});

test('兼容性/未校验/探测失败/快照失败：不切指针、候选隔离、不 drain', async () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ctrl-'));
  makeSlot(storeRoot, '1.0.0');
  makeSlot(storeRoot, '2.0.0', { ipcContractVersion: 9 });
  makeSlot(storeRoot, '1.2.0');
  const { controller, events, runtime } = makeHarness({ storeRoot });
  assert.equal((await controller.switchTo('1.0.0')).ok, true);

  events.length = 0;
  const incompat = await controller.switchTo('2.0.0');
  assert.equal(incompat.code, 'incompatible');
  assert.ok(incompat.errors.some((e) => e.startsWith('ipc_contract_mismatch:')));
  assert.equal(events.length, 0);

  runtime.probeOk = false;
  events.length = 0;
  const probeFailed = await controller.switchTo('1.2.0');
  assert.equal(probeFailed.code, 'probe_failed');
  assert.ok(events.includes('drain') === false);
  assert.equal(slots.readCurrent(storeRoot).version, '1.0.0');
  assert.equal(fs.existsSync(path.join(slots.runtimePaths(storeRoot).slots, '1.2.0')), false);

  makeSlot(storeRoot, '1.3.0');
  runtime.probeOk = true;
  runtime.snapshotOk = false;
  events.length = 0;
  const snapFailed = await controller.switchTo('1.3.0');
  assert.equal(snapFailed.code, 'snapshot_failed');
  assert.ok(!events.includes('drain'));
  assert.equal(slots.readCurrent(storeRoot).version, '1.0.0');
});

test('新槽不健康：自动回退指针 + 重启旧槽 + 候选隔离 + 事件 rolled_back', async () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ctrl-'));
  makeSlot(storeRoot, '1.0.0');
  makeSlot(storeRoot, '1.1.0');
  const { controller, events } = makeHarness({ storeRoot });
  assert.equal((await controller.switchTo('1.0.0')).ok, true);
  events.length = 0;

  // 第一次 waitHealthy（新槽）失败，回滚后第二次（旧槽）成功
  let healthCalls = 0;
  const spawned = [];
  const controller2 = ctrl.createSlotController({
    storeRoot,
    shellVersion: SHELL,
    ipcContractVersion: IPC,
    protocolSchemaSha256: PROTO,
    deps: {
      async probeSlot() { return { ok: true }; },
      async getActiveWork() { return { total: 0 }; },
      async snapshot() { return { ok: true }; },
      async drainActive() {},
      async spawnSlot(slotDir) { spawned.push(path.basename(slotDir)); },
      async waitHealthy() { healthCalls += 1; return healthCalls > 1; },
      notify(evt) { events.push(`event:${evt.type}`); },
    },
  });
  const failed = await controller2.switchTo('1.1.0');
  assert.equal(failed.ok, false);
  assert.equal(failed.code, 'health_failed');
  assert.equal(failed.rolledBack, true);
  assert.equal(failed.restored, true);
  assert.equal(slots.readCurrent(storeRoot).version, '1.0.0');
  assert.deepEqual(spawned, ['1.1.0', '1.0.0']);
  assert.ok(events.includes('event:rolled_back'));
  assert.equal(fs.existsSync(path.join(slots.runtimePaths(storeRoot).slots, '1.1.0')), false);
  assert.equal(healthCalls, 2);
});

test('手动 rollback：指针回到 previous 并重启旧槽；无 previous 拒绝', async () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ctrl-'));
  makeSlot(storeRoot, '1.0.0');
  makeSlot(storeRoot, '1.1.0');
  const { controller, runtime } = makeHarness({ storeRoot });
  assert.equal((await controller.rollback()).code, 'pointer_missing');
  assert.equal((await controller.switchTo('1.0.0')).ok, true);
  assert.equal((await controller.rollback()).code, 'no_previous');
  assert.equal((await controller.switchTo('1.1.0')).ok, true);
  runtime.spawned = [];
  const rolled = await controller.rollback();
  assert.equal(rolled.ok, true, JSON.stringify(rolled));
  assert.equal(rolled.version, '1.0.0');
  assert.equal(rolled.rolledBackFrom, '1.1.0');
  assert.deepEqual(runtime.spawned, ['1.0.0']);
  assert.equal(slots.readCurrent(storeRoot).version, '1.0.0');
});

test('并发保护：切换进行中再次调用返回 switch_in_progress', async () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ctrl-'));
  makeSlot(storeRoot, '1.0.0');
  makeSlot(storeRoot, '1.1.0');
  const { controller, runtime } = makeHarness({ storeRoot });
  assert.equal((await controller.switchTo('1.0.0')).ok, true);
  let release;
  runtime.drainGate = new Promise((resolve) => { release = resolve; });
  const first = controller.switchTo('1.1.0');
  await new Promise((resolve) => setTimeout(resolve, 10));
  const second = await controller.switchTo('1.1.0');
  assert.deepEqual(second, { ok: false, code: 'switch_in_progress' });
  release();
  const done = await first;
  assert.equal(done.ok, true, JSON.stringify(done));
});

test('rollback restoreSnapshot：按 <prev>-to-<cur>.db 调用恢复；失败中止且指针不变', async () => {
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ctrl-'));
  makeSlot(storeRoot, '1.0.0');
  makeSlot(storeRoot, '1.1.0');
  const restoreCalls = [];
  let restoreOk = true;
  const spawned = [];
  const controller = ctrl.createSlotController({
    storeRoot,
    shellVersion: SHELL,
    ipcContractVersion: IPC,
    protocolSchemaSha256: PROTO,
    deps: {
      async probeSlot() { return { ok: true }; },
      async getActiveWork() { return { total: 0 }; },
      async drainActive() {},
      async spawnSlot(slotDir) { spawned.push(path.basename(slotDir)); },
      async waitHealthy() { return true; },
      async restoreSnapshot(snapshotPath) {
        restoreCalls.push(snapshotPath);
        return restoreOk ? { ok: true } : { ok: false, error: 'snapshot_missing' };
      },
    },
  });
  assert.equal((await controller.switchTo('1.0.0')).ok, true);
  assert.equal((await controller.switchTo('1.1.0')).ok, true);

  restoreOk = false;
  const failed = await controller.rollback({ restoreSnapshot: true });
  assert.equal(failed.ok, false);
  assert.equal(failed.code, 'restore_failed');
  assert.equal(slots.readCurrent(storeRoot).version, '1.1.0');
  assert.equal(spawned.includes('1.0.0') && spawned.slice(-1)[0] === '1.0.0', false);

  restoreOk = true;
  const ok = await controller.rollback({ restoreSnapshot: true });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.version, '1.0.0');
  assert.equal(restoreCalls.length, 2);
  assert.equal(restoreCalls[1], path.join(slots.runtimePaths(storeRoot).snapshots, '1.0.0-to-1.1.0.db'));
  assert.equal(spawned.slice(-1)[0], '1.0.0');
});
