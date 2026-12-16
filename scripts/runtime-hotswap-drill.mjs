#!/usr/bin/env node
/**
 * RUNTIME-HOTSWAP P7 — 本地端到端演练（dev 级，真实子进程 + 真实模块）。
 *
 * 演练内容（stub server 只替身 petri-server 的 HTTP 面，槽/清单/校验/指针/编排/
 * probe/快照/隔离/桥全部用真实模块与真实子进程）：
 *   1. 两个真实槽 v1.0.0 / v1.1.0（probe 用仓库真实 runtime-probe.js + 真实包文件）
 *   2. 首次激活 v1.0.0 → 健康 → 指针 v1.0.0
 *   3. 有在途工作 → busy 不切；清空 → 切到 v1.1.0（旧进程退出、新 pid、快照落盘）
 *   4. 手动回滚 → 回 v1.0.0（再次换进程）
 *   5. 候选 v1.2.0 健康失败 → 自动回滚 + 隔离 + 指针保持 v1.0.0
 *
 * 输出：一行 JSON 汇总 + 退出码（0=全部断言通过）。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const slots = require('../src/main/runtime-slots.js');
const { createSlotController } = require('../src/main/runtime-slot-controller.js');
const { createProbeRunner, createBackendBridge } = require('../src/main/runtime-backend-bridge.js');
const { verifySnapshotFile } = require('../src/main/runtime-snapshot.js');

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

const STUB_SERVER = `const http = require('http');
const fs = require('fs');
const path = require('path');
const version = require('../../package.json').version;
const failFlag = path.join(__dirname, 'health.fail');
const port = Number(process.env.DRILL_PORT);
const activityFile = process.env.DRILL_ACTIVITY_FILE;
const server = http.createServer((req, res) => {
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.url === '/api/health') {
    if (fs.existsSync(failFlag)) return send(503, { status: 'degraded', db_ok: false });
    return send(200, { status: 'ok', db_ok: true, readiness: true, route_load_failures: [], version, pid: process.pid });
  }
  if (req.url === '/api/_internal/activity') {
    let total = 0;
    try { total = Number(JSON.parse(fs.readFileSync(activityFile, 'utf8')).total) || 0; } catch {}
    return send(200, { ok: true, total, counts: { drill: total } });
  }
  if (req.url === '/api/_internal/snapshot' && req.method === 'POST') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        fs.mkdirSync(path.dirname(body.targetPath), { recursive: true });
        fs.writeFileSync(body.targetPath, Buffer.concat([Buffer.from('SQLite format 3\\u0000', 'latin1'), Buffer.from('drill-' + version)]));
        return send(200, { ok: true, path: body.targetPath, bytes: fs.statSync(body.targetPath).size });
      } catch (e) { return send(500, { ok: false, error: e.message }); }
    });
    return;
  }
  if (req.url === '/api/_internal/shutdown') {
    send(200, { ok: true });
    setTimeout(() => process.exit(0), 20);
    return;
  }
  return send(404, { ok: false });
});
server.listen(port, '127.0.0.1');
process.on('SIGTERM', () => process.exit(0));
`;

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function buildSlotSource(version, protocolSha) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `petri-drill-src-${version}-`));
  const files = new Map();
  const put = (rel, content) => {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    files.set(rel, Buffer.isBuffer(content) ? content : Buffer.from(content));
  };
  put('host/server/server.js', STUB_SERVER);
  put('host/server/runtime-probe.js', fs.readFileSync(path.join(ROOT, 'host/server/runtime-probe.js')));
  put('frontend/dist/index.html', `<html>${version}</html>`);
  for (const pkg of PACKAGE_DIRS) {
    put(`host/packages/${pkg}/package.json`, fs.readFileSync(path.join(ROOT, 'host/packages', pkg, 'package.json')));
  }
  put('host/packages/std/atomic-file.js', fs.readFileSync(path.join(ROOT, 'host/packages/std/atomic-file.js')));
  put('host/packages/kernel-sdk-ts/protocol.js', fs.readFileSync(path.join(ROOT, 'host/packages/kernel-sdk-ts/protocol.js')));
  // 槽版本标识（stub 读取）
  put('package.json', JSON.stringify({ name: 'drill-slot', version }, null, 2));
  const entries = [...files.entries()]
    .map(([rel, buf]) => ({ path: rel, sha256: sha256(buf), size: buf.length }))
    .sort((a, b) => a.path.localeCompare(b.path));
  const manifest = {
    schemaVersion: 1,
    kind: 'petri-runtime-manifest',
    runtimeVersion: version,
    protocolSchemaSha256: protocolSha,
    minShellVersion: '0.0.7',
    ipcContractVersion: 1,
    depsDigest: 'b'.repeat(64),
    entrypoints: { server: 'host/server/server.js', frontendDist: 'frontend/dist', packagesDir: 'host/packages' },
    channel: 'stable',
    commit: 'abcdef1',
    builtAt: '2026-12-16T00:00:00.000Z',
    files: entries,
  };
  return { dir, manifest };
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitUntil(fn, timeoutMs = 5000, intervalMs = 50) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

async function main() {
  const protocolFile = path.join(ROOT, 'host/packages/kernel-sdk-ts/protocol.js');
  const protocolSha = sha256(fs.readFileSync(protocolFile));
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-drill-store-'));
  const port = await freePort();
  const activityFile = path.join(storeRoot, 'activity.json');
  fs.writeFileSync(activityFile, JSON.stringify({ total: 0 }));

  const installSlot = (version) => {
    const { dir, manifest } = buildSlotSource(version, protocolSha);
    const staged = slots.stageSlot(storeRoot, { version, manifest, sourceDir: dir });
    assert.equal(staged.ok, true, JSON.stringify(staged.errors));
    const verified = slots.markVerified(storeRoot, version, staged.digest);
    assert.equal(verified.ok, true, JSON.stringify(verified.errors));
    return { version, digest: staged.digest, manifest };
  };
  installSlot('1.0.0');
  installSlot('1.1.0');
  installSlot('1.2.0');

  let proc = null;
  const supervisor = {
    getProcess: () => proc,
    shutdown: () => {
      const child = proc;
      proc = null;
      if (child && !child.killed) {
        try { child.kill('SIGTERM'); } catch { /* ignore */ }
      }
    },
    resume: () => {},
  };
  const startRServer = () => {
    const slotDir = process.env.PETRI_RUNTIME_ROOT;
    const child = spawn(process.execPath, [path.join(slotDir, 'host/server/server.js')], {
      env: { ...process.env, DRILL_PORT: String(port), DRILL_ACTIVITY_FILE: activityFile },
      stdio: 'ignore',
    });
    proc = child;
    return { ok: true, pid: child.pid };
  };
  const bridge = createBackendBridge({
    supervisor,
    startRServer,
    port,
    storeRoot,
    env: process.env,
    pollIntervalMs: 30,
    drainWaitMs: 3000,
  });
  const probeSlot = createProbeRunner({ nodeBin: process.execPath });
  const events = [];
  const controller = createSlotController({
    storeRoot,
    shellVersion: '0.0.7',
    ipcContractVersion: 1,
    protocolSchemaSha256: protocolSha,
    deps: {
      ...bridge,
      probeSlot,
      notify: (evt) => events.push(evt.type),
    },
  });

  const result = { steps: [], events };
  try {
    // 1.5 模拟壳自带运行时已在场（首个活动槽接管前有后端在跑，可读在途计数/做快照）
    process.env.PETRI_RUNTIME_ROOT = path.join(slots.runtimePaths(storeRoot).slots, '1.0.0');
    startRServer();
    assert.equal(await bridge.waitHealthy({ timeoutMs: 5000 }), true, 'pre-started backend healthy');

    // 2. 首次激活
    const first = await controller.switchTo('1.0.0');
    assert.equal(first.ok, true, JSON.stringify(first));
    const pid1 = proc.pid;
    result.steps.push({ step: 'activate_v1', ok: true, pid: pid1, version: slots.readCurrent(storeRoot).version });

    // 3. 在途工作 → busy
    fs.writeFileSync(activityFile, JSON.stringify({ total: 1 }));
    const busy = await controller.switchTo('1.1.0');
    assert.equal(busy.ok, false);
    assert.equal(busy.code, 'busy');
    assert.equal(proc.pid, pid1);
    result.steps.push({ step: 'busy_blocks_switch', ok: true, code: busy.code });

    // 4. 清空后切换 v1.1.0
    fs.writeFileSync(activityFile, JSON.stringify({ total: 0 }));
    const second = await controller.switchTo('1.1.0');
    assert.equal(second.ok, true, JSON.stringify(second));
    const pid2 = proc.pid;
    assert.notEqual(pid2, pid1);
    assert.equal(await waitUntil(() => !pidAlive(pid1)), true, 'old process should exit');
    assert.equal(slots.readCurrent(storeRoot).version, '1.1.0');
    const snapPath = path.join(storeRoot, 'snapshots', '1.0.0-to-1.1.0.db');
    assert.equal(verifySnapshotFile(snapPath).ok, true, 'snapshot should exist and be sqlite');
    result.steps.push({ step: 'switch_to_v1_1', ok: true, oldPid: pid1, newPid: pid2, snapshot: path.basename(snapPath) });

    // 5. 手动回滚
    const rolled = await controller.rollback();
    assert.equal(rolled.ok, true, JSON.stringify(rolled));
    const pid3 = proc.pid;
    assert.notEqual(pid3, pid2);
    assert.equal(await waitUntil(() => !pidAlive(pid2)), true, 'v1.1 process should exit');
    assert.equal(slots.readCurrent(storeRoot).version, '1.0.0');
    result.steps.push({ step: 'manual_rollback', ok: true, version: rolled.version, pid: pid3 });

    // 6. 候选 v1.2.0 健康失败 → 自动回滚到 v1.0.0 + 隔离候选
    const v12Dir = path.join(slots.runtimePaths(storeRoot).slots, '1.2.0');
    fs.writeFileSync(path.join(v12Dir, 'host/server/health.fail'), '1');
    const failed = await controller.switchTo('1.2.0');
    assert.equal(failed.ok, false, JSON.stringify(failed));
    assert.equal(failed.code, 'health_failed');
    assert.equal(failed.rolledBack, true);
    assert.equal(failed.restored, true);
    const pid4 = proc.pid;
    assert.notEqual(pid4, pid3);
    assert.equal(await waitUntil(() => !pidAlive(pid3)), true, 'failed candidate process should exit');
    assert.equal(slots.readCurrent(storeRoot).version, '1.0.0');
    assert.equal(fs.existsSync(path.join(slots.runtimePaths(storeRoot).slots, '1.2.0')), false);
    result.steps.push({ step: 'health_failure_auto_rollback', ok: true, code: failed.code, restored: failed.restored, pid: pid4 });
  } finally {
    if (proc && !proc.killed) {
      try { proc.kill('SIGTERM'); } catch { /* ignore */ }
    }
  }

  // 收尾校验：隔离目录有坏版本
  const quarantine = fs.readdirSync(slots.runtimePaths(storeRoot).quarantine);
  result.quarantine = quarantine;
  result.ok = true;
  console.log(JSON.stringify(result));
}

main().catch((e) => {
  console.error('[runtime-hotswap-drill] FAIL:', e && e.stack ? e.stack : e);
  process.exit(1);
});
