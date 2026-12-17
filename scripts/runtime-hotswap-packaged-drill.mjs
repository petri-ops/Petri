#!/usr/bin/env node
/**
 * RUNTIME-HOTSWAP P7 — 打包态真机演练（真实 Petri.app + 真实 petri-server + 真实 SQLite）。
 *
 * 与 dev 级演练（scripts/runtime-hotswap-drill.mjs，stub 后端）的区别：
 *   - 壳是 electron-builder 产出的 Petri.app（Resources/host 为出厂运行时）；
 *   - 槽内容从打包产物 Resources 复制而来（host/{server,shared-backend,shared-packages,packages}
 *     + frontend/dist），依赖走 storeRoot/deps/<depsDigest>/node_modules 共享链接；
 *   - 后端是真实 petri-server（express + better-sqlite3），健康/活动/快照/排水全走真实路由；
 *   - 通过打包窗口的 preload IPC（window.petri.hotswap.*）经 CDP 驱动，覆盖壳→IPC→控制器→桥全链。
 *
 * 步骤：
 *   1. 预装并激活槽 0.0.7（从打包 Resources 构建，server/package.json version=0.0.7）
 *   2. 以 PETRI_RUNTIME_ROOT=槽 0.0.7 启动打包 App → /api/health 就绪（version=0.0.7）
 *   3. 切到槽 0.0.8（server/package.json version=0.0.8）：真实快照落盘、旧 pid 退出、新 pid 健康
 *   4. 手动回滚（restoreSnapshot=true）：指针/健康回 0.0.7，快照恢复成功
 *   5. 切坏槽 0.0.9（server.js 以 77 退出）：健康失败 → 自动回滚 0.0.7 + 隔离 0.0.9
 *
 * 输出：一行 JSON 汇总 + 退出码（0=全部断言通过）；证据写入
 *   acceptance/runtime-hotswap-2026-12-16/packaged-drill.json（可经 PETRI_DRILL_EVIDENCE 覆盖）。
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
const { verifySnapshotFile } = require('../src/main/runtime-snapshot.js');

const APP_PATH = path.resolve(process.env.PETRI_PACKAGED_APP || path.join(ROOT, 'dist', 'mac-arm64', 'Petri.app'));
const EVIDENCE_PATH = path.resolve(
  process.env.PETRI_DRILL_EVIDENCE || path.join(ROOT, 'acceptance/runtime-hotswap-2026-12-16/packaged-drill.json'),
);
const KEEP_SANDBOX = process.env.PETRI_DRILL_KEEP === '1';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const mark = (msg) => process.stderr.write(`[packaged-drill] ${msg}\n`);

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(file) {
  return sha256(fs.readFileSync(file));
}

function copyTree(srcDir, dstDir, { skip = [] } = {}) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store' || skip.includes(entry.name)) continue;
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    const stat = fs.lstatSync(src);
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) copyTree(src, dst, { skip });
    else if (stat.isFile()) fs.copyFileSync(src, dst);
  }
}

function walkFiles(dir, baseDir = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
    const abs = path.join(dir, entry.name);
    const stat = fs.lstatSync(abs);
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) walkFiles(abs, baseDir, out);
    else if (stat.isFile()) out.push(path.relative(baseDir, abs).split(path.sep).join('/'));
  }
  return out.sort();
}

function buildManifest(sourceDir, { version, protocolSchemaSha256, depsDigest, commit }) {
  const files = walkFiles(sourceDir).map((rel) => {
    const abs = path.join(sourceDir, rel);
    const content = fs.readFileSync(abs);
    return { path: rel, sha256: sha256(content), size: content.length };
  });
  return {
    schemaVersion: 1,
    kind: 'petri-runtime-manifest',
    runtimeVersion: version,
    protocolSchemaSha256,
    minShellVersion: '0.0.7',
    ipcContractVersion: 1,
    depsDigest,
    entrypoints: {
      server: 'host/server/server.js',
      frontendDist: 'frontend/dist',
      packagesDir: 'host/packages',
    },
    files,
    builtAt: new Date().toISOString(),
    channel: 'packaged-drill',
    commit,
  };
}

function prepareSlotSource(resources, { version, serverVersion, badServer = false }) {
  const sourceDir = fs.mkdtempSync(path.join(os.tmpdir(), `petri-packaged-slot-${version}-`));
  copyTree(path.join(resources, 'host', 'server'), path.join(sourceDir, 'host', 'server'), {
    skip: ['node_modules', 'runtime.manifest.json', '.verified.json'],
  });
  copyTree(path.join(resources, 'host', 'shared-backend'), path.join(sourceDir, 'host', 'shared-backend'));
  copyTree(path.join(resources, 'host', 'shared-packages'), path.join(sourceDir, 'host', 'shared-packages'));
  copyTree(path.join(resources, 'host', 'packages'), path.join(sourceDir, 'host', 'packages'));
  copyTree(path.join(resources, 'frontend', 'dist'), path.join(sourceDir, 'frontend', 'dist'));
  // 打包态 petri-server 经 ../../src/main/env-coordinator 取端口（server.js/server-main.js/config.js），
  // 槽内必须镜像打包 Resources/src，否则槽内后端启动即 MODULE_NOT_FOUND。
  copyTree(path.join(resources, 'src'), path.join(sourceDir, 'src'));
  const pkgFile = path.join(sourceDir, 'host', 'server', 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  pkg.version = serverVersion;
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  if (badServer) {
    fs.writeFileSync(
      path.join(sourceDir, 'host', 'server', 'server.js'),
      'process.stderr.write("intentional bad runtime (packaged drill)\\n");\nprocess.exit(77);\n',
      'utf8',
    );
  }
  return sourceDir;
}

function installSlot({ storeRoot, resources, version, serverVersion, badServer, protocolSchemaSha256, depsDigest, commit }) {
  const sourceDir = prepareSlotSource(resources, { version, serverVersion, badServer });
  const manifest = buildManifest(sourceDir, { version, protocolSchemaSha256, depsDigest, commit });
  const staged = slots.stageSlot(storeRoot, { version, manifest, sourceDir });
  if (!staged.ok) throw new Error(`stageSlot ${version} failed: ${JSON.stringify(staged.errors)}`);
  const verified = slots.markVerified(storeRoot, version, staged.digest);
  if (!verified.ok) throw new Error(`markVerified ${version} failed: ${JSON.stringify(verified.errors)}`);
  const linkPath = path.join(staged.slotDir, 'host', 'server', 'node_modules');
  if (!fs.existsSync(linkPath)) {
    fs.symlinkSync(path.join('..', '..', '..', '..', 'deps', depsDigest, 'node_modules'), linkPath, 'dir');
  }
  return { version, slotDir: staged.slotDir, digest: staged.digest, fileCount: manifest.files.length };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function fetchHealth(port, timeoutMs = 2000) {
  try {
    const resp = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

async function poll(fn, { timeoutMs, intervalMs = 250, label }) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await fn();
      if (last && last.ok) return last;
    } catch (e) {
      last = { ok: false, error: e && e.message };
    }
    await sleep(intervalMs);
  }
  throw new Error(`poll_timeout:${label}: ${JSON.stringify(last)}`);
}

function createCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve());
    ws.addEventListener('error', (e) => reject(new Error(`cdp_ws_error: ${e && e.message ? e.message : 'unknown'}`)));
  });
  ws.addEventListener('message', (evt) => {
    let msg;
    try {
      msg = JSON.parse(String(evt.data));
    } catch {
      return;
    }
    if (!msg.id || !pending.has(msg.id)) return;
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(`cdp_error:${msg.error.message || JSON.stringify(msg.error)}`));
    else resolve(msg.result);
  });
  return {
    ready,
    close() {
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    },
    send(method, params = {}) {
      const id = nextId;
      nextId += 1;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    async evaluate(expression, { awaitPromise = true } = {}) {
      const result = await this.send('Runtime.evaluate', {
        expression,
        awaitPromise,
        returnByValue: true,
      });
      if (result.exceptionDetails) {
        throw new Error(`evaluate_exception:${result.exceptionDetails.text || 'unknown'}`);
      }
      return result.result ? result.result.value : undefined;
    },
  };
}

async function waitPageTarget(cdpPort, timeoutMs = 30000) {
  return poll(
    async () => {
      try {
        const resp = await fetch(`http://127.0.0.1:${cdpPort}/json/list`, { signal: AbortSignal.timeout(1500) });
        if (!resp.ok) return { ok: false, error: `http_${resp.status}` };
        const list = await resp.json();
        const page = list.find((t) => t.type === 'page' && typeof t.url === 'string' && !t.url.startsWith('devtools://'));
        if (!page || !page.webSocketDebuggerUrl) return { ok: false, error: 'page_target_missing' };
        return { ok: true, target: page };
      } catch (e) {
        return { ok: false, error: e && e.message };
      }
    },
    { timeoutMs, label: 'cdp_page_target' },
  );
}


function spawnPackagedApp({ executable, electronDataDir, cdpPort, baseEnv, extraEnv = {} }) {
  const state = { log: '', port: null, exited: false, exitCode: null, pid: null, cdpPort };
  const env = { ...baseEnv, ...extraEnv };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.PETRI_TEST_INSTANCE;
  const child = spawn(
    executable,
    ['--no-sandbox', `--user-data-dir=${electronDataDir}`, `--remote-debugging-port=${cdpPort}`],
    { cwd: ROOT, detached: true, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  state.pid = child.pid;
  const append = (chunk) => {
    state.log = `${state.log}${String(chunk)}`.slice(-262144);
    const spawned = state.log.match(/petri-server spawned[^\n]*on :(\d+)/);
    const attached = state.log.match(/already healthy at :(\d+)/);
    if (spawned) state.port = Number(spawned[1]);
    else if (attached) state.port = Number(attached[1]);
  };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  child.on('exit', (code) => {
    state.exited = true;
    state.exitCode = code;
  });
  return { child, state };
}

async function stopPackagedApp(app, { timeoutMs = 15000, signalGroup = true } = {}) {
  const { child, state } = app;
  if (!state.exited) {
    try {
      if (signalGroup) process.kill(-child.pid, 'SIGTERM');
      else process.kill(child.pid, 'SIGTERM');
    } catch {
      /* already gone */
    }
  }
  const deadline = Date.now() + timeoutMs;
  while (!state.exited && Date.now() < deadline) await sleep(150);
  if (!state.exited) {
    try {
      if (signalGroup) process.kill(-child.pid, 'SIGKILL');
      else process.kill(child.pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
  return state.exited;
}

async function waitAppHealthy(state, label, timeoutMs = 120000) {
  return poll(
    async () => {
      if (state.exited) return { ok: false, error: `app_exited_${state.exitCode}` };
      if (!state.port) return { ok: false, error: 'port_not_logged' };
      const health = await fetchHealth(state.port);
      if (!health || health.status !== 'ok' || health.db_ok !== true) return { ok: false, health };
      return { ok: true, health };
    },
    { timeoutMs, label, intervalMs: 400 },
  );
}

async function main() {
  const contents = path.join(APP_PATH, 'Contents');
  const executable = path.join(contents, 'MacOS', 'Petri');
  const resources = path.join(contents, 'Resources');
  for (const required of [
    executable,
    path.join(resources, 'host', 'server', 'server.js'),
    path.join(resources, 'host', 'server', 'runtime-probe.js'),
    path.join(resources, 'host', 'packages', 'kernel-sdk-ts', 'protocol.js'),
    path.join(resources, 'host', 'server', 'node_modules'),
    path.join(resources, 'frontend', 'dist', 'index.html'),
  ]) {
    if (!fs.existsSync(required)) throw new Error(`packaged_app_incomplete: missing ${required}`);
  }
  const plistText = fs.readFileSync(path.join(contents, 'Info.plist'), 'utf8');
  const appVersionMatch = plistText.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/);
  const shellVersion = appVersionMatch ? appVersionMatch[1] : '0.0.7';

  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-packaged-drill-'));
  const dataDir = path.join(sandbox, 'data');
  const electronDataDir = path.join(sandbox, 'electron-data');
  const storeRoot = path.join(sandbox, 'runtimes');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(electronDataDir, { recursive: true });
  fs.mkdirSync(storeRoot, { recursive: true });

  const protocolSchemaSha256 = sha256File(path.join(resources, 'host', 'packages', 'kernel-sdk-ts', 'protocol.js'));
  const depsDigest = sha256(`petri-deps:${shellVersion}:${fs.readFileSync(path.join(resources, 'host', 'server', 'package.json'), 'utf8')}`);
  const commit = process.env.PETRI_DRILL_COMMIT || '0000000';

  // 共享依赖：deps/<depsDigest>/node_modules（演练用逐项链接指向打包依赖树 +
  // electron 空导出 shim；三槽共用同一 depsDigest。正式安装走内容寻址复制，不在本演练范围）
  const depsTarget = path.join(storeRoot, 'deps', depsDigest, 'node_modules');
  fs.mkdirSync(depsTarget, { recursive: true });
  // 镜像打包态两级解析：core 嵌套树优先，缺失项回落 Resources/node_modules（生产依赖 + electron shim）
  for (const sourceTree of [path.join(resources, 'host', 'server', 'node_modules'), path.join(resources, 'node_modules')]) {
    if (!fs.existsSync(sourceTree)) continue;
    for (const entry of fs.readdirSync(sourceTree)) {
      if (entry.startsWith('.') || entry === '.DS_Store') continue;
      const dst = path.join(depsTarget, entry);
      if (fs.existsSync(dst)) continue;
      fs.symlinkSync(path.join(sourceTree, entry), dst, 'dir');
    }
  }
  // 槽内 src/main/* 的模块向上解析到 storeRoot/node_modules（槽目录外，不进清单校验）
  const rootModulesLink = path.join(storeRoot, 'node_modules');
  if (!fs.existsSync(rootModulesLink)) fs.symlinkSync(depsTarget, rootModulesLink, 'dir');

  const steps = [];
  const slotInfo = {};
  for (const spec of [
    { version: '0.0.7', serverVersion: '0.0.7' },
    { version: '0.0.8', serverVersion: '0.0.8' },
    { version: '0.0.9', serverVersion: '0.0.9', badServer: true },
  ]) {
    slotInfo[spec.version] = installSlot({
      storeRoot,
      resources,
      ...spec,
      protocolSchemaSha256,
      depsDigest,
      commit,
    });
  }
  mark('slots-installed');
  const activated = slots.activateSlot(storeRoot, '0.0.7', { digest: slotInfo['0.0.7'].digest });
  assert.equal(activated.ok, true, `activateSlot 0.0.7: ${JSON.stringify(activated.errors)}`);
  steps.push({
    step: 'install_slots',
    ok: true,
    slots: Object.fromEntries(Object.entries(slotInfo).map(([v, info]) => [v, { files: info.fileCount, digest: info.digest }])),
  });

  const cdpPort = await freePort();
  const state = { log: '', port: null, exited: false, exitCode: null };
  const appEnv = {
    ...process.env,
    NODE_ENV: 'production',
    PETRI_LOCAL_DATA_DIR: dataDir,
    PETRI_RUNTIME_STORE_ROOT: storeRoot,
    PETRI_RUNTIME_ROOT: slotInfo['0.0.7'].slotDir,
    // 无头演练：关闭 safeStorage（macOS Keychain 弹窗在非交互环境会阻塞主进程启动）
    PETRI_DISABLE_SAFE_STORAGE: '1',
  };
  delete appEnv.ELECTRON_RUN_AS_NODE;
  delete appEnv.PETRI_TEST_INSTANCE;
  const child = spawn(
    executable,
    [`--no-sandbox`, `--user-data-dir=${electronDataDir}`, `--remote-debugging-port=${cdpPort}`],
    {
      cwd: ROOT,
      detached: true,
      env: appEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const append = (chunk) => {
    state.log = `${state.log}${String(chunk)}`.slice(-262144);
    const spawned = state.log.match(/petri-server spawned[^\n]*on :(\d+)/);
    const attached = state.log.match(/already healthy at :(\d+)/);
    if (spawned) state.port = Number(spawned[1]);
    else if (attached) state.port = Number(attached[1]);
  };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  child.on('exit', (code) => {
    state.exited = true;
    state.exitCode = code;
  });

  let cdp = null;
  let ok = false;
  let failure = null;
  try {
    await poll(
      async () => {
        if (state.exited) return { ok: false, error: `app_exited_${state.exitCode}` };
        if (!state.port) return { ok: false, error: 'port_not_logged' };
        const health = await fetchHealth(state.port);
        if (!health || health.status !== 'ok' || health.db_ok !== true) return { ok: false, health };
        return { ok: true, health };
      },
      { timeoutMs: 120000, label: 'packaged_app_health', intervalMs: 400 },
    );
    const initialHealth = await fetchHealth(state.port);
    assert.equal(initialHealth.version, '0.0.7', `initial health version: ${initialHealth.version}`);
    const initialPid = initialHealth.pid;
    assert.equal(initialHealth.dataDir, dataDir, 'health.dataDir should equal sandbox dataDir');
    steps.push({
      step: 'boot_slot_v1',
      ok: true,
      port: state.port,
      pid: initialPid,
      version: initialHealth.version,
      readiness: initialHealth.readiness,
      dataDirMatches: initialHealth.dataDir === dataDir,
    });

  mark('boot-healthy');
    const target = await waitPageTarget(cdpPort);
    cdp = createCdp(target.target.webSocketDebuggerUrl);
    await cdp.ready;
    const hasBridge = await poll(
      async () => {
        const present = await cdp.evaluate(
          'Boolean(window.petri && window.petri.hotswap && typeof window.petri.hotswap.switch === "function")',
        );
        return { ok: present === true };
      },
      { timeoutMs: 20000, label: 'preload_hotswap_bridge' },
    );
    assert.equal(hasBridge.ok, true);
    const status0 = await cdp.evaluate('window.petri.hotswap.status()');
    assert.equal(status0.ok, true, `status0: ${JSON.stringify(status0)}`);
    assert.equal(status0.activeSlot && status0.activeSlot.version, '0.0.7');
    steps.push({ step: 'ipc_status_initial', ok: true, activeSlot: status0.activeSlot, shellVersion: status0.shellVersion });

    // ── 切到 0.0.8 ───────────────────────────────────────────
    let switchResult = null;
    try {
      switchResult = await cdp.evaluate(
        'window.petri.hotswap.switch("0.0.8", { reason: "packaged-drill", healthTimeoutMs: 30000 }).catch((e) => ({ ok: false, error: String(e) }))',
        { awaitPromise: true },
      );
    } catch (e) {
      switchResult = { ok: false, evaluateError: e && e.message };
    }
    mark(`switch-result ${JSON.stringify(switchResult)}`);
    if (switchResult && switchResult.ok === false) {
      throw new Error(`switch_rejected: ${JSON.stringify(switchResult)}`);
    }
  mark('switch-triggered');
    const switched = await poll(
      async () => {
        const health = await fetchHealth(state.port);
        const current = slots.readCurrent(storeRoot);
        const snapFile = path.join(storeRoot, 'snapshots', '0.0.7-to-0.0.8.db');
        const snapOk = fs.existsSync(snapFile) && verifySnapshotFile(snapFile).ok;
        if (!health || health.status !== 'ok' || !current) return { ok: false, health, current };
        const done = current.version === '0.0.8' && health.version === '0.0.8' && health.pid !== initialPid && snapOk;
        return { ok: done, current, health, snapOk };
      },
      { timeoutMs: 90000, label: 'switch_to_v2', intervalMs: 400 },
    );
    const v2Health = switched.health;
    assert.equal(pidAlive(initialPid), false, 'old 0.0.7 pid should have exited');
    const snapFile = path.join(storeRoot, 'snapshots', '0.0.7-to-0.0.8.db');
    const snapSha = sha256File(snapFile);
    const runtimeState = JSON.parse(fs.readFileSync(path.join(storeRoot, 'runtime-state.json'), 'utf8'));
    assert.equal(runtimeState.slot, slotInfo['0.0.8'].slotDir, 'runtime-state.json slot should point to 0.0.8 slot');
    steps.push({
      step: 'switch_to_v2',
      ok: true,
      oldPid: initialPid,
      oldPidAlive: pidAlive(initialPid),
      newPid: v2Health.pid,
      version: v2Health.version,
      snapshot: '0.0.7-to-0.0.8.db',
      snapshotSha256: snapSha,
      snapshotBytes: fs.statSync(snapFile).size,
      runtimeStateSlot: runtimeState.slot,
    });

    // ── 手动回滚（含快照恢复） ───────────────────────────────
    const rollbackResult = await cdp.evaluate(
      'window.petri.hotswap.rollback({ reason: "packaged-drill", restoreSnapshot: true, healthTimeoutMs: 30000 })',
      { awaitPromise: true },
    );
    mark(`rollback-result ${JSON.stringify(rollbackResult)}`);
    assert.equal(rollbackResult && rollbackResult.ok, true, `rollback rejected: ${JSON.stringify(rollbackResult)}`);
  mark('rollback-triggered');
    const rolled = await poll(
      async () => {
        const health = await fetchHealth(state.port);
        const current = slots.readCurrent(storeRoot);
        if (!health || health.status !== 'ok' || !current) return { ok: false, health, current };
        const done = current.version === '0.0.7' && health.version === '0.0.7' && health.pid !== v2Health.pid;
        return { ok: done, current, health };
      },
      { timeoutMs: 90000, label: 'manual_rollback', intervalMs: 400 },
    );
    const dbPath = path.join(dataDir, 'petri.db');
    assert.equal(pidAlive(v2Health.pid), false, '0.0.8 pid should have exited after rollback');
    assert.equal(fs.existsSync(dbPath), true, 'restored DB file should exist');
    steps.push({
      step: 'manual_rollback',
      ok: true,
      version: rolled.health.version,
      pid: rolled.health.pid,
      rolledBackFromPid: v2Health.pid,
      rolledBackFromAlive: pidAlive(v2Health.pid),
      pointer: rolled.current,
      restoredDbExists: fs.existsSync(dbPath),
    });

    // ── 坏槽 0.0.9：健康失败 → 自动回滚 + 隔离 ───────────────
    const badSwitchResult = await cdp.evaluate(
      'window.petri.hotswap.switch("0.0.9", { reason: "packaged-drill", healthTimeoutMs: 12000 })',
      { awaitPromise: true },
    );
    mark(`bad-switch-result ${JSON.stringify(badSwitchResult)}`);
    assert.equal(badSwitchResult && badSwitchResult.ok, false, 'bad slot switch should fail health check');
  mark('auto-rollback-triggered');
    const autoRolled = await poll(
      async () => {
        const health = await fetchHealth(state.port);
        const current = slots.readCurrent(storeRoot);
        const quarantineDir = path.join(storeRoot, 'quarantine');
        const quarantined = fs.existsSync(quarantineDir)
          ? fs.readdirSync(quarantineDir).filter((name) => name.startsWith('0.0.9-'))
          : [];
        const status = await cdp.evaluate('window.petri.hotswap.status()');
        if (!health || health.status !== 'ok' || !current) return { ok: false, health, current };
        const done =
          current.version === '0.0.7' &&
          health.version === '0.0.7' &&
          health.pid !== rolled.health.pid &&
          quarantined.length > 0 &&
          status &&
          status.lastError &&
          status.lastError.code === 'health_failed';
        return { ok: done, current, health, quarantined, status };
      },
      { timeoutMs: 90000, label: 'auto_rollback_bad_slot', intervalMs: 500 },
    );
    const slotsAfter = slots.listSlots(storeRoot).map((s) => s.version);
    assert.equal(slotsAfter.includes('0.0.9'), false, 'quarantined 0.0.9 should not remain in slots');
    steps.push({
      step: 'health_failure_auto_rollback',
      ok: true,
      version: autoRolled.health.version,
      pid: autoRolled.health.pid,
      pointerVersion: autoRolled.current.version,
      quarantine: autoRolled.quarantined,
      lastError: autoRolled.status.lastError,
      remainingSlots: slotsAfter,
    });
    ok = true;
  } catch (e) {
    failure = e && e.stack ? e.stack : String(e);
  } finally {
    if (cdp) cdp.close();
    if (!state.exited) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        /* already gone */
      }
    }
    const deadline = Date.now() + 15000;
    while (!state.exited && Date.now() < deadline) await sleep(150);
    if (!state.exited) {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        /* already gone */
      }
    }
  }

  const healthAfterStop = state.port ? await fetchHealth(state.port, 800) : null;

  // ── P6 detach → attach 实机链路 ─────────────────────────────
  if (ok) {
    let appB = null;
    let appC = null;
    let detachedPid = null;
    let detachedPort = null;
    let cleanupDone = false;
    try {
      mark('detach-attach-phase');
      const baseEnv = {
        ...process.env,
        NODE_ENV: 'production',
        PETRI_LOCAL_DATA_DIR: dataDir,
        PETRI_RUNTIME_STORE_ROOT: storeRoot,
        PETRI_RUNTIME_ROOT: slotInfo['0.0.7'].slotDir,
        // 无头演练：关闭 safeStorage（与初始 appEnv 一致；detach/attach 壳同样需避免 Keychain 阻塞）
        PETRI_DISABLE_SAFE_STORAGE: '1',
      };
      // 1) 壳 B 以 detach 模式启动并优雅退出：server 不被排水/杀，继续持有在途
      appB = spawnPackagedApp({
        executable,
        electronDataDir,
        cdpPort: await freePort(),
        baseEnv,
        extraEnv: { PETRI_DETACH_SERVER_ON_QUIT: '1' },
      });
      await waitAppHealthy(appB.state, 'detach_boot');
      const healthB = await fetchHealth(appB.state.port);
      detachedPid = healthB.pid;
      detachedPort = appB.state.port;
      // 等壳完成 main() 后半段（setupRuntimeHotswap 写 runtime-state）再退出
      await poll(
        async () => {
          try {
            const st = JSON.parse(fs.readFileSync(path.join(storeRoot, 'runtime-state.json'), 'utf8'));
            return { ok: st.pid === detachedPid && st.version === '0.0.7' && st.minShellVersion === '0.0.7', st };
          } catch (e) {
            return { ok: false, error: e && e.message };
          }
        },
        { timeoutMs: 30000, label: 'runtime_state_written', intervalMs: 250 },
      );
      await stopPackagedApp(appB, { signalGroup: false });
      assert.equal(appB.state.exited, true, 'detach shell should exit');
      await poll(
        async () => {
          const health = await fetchHealth(appB.state.port);
          return { ok: Boolean(health && health.status === 'ok' && health.pid === detachedPid), health };
        },
        { timeoutMs: 15000, label: 'detached_server_alive', intervalMs: 300 },
      );
      const detachState = JSON.parse(fs.readFileSync(path.join(storeRoot, 'runtime-state.json'), 'utf8'));
      assert.equal(detachState.pid, detachedPid, 'runtime-state.pid should equal detached server pid');
      assert.equal(detachState.version, '0.0.7', 'runtime-state.version should be active slot version');
      assert.equal(detachState.minShellVersion, '0.0.7', 'runtime-state.minShellVersion should come from manifest');
      assert.equal(detachState.dataDir, dataDir, 'runtime-state.dataDir should match sandbox dataDir');
      steps.push({
        step: 'detach_on_quit',
        ok: true,
        shellPid: appB.state.pid,
        shellExited: appB.state.exited,
        serverPid: detachedPid,
        serverAliveAfterShellExit: true,
        runtimeState: detachState,
      });

      // 2) 新壳 C 启动：读 runtime-state + 身份探活 → attach 既有进程，不 spawn 新后端
      appC = spawnPackagedApp({
        executable,
        electronDataDir,
        cdpPort: await freePort(),
        baseEnv,
      });
      await waitAppHealthy(appC.state, 'attach_boot');
      const healthC = await fetchHealth(appC.state.port);
      assert.equal(healthC.pid, detachedPid, 'new shell should attach existing server pid');
      assert.match(appC.state.log, /attaching, no spawn/, 'new shell log should record attach (no spawn)');
      const targetC = await waitPageTarget(appC.state.cdpPort);
      steps.push({
        step: 'attach_on_restart',
        ok: true,
        shellPid: appC.state.pid,
        serverPid: healthC.pid,
        sameServerPid: healthC.pid === detachedPid,
        attachedWithoutSpawn: /attaching, no spawn/.test(appC.state.log),
        pageUrl: targetC.target.url,
      });
      await stopPackagedApp(appC, { signalGroup: true });

      // 3) 清理被 attach 的独立 server（显式排水端点，带本机 token）
      const tokenFile = path.join(dataDir, 'local-request-token');
      const token = fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8').trim() : '';
      await fetch(`http://127.0.0.1:${detachedPort}/api/_internal/shutdown`, {
        method: 'POST',
        headers: token ? { 'x-petri-local-request-token': token } : {},
        signal: AbortSignal.timeout(3000),
      }).catch(() => {});
      await poll(
        async () => ({ ok: (await fetchHealth(detachedPort, 600)) === null }),
        { timeoutMs: 15000, label: 'detached_server_stopped', intervalMs: 300 },
      );
      cleanupDone = true;
      steps.push({ step: 'detached_server_cleanup', ok: true, serverPid: detachedPid, backendStopped: true });
    } catch (e) {
      ok = false;
      failure = e && e.stack ? e.stack : String(e);
    } finally {
      if (appC && !appC.state.exited) await stopPackagedApp(appC, { signalGroup: true });
      if (appB && !appB.state.exited) await stopPackagedApp(appB, { signalGroup: false });
      if (!cleanupDone && detachedPid && detachedPort) {
        try {
          const tokenFile = path.join(dataDir, 'local-request-token');
          const token = fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8').trim() : '';
          await fetch(`http://127.0.0.1:${detachedPort}/api/_internal/shutdown`, {
            method: 'POST',
            headers: token ? { 'x-petri-local-request-token': token } : {},
            signal: AbortSignal.timeout(3000),
          });
        } catch {
          /* cleanup best-effort */
        }
        await poll(
          async () => ({ ok: !pidAlive(detachedPid) }),
          { timeoutMs: 10000, label: 'cleanup_detached_server', intervalMs: 250 },
        ).catch(() => {});
      }
    }
  }

  const evidence = {
    kind: 'runtime-hotswap-packaged-drill',
    at: new Date().toISOString(),
    appPath: APP_PATH,
    shellVersion,
    launchArgs: ['--no-sandbox'],
    sandbox,
    ok,
    failure,
    steps,
    backendStoppedAfterQuit: healthAfterStop === null,
    appExited: state.exited,
    appExitCode: state.exitCode,
    logTail: ok ? undefined : state.log.slice(-4000),
  };
  fs.mkdirSync(path.dirname(EVIDENCE_PATH), { recursive: true });
  fs.writeFileSync(EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  if (!KEEP_SANDBOX) {
    try {
      fs.rmSync(sandbox, { recursive: true, force: true });
    } catch {
      /* 临时目录清理 best-effort */
    }
  } else {
    evidence.sandboxKept = true;
  }
  process.stdout.write(`${JSON.stringify(evidence)}\n`);
  if (!ok) process.exit(1);
}

main().catch((e) => {
  process.stderr.write(`[runtime-hotswap-packaged-drill] FAIL: ${e && e.stack ? e.stack : e}\n`);
  process.exit(1);
});
