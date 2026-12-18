#!/usr/bin/env node
/**
 * scripts/host-sdk-release-drill.mjs — REL-1 本地灰度/发布/回滚演练（不触碰云上资源）。
 *
 * 演练与 docs/aliyun-deployment-implementation-2026-12-15.md §4 对齐的本地可验证流程：
 *   EVAL-1 gate → release pin（commit/node abs path/schema/freeze）→ 本地发布目录 A/B + current symlink
 *   → canary 白名单网关（拒绝→放行）→ full 全量 → 服务切换/回滚（保留 state 任务）
 *   → state 快照回滚（恢复后任务保留）→ 客户端随 release 回滚验证。
 * 产出：RELEASE-PIN-RECORD.json / EVAL-GATE-RESULT.json / RELEASE-DRILL-RESULT.json。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EVAL_SCRIPT = path.join(ROOT, 'scripts', 'host-sdk-eval.mjs');
const PIN_SCRIPT = path.join(ROOT, 'scripts', 'host-sdk-release-pin.mjs');

export function isCanaryAllowed(policy, remoteAddress) {
  if (!policy || policy.stage === 'full') return true;
  const raw = String(remoteAddress || '').replace(/^::ffff:/, '');
  const allowList = Array.isArray(policy.allowList) ? policy.allowList.map(String) : [];
  return allowList.includes('*') || allowList.includes(raw);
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

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function copyDirFiltered(src, dest) {
  fs.cpSync(src, dest, {
    recursive: true,
    filter: (source) => {
      const base = path.basename(source);
      return base !== 'node_modules' && base !== '.git' && base !== '.cache';
    },
  });
}

function copyReleaseRuntime(destDir, marker) {
  fs.mkdirSync(path.join(destDir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(destDir, 'host'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'scripts', 'kernel-protocol-loopback-server.mjs'), path.join(destDir, 'scripts', 'kernel-protocol-loopback-server.mjs'));
  fs.copyFileSync(path.join(ROOT, 'scripts', 'kernel-protocol-orchestration.mjs'), path.join(destDir, 'scripts', 'kernel-protocol-orchestration.mjs'));
  fs.copyFileSync(path.join(ROOT, 'scripts', 'kernel-protocol-ha.mjs'), path.join(destDir, 'scripts', 'kernel-protocol-ha.mjs'));
  copyDirFiltered(path.join(ROOT, 'host', 'packages'), path.join(destDir, 'host', 'packages'));
  copyDirFiltered(path.join(ROOT, 'host', 'server'), path.join(destDir, 'host', 'server'));
  copyDirFiltered(path.join(ROOT, 'libs'), path.join(destDir, 'libs'));
  writeJson(path.join(destDir, 'RELEASE-MARKER.json'), marker);
}

function switchCurrent(currentPath, targetRel) {
  try { fs.unlinkSync(currentPath); } catch (error) { if (!error || error.code !== 'ENOENT') throw error; }
  fs.symlinkSync(targetRel, currentPath, 'dir');
  return fs.realpathSync(currentPath);
}

function startServer({ scriptPath, stateFile, token, cwd }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, '--port', '0', '--state-file', stateFile], {
      cwd,
      env: {
        ...process.env,
        KERNEL_PROTOCOL_TOKEN: token,
        KERNEL_PROTOCOL_MODEL_PROVIDER: 'mock',
        KERNEL_PROTOCOL_TOOL_TIMEOUT_MS: '5000',
        KERNEL_PROTOCOL_OBSERVABILITY_LOG_FILE: '',
        KERNEL_PROTOCOL_OBSERVABILITY_METRICS_FILE: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error('release drill server startup timeout'));
    }, 15000);
    if (typeof timer.unref === 'function') timer.unref();
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      for (const line of stdout.split('\n')) {
        if (!line.trim()) continue;
        let message = null;
        try { message = JSON.parse(line); } catch { message = null; }
        if (message && message.event === 'listening' && !settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ child, port: message.port, logs: () => ({ stdout, stderr }) });
        }
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('exit', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`release drill server exited early code=${code} signal=${signal}`));
    });
  });
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) { resolve(); return; }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      resolve();
    }, 3000);
    if (typeof timer.unref === 'function') timer.unref();
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    try { child.kill('SIGTERM'); } catch { clearTimeout(timer); resolve(); }
  });
}

function httpJson(port, method, pathname, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port, path: pathname, method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(text); } catch { json = null; }
        resolve({ status: res.statusCode, text, json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function createCanaryGateway({ targetPort, policy }) {
  const server = http.createServer((req, res) => {
    if (!isCanaryAllowed(policy, req.socket.remoteAddress)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: { code: 'canary_not_allowed' } }));
      return;
    }
    const upstream = http.request({
      host: '127.0.0.1', port: targetPort, path: req.url, method: req.method, headers: req.headers,
    }, (upRes) => {
      res.writeHead(upRes.statusCode || 502, upRes.headers);
      upRes.pipe(res);
    });
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: { code: 'gateway_upstream_error' } }));
    });
    req.pipe(upstream);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({
      port: server.address().port,
      close: () => new Promise((done) => {
        server.close(() => done());
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      }),
    }));
  });
}

function loadReleaseClientFactory(releaseDir) {
  const mod = require(path.join(releaseDir, 'host', 'packages', 'host-protocol', 'index.js'));
  return mod.createHostProtocolClient;
}

async function runDrillTask(clientFactory, port, token, taskId, goal) {
  const client = clientFactory({ endpoint: { host: '127.0.0.1', port, tls: false }, token, reconnect: { maxAttempts: 2, delayMs: 20 } });
  try {
    const result = await client.runTaskStream({ id: taskId, goal, tools: [], permissions: [] }, {});
    if (result.status !== 'completed') throw new Error(`task ${taskId} status=${result.status}`);
    return result;
  } finally {
    await client.close();
  }
}

async function exportTaskIds(clientFactory, port, token) {
  const client = clientFactory({ endpoint: { host: '127.0.0.1', port, tls: false }, token });
  try {
    const exported = await client.exportState();
    const tasks = exported && exported.data && Array.isArray(exported.data.tasks)
      ? exported.data.tasks
      : (exported && Array.isArray(exported.tasks) ? exported.tasks : []);
    return tasks.map((task) => String(task.id)).sort();
  } finally {
    await client.close();
  }
}

function runNodeScript(script, args) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, HOST_SDK_EVAL_REAL_OPT_IN: '' },
  });
}

export async function runReleaseDrill({ outDir } = {}) {
  if (!outDir) throw new Error('runReleaseDrill requires outDir');
  const outAbs = path.resolve(outDir);
  fs.mkdirSync(outAbs, { recursive: true });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-rel-drill-'));
  const token = crypto.randomBytes(18).toString('hex');
  const deployRoot = path.join(work, 'deploy');
  const releasesDir = path.join(deployRoot, 'releases');
  const currentLink = path.join(deployRoot, 'current');
  const stateDir = path.join(deployRoot, 'state');
  const stateFile = path.join(stateDir, 'state.json');
  const stateBackup = path.join(stateDir, 'backups', 'state-before-rel-b.json');
  const releaseA = path.join(releasesDir, 'rel-a');
  const releaseB = path.join(releasesDir, 'rel-b');
  fs.mkdirSync(path.join(stateDir, 'backups'), { recursive: true });
  copyReleaseRuntime(releaseA, { releaseId: 'rel-a', marker: 'previous' });
  copyReleaseRuntime(releaseB, { releaseId: 'rel-b', marker: 'candidate' });
  const result = {
    schemaVersion: 1,
    kind: 'host-sdk-release-drill-result',
    generatedAt: new Date().toISOString(),
    status: 'running',
    stages: [],
    serviceRollback: null,
    stateSnapshotRollback: null,
    clientRollback: null,
    canary: null,
    stateTasks: {},
  };
  let server = null;
  let gateway = null;
  try {
    const evalGatePath = path.join(work, 'eval-gate-result.json');
    const evalRun = runNodeScript(EVAL_SCRIPT, ['--gate', `--out=${evalGatePath}`]);
    if (evalRun.status !== 0) throw new Error(`EVAL-1 gate failed (exit ${evalRun.status}): ${evalRun.stderr || evalRun.stdout}`);
    const evalGate = JSON.parse(fs.readFileSync(evalGatePath, 'utf8'));
    if (!evalGate.ok) throw new Error('EVAL-1 gate result not ok');
    fs.copyFileSync(evalGatePath, path.join(outAbs, 'EVAL-GATE-RESULT.json'));
    result.evalGate = {
      ok: true,
      scenarios: evalGate.report && Array.isArray(evalGate.report.scenarios) ? evalGate.report.scenarios.length : 0,
      successRatePct: evalGate.report && evalGate.report.summary ? evalGate.report.summary.successRatePct : null,
      totalTokens: evalGate.report && evalGate.report.summary && evalGate.report.summary.usage ? evalGate.report.summary.usage.totalTokens : null,
      costCNY: evalGate.report && evalGate.report.summary && evalGate.report.summary.usage ? evalGate.report.summary.usage.costCNY : null,
    };
    result.stages.push({ name: 'eval_gate', ok: true });

    const pinRecordPath = path.join(work, 'release-pin-record.json');
    const pinWrite = runNodeScript(PIN_SCRIPT, ['--write-record', `--out=${pinRecordPath}`, `--eval-gate-result=${evalGatePath}`]);
    if (pinWrite.status !== 0) throw new Error(`release pin record failed: ${pinWrite.stderr || pinWrite.stdout}`);
    const pinCheck = runNodeScript(PIN_SCRIPT, ['--record', pinRecordPath]);
    if (pinCheck.status !== 0) throw new Error(`release pin validation failed: ${pinCheck.stderr || pinCheck.stdout}`);
    const pinRecord = JSON.parse(fs.readFileSync(pinRecordPath, 'utf8'));
    fs.copyFileSync(pinRecordPath, path.join(outAbs, 'RELEASE-PIN-RECORD.json'));
    result.pin = {
      ok: true,
      commit: pinRecord.code.ref,
      tag: pinRecord.code.tag,
      node: pinRecord.node,
      protocolVersion: pinRecord.protocolVersion,
      protocolSchemaSha256: pinRecord.protocolSchemaSha256,
      hostSdkFreezeSha256: pinRecord.hostSdkFreezeSha256,
      hostSdkVersion: pinRecord.hostSdkVersion,
      evalBaselineSha256: pinRecord.evalBaseline ? pinRecord.evalBaseline.sha256 : null,
    };
    result.stages.push({ name: 'release_pin', ok: true });

    const realA = switchCurrent(currentLink, path.join('releases', 'rel-a'));
    const scriptA = path.join(currentLink, 'scripts', 'kernel-protocol-loopback-server.mjs');
    server = await startServer({ scriptPath: scriptA, stateFile, token, cwd: deployRoot });
    const clientFactoryA = loadReleaseClientFactory(currentLink);
    await runDrillTask(clientFactoryA, server.port, token, 'rel-task-1', 'rel task one');
    const tasksAfterA = await exportTaskIds(clientFactoryA, server.port, token);

    const canaryPolicy = { stage: 'canary', allowList: ['10.0.0.1'] };
    gateway = await createCanaryGateway({ targetPort: server.port, policy: canaryPolicy });
    const denied = await httpJson(gateway.port, 'GET', '/healthz');
    canaryPolicy.allowList = ['127.0.0.1'];
    const allowed = await httpJson(gateway.port, 'GET', '/healthz');
    const describe = await httpJson(gateway.port, 'POST', '/protocol/v1/rpc', {
      token,
      body: { protocolVersion: 1, id: 'rel-drill-describe', kind: 'describe', payload: {} },
    });
    canaryPolicy.stage = 'full';
    const fullHealth = await httpJson(gateway.port, 'GET', '/healthz');
    result.canary = {
      stages: [
        { stage: 'canary', allowList: ['10.0.0.1'], localSourceHttpStatus: denied.status, expect: 403 },
        { stage: 'canary', allowList: ['127.0.0.1'], localSourceHttpStatus: allowed.status, rpcDescribeStatus: describe.status, rpcDescribeOk: Boolean(describe.json && describe.json.ok), expect: 200 },
        { stage: 'full', allowList: ['*'], localSourceHttpStatus: fullHealth.status, expect: 200 },
      ],
      pureChecks: {
        canaryAllowsLoopback: isCanaryAllowed({ stage: 'canary', allowList: ['127.0.0.1'] }, '127.0.0.1'),
        canaryDeniesExternal: isCanaryAllowed({ stage: 'canary', allowList: ['127.0.0.1'] }, '198.51.100.7'),
        fullAllowsExternal: isCanaryAllowed({ stage: 'full', allowList: ['*'] }, '198.51.100.7'),
      },
    };
    if (denied.status !== 403 || allowed.status !== 200 || describe.status !== 200 || fullHealth.status !== 200) {
      throw new Error('canary drill probes failed');
    }
    result.stages.push({ name: 'canary_to_full', ok: true });
    await gateway.close();
    gateway = null;

    await stopChild(server.child);
    server = null;
    fs.copyFileSync(stateFile, stateBackup);
    const snapshotSha = sha256File(stateBackup);
    const snapshotBytes = fs.statSync(stateBackup).size;

    const realB = switchCurrent(currentLink, path.join('releases', 'rel-b'));
    server = await startServer({ scriptPath: path.join(currentLink, 'scripts', 'kernel-protocol-loopback-server.mjs'), stateFile, token, cwd: deployRoot });
    const clientFactoryB = loadReleaseClientFactory(currentLink);
    await runDrillTask(clientFactoryB, server.port, token, 'rel-task-2', 'rel task two');
    const tasksAfterB = await exportTaskIds(clientFactoryB, server.port, token);
    const pidB = server.child.pid;
    result.stages.push({ name: 'deploy_rel_b', ok: true, release: path.basename(realB), tasks: tasksAfterB });

    await stopChild(server.child);
    server = null;
    const realRollback = switchCurrent(currentLink, path.join('releases', 'rel-a'));
    server = await startServer({ scriptPath: path.join(currentLink, 'scripts', 'kernel-protocol-loopback-server.mjs'), stateFile, token, cwd: deployRoot });
    const clientFactoryRollback = loadReleaseClientFactory(currentLink);
    const tasksAfterServiceRollback = await exportTaskIds(clientFactoryRollback, server.port, token);
    const rollbackTask = await runDrillTask(clientFactoryRollback, server.port, token, 'rel-task-3', 'rel task three');
    const pidRollback = server.child.pid;
    result.serviceRollback = {
      ok: realRollback === realA && tasksAfterServiceRollback.includes('rel-task-1') && tasksAfterServiceRollback.includes('rel-task-2') && rollbackTask.status === 'completed' && pidB !== pidRollback,
      previousRelease: path.basename(realA),
      candidateRelease: path.basename(realB),
      currentAfterRollback: path.basename(realRollback),
      pidSwitched: pidB !== pidRollback,
      tasksRetained: tasksAfterServiceRollback,
      clientRollbackTaskStatus: rollbackTask.status,
    };
    if (!result.serviceRollback.ok) throw new Error('service rollback drill failed');
    result.clientRollback = { ok: true, clientPackage: 'host/packages/host-protocol/index.js', release: path.basename(realRollback) };
    result.stages.push({ name: 'service_and_client_rollback', ok: true });

    await stopChild(server.child);
    server = null;
    fs.copyFileSync(stateBackup, stateFile);
    server = await startServer({ scriptPath: path.join(currentLink, 'scripts', 'kernel-protocol-loopback-server.mjs'), stateFile, token, cwd: deployRoot });
    const clientFactoryRestore = loadReleaseClientFactory(currentLink);
    const tasksAfterStateRestore = await exportTaskIds(clientFactoryRestore, server.port, token);
    const restoredTaskRun = await runDrillTask(clientFactoryRestore, server.port, token, 'rel-task-4', 'rel task four');
    result.stateSnapshotRollback = {
      ok: tasksAfterStateRestore.includes('rel-task-1') && !tasksAfterStateRestore.includes('rel-task-2') && restoredTaskRun.status === 'completed',
      snapshotSha256: snapshotSha,
      snapshotBytes,
      tasksAfterRestore: tasksAfterStateRestore,
      resumedServiceTaskStatus: restoredTaskRun.status,
    };
    if (!result.stateSnapshotRollback.ok) throw new Error('state snapshot rollback drill failed');
    result.stages.push({ name: 'state_snapshot_rollback', ok: true });

    result.stateTasks = {
      afterReleaseA: tasksAfterA,
      afterReleaseB: tasksAfterB,
      afterServiceRollback: tasksAfterServiceRollback,
      afterStateSnapshotRestore: tasksAfterStateRestore,
    };
    result.status = 'passed';
    result.ok = true;
    writeJson(path.join(outAbs, 'RELEASE-DRILL-RESULT.json'), result);
    return result;
  } finally {
    if (gateway) { try { await gateway.close(); } catch { /* ignore */ } }
    if (server) await stopChild(server.child);
    fs.rmSync(work, { recursive: true, force: true });
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = typeof args.get('out') === 'string' ? args.get('out') : '';
  if (!outDir) {
    process.stderr.write('[release:host-sdk:drill] --out is required\n');
    process.exitCode = 2;
    return;
  }
  try {
    const result = await runReleaseDrill({ outDir });
    process.stdout.write(`[release:host-sdk:drill] PASS — pin=${result.pin.commit} stages=${result.stages.length} tasksAfterServiceRollback=${result.serviceRollback.tasksRetained.join(',')} tasksAfterStateRestore=${result.stateSnapshotRollback.tasksAfterRestore.join(',')}\n`);
  } catch (error) {
    process.stderr.write(`[release:host-sdk:drill] FAIL: ${error && error.message ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
