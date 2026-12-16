/**
 * RUNTIME-HOTSWAP P3 定向测试：后端桥（probe 子进程 / spawn / 排水 / 健康 / 活动 / 快照）。
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as bridgeMod from '../src/main/runtime-backend-bridge.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGE_DIRS = [
  'kernel',
  'kernel-adapters',
  'kernel-cli',
  'kernel-sdk-ts',
  'shared-config',
  'std',
  'host-policy',
  'host-protocol',
  'host-run-state',
  'host-runtime',
  'host-sdk',
  'host-tools',
];

function makeProbeFixtureSlot() {
  const slotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-probe-slot-'));
  const serverDir = path.join(slotDir, 'host', 'server');
  fs.mkdirSync(serverDir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'host/server/runtime-probe.js'), path.join(serverDir, 'runtime-probe.js'));
  for (const dir of PACKAGE_DIRS) {
    const pkgDir = path.join(slotDir, 'host', 'packages', dir);
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'host/packages', dir, 'package.json'), path.join(pkgDir, 'package.json'));
  }
  fs.copyFileSync(
    path.join(ROOT, 'host/packages/std/atomic-file.js'),
    path.join(slotDir, 'host/packages/std/atomic-file.js'),
  );
  fs.copyFileSync(
    path.join(ROOT, 'host/packages/kernel-sdk-ts/protocol.js'),
    path.join(slotDir, 'host/packages/kernel-sdk-ts/protocol.js'),
  );
  return slotDir;
}

test('probe 真实执行：完整槽通过，缺包/缺脚本 fail-closed', async () => {
  const probe = bridgeMod.createProbeRunner({ nodeBin: process.execPath });
  const slotDir = makeProbeFixtureSlot();
  const ok = await probe(slotDir);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(Object.keys(ok.packages).length, 12);
  assert.equal(ok.protocolVersion, 1);
  assert.equal(ok.packages.std.name, '@petri/std');

  fs.rmSync(path.join(slotDir, 'host/packages/kernel/package.json'));
  const broken = await probe(slotDir);
  assert.equal(broken.ok, false);
  assert.equal(broken.error, 'package_json_unreadable');

  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-probe-empty-'));
  const missing = await probe(empty);
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'probe_script_missing');
});

test('probe 超时与 spawn 错误：不悬挂', async () => {
  const makeChild = () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    return child;
  };
  const timeoutProbe = bridgeMod.createProbeRunner({
    nodeBin: 'node',
    spawnImpl: () => makeChild(),
    timeoutMs: 40,
  });
  const slotDir = makeProbeFixtureSlot();
  const timedOut = await timeoutProbe(slotDir);
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.error, 'probe_timeout');

  const errorProbe = bridgeMod.createProbeRunner({
    nodeBin: 'node',
    spawnImpl: () => {
      const child = makeChild();
      setImmediate(() => child.emit('error', new Error('boom')));
      return child;
    },
  });
  const errored = await errorProbe(slotDir);
  assert.equal(errored.ok, false);
  assert.equal(errored.error, 'probe_spawn_error');
});

function startStubServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

test('backend bridge：spawn/排水/健康/活动/快照', async () => {
  const state = { healthy: true, activity: { total: 0, counts: {} }, snapshotBody: null, token: null };
  const { server, port } = await startStubServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const send = (code, body) => {
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (req.url === '/api/health') {
        return send(200, {
          status: 'ok',
          db_ok: state.healthy,
          route_load_failures: [],
          readiness: state.healthy,
        });
      }
      if (req.url === '/api/_internal/activity') {
        return send(200, { ok: true, ...state.activity });
      }
      if (req.url === '/api/_internal/snapshot' && req.method === 'POST') {
        state.snapshotBody = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        state.token = req.headers['x-petri-local-request-token'] || null;
        return send(200, { ok: true, path: state.snapshotBody.targetPath, bytes: 123 });
      }
      return send(404, { ok: false });
    });
  });
  try {
    const calls = [];
    let proc = { killed: false };
    const supervisor = {
      getProcess: () => proc,
      shutdown: (reason) => {
        calls.push(`shutdown:${reason}`);
        proc = null;
      },
      resume: () => calls.push('resume'),
    };
    const startRServer = (reason) => {
      calls.push(`start:${reason}`);
      proc = { killed: false };
      return { ok: true, pid: 4242 };
    };
    const env = {};
    const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-bridge-'));
    const bridge = bridgeMod.createBackendBridge({
      supervisor,
      startRServer,
      port,
      storeRoot,
      token: 'tok-1',
      env,
      pollIntervalMs: 5,
      drainWaitMs: 100,
    });

    await bridge.spawnSlot('/slots/v2');
    assert.equal(env.PETRI_RUNTIME_ROOT, '/slots/v2');
    assert.deepEqual(calls, ['resume', 'start:runtime-switch']);

    assert.equal(await bridge.waitHealthy({ timeoutMs: 500 }), true);
    state.healthy = false;
    assert.equal(await bridge.waitHealthy({ timeoutMs: 60 }), false);
    state.healthy = true;

    state.activity = { total: 3, counts: { toolJobsRunning: 3 } };
    assert.deepEqual(await bridge.getActiveWork(), { total: 3, counts: { toolJobsRunning: 3 } });

    const snap = await bridge.snapshot({ fromVersion: '1.0.0', toVersion: '1.1.0' });
    assert.equal(snap.ok, true);
    assert.equal(snap.bytes, 123);
    assert.equal(state.snapshotBody.targetPath, path.join(storeRoot, 'snapshots', '1.0.0-to-1.1.0.db'));
    assert.equal(state.token, 'tok-1');

    await bridge.drainActive();
    assert.ok(calls.includes('shutdown:runtime-switch'));
    assert.equal(supervisor.getProcess(), null);
  } finally {
    server.close();
  }
});

test('backend bridge：活动端点不可用/非 2xx 时抛错（idle 判据 fail-closed）', async () => {
  const { server, port } = await startStubServer((req, res) => {
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false }));
  });
  try {
    const bridge = bridgeMod.createBackendBridge({
      supervisor: { getProcess: () => null, shutdown() {}, resume() {} },
      startRServer: () => ({ ok: true }),
      port,
      storeRoot: os.tmpdir(),
      pollIntervalMs: 5,
    });
    await assert.rejects(() => bridge.getActiveWork(), /activity_http_503/);
    const snap = await bridge.snapshot({ fromVersion: 'a', toVersion: 'b' });
    assert.equal(snap.ok, false);
  } finally {
    server.close();
  }
});
