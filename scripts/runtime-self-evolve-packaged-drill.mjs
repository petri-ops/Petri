#!/usr/bin/env node
/**
 * SELF-EVOLVE-RUNTIME S6 — 打包态自进化真机演练（真实 Petri.app + 真实 petri-server + 真实 SQLite）。
 *
 * 覆盖：
 *   - S1：用 runtime-slot-builder 从打包 Resources 自产初始槽 0.0.7；候选变更（临时源码树）
 *         由 S3 闭环内部再次调用 builder 自产槽 0.0.8（不手工拼槽）。
 *   - S2：双端口零排队切换（候选备用端口健康 → 切指针/activePort → 旧主端口排空退役）。
 *   - S3：IPC `hotswap.evolveRun` 驱动完整闭环（构建→迁移→probe→健康→切换→观察窗→evidence）。
 *   - S5：设置页「关于」区 RuntimeEvolutionPanel 实机渲染当前槽版本。
 *   - 失败兜底：坏候选 0.0.9（server.js exit 77）→ 健康失败 → 隔离 + 指针/活动端口不变 + evidence。
 *   - 壳层 detach/attach 兼容数据：runtime-state.json 指向新槽版本/活动端口/dataDir。
 *
 * 输出：一行 JSON 汇总 + 退出码（0=全部断言通过）；证据写入
 *   acceptance/self-evolve-runtime-2026-12-17/packaged-self-evolve-drill.json
 *   （可经 PETRI_DRILL_EVIDENCE 覆盖）。
 */
import assert from 'node:assert/strict';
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
const { buildSlot } = require('../src/main/runtime-slot-builder.js');

const APP_PATH = path.resolve(process.env.PETRI_PACKAGED_APP || path.join(ROOT, 'dist', 'mac-arm64', 'Petri.app'));
const EVIDENCE_PATH = path.resolve(
  process.env.PETRI_DRILL_EVIDENCE ||
    path.join(ROOT, 'acceptance/self-evolve-runtime-2026-12-17/packaged-self-evolve-drill.json'),
);
const KEEP_SANDBOX = process.env.PETRI_DRILL_KEEP === '1';
const COMMIT = process.env.PETRI_DRILL_COMMIT || 'abcdef1';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const mark = (msg) => process.stderr.write(`[self-evolve-drill] ${msg}\n`);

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

/** 从打包 Resources 复制一棵可编辑候选源码树（不含 node_modules，依赖经符号链接复用）。 */
function prepareCandidateSource(resources, { serverVersion, badServer = false }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `petri-evolve-cand-${serverVersion}-`));
  copyTree(path.join(resources, 'host', 'server'), path.join(root, 'host', 'server'), {
    skip: ['node_modules', 'runtime.manifest.json', '.verified.json'],
  });
  copyTree(path.join(resources, 'host', 'shared-backend'), path.join(root, 'host', 'shared-backend'));
  copyTree(path.join(resources, 'host', 'shared-packages'), path.join(root, 'host', 'shared-packages'));
  copyTree(path.join(resources, 'host', 'packages'), path.join(root, 'host', 'packages'));
  copyTree(path.join(resources, 'src'), path.join(root, 'src'));
  copyTree(path.join(resources, 'frontend', 'dist'), path.join(root, 'frontend', 'dist'));
  // 依赖树以符号链接复用打包依赖（depsDigest 仅取顶层包名+版本，内容一致）
  fs.symlinkSync(path.join(resources, 'node_modules'), path.join(root, 'node_modules'), 'dir');
  fs.symlinkSync(
    path.join(resources, 'host', 'server', 'node_modules'),
    path.join(root, 'host', 'server', 'node_modules'),
    'dir',
  );
  const pkgFile = path.join(root, 'host', 'server', 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  pkg.version = serverVersion;
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  if (badServer) {
    fs.writeFileSync(
      path.join(root, 'host', 'server', 'server.js'),
      'process.stderr.write("intentional bad candidate (self-evolve drill)\\n");\nprocess.exit(77);\n',
      'utf8',
    );
  }
  return root;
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
    path.join(resources, 'src', 'main', 'runtime-slot-builder.js'),
  ]) {
    if (!fs.existsSync(required)) throw new Error(`packaged_app_incomplete: missing ${required}`);
  }
  const plistText = fs.readFileSync(path.join(contents, 'Info.plist'), 'utf8');
  const appVersionMatch = plistText.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/);
  const shellVersion = appVersionMatch ? appVersionMatch[1] : '0.0.7';

  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-self-evolve-drill-'));
  const dataDir = path.join(sandbox, 'data');
  const electronDataDir = path.join(sandbox, 'electron-data');
  const storeRoot = path.join(sandbox, 'runtimes');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(electronDataDir, { recursive: true });
  fs.mkdirSync(storeRoot, { recursive: true });

  const initialServerVersion = JSON.parse(
    fs.readFileSync(path.join(resources, 'host', 'server', 'package.json'), 'utf8'),
  ).version;
  const steps = [];
  let ok = false;
  let failure = null;
  let state = null;
  let child = null;
  let cdp = null;

  try {
    // ── S1：从打包 Resources 自产初始槽 0.0.7 ─────────────────────
    const initialBuild = buildSlot({
      sourceRoot: resources,
      runtimeRoot: storeRoot,
      version: '0.0.7',
      commit: COMMIT,
      channel: 'self-evolve-drill',
    });
    assert.equal(initialBuild.ok, true, `buildSlot 0.0.7: ${JSON.stringify(initialBuild.errors)}`);
    const activated = slots.activateSlot(storeRoot, '0.0.7', { digest: initialBuild.digest });
    assert.equal(activated.ok, true, `activateSlot 0.0.7: ${JSON.stringify(activated.errors)}`);
    mark(`initial-slot-built files=${initialBuild.fileCount} deps=${initialBuild.depsDigest}`);
    steps.push({
      step: 'build_initial_slot',
      ok: true,
      version: '0.0.7',
      fileCount: initialBuild.fileCount,
      digest: initialBuild.digest,
      depsDigest: initialBuild.depsDigest,
    });

    const cdpPort = await freePort();
    state = { log: '', port: null, exited: false, exitCode: null };
    const appEnv = {
      ...process.env,
      NODE_ENV: 'production',
      PETRI_LOCAL_DATA_DIR: dataDir,
      PETRI_RUNTIME_STORE_ROOT: storeRoot,
      PETRI_RUNTIME_ROOT: initialBuild.slotDir,
      // 无头演练：关闭 safeStorage（macOS Keychain 弹窗在非交互环境会阻塞主进程）
      PETRI_DISABLE_SAFE_STORAGE: '1',
    };
    delete appEnv.ELECTRON_RUN_AS_NODE;
    delete appEnv.PETRI_TEST_INSTANCE;
    child = spawn(
      executable,
      ['--no-sandbox', `--user-data-dir=${electronDataDir}`, `--remote-debugging-port=${cdpPort}`],
      { cwd: ROOT, detached: true, env: appEnv, stdio: ['ignore', 'pipe', 'pipe'] },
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
    assert.equal(
      initialHealth.version,
      initialServerVersion,
      `initial health version: ${initialHealth.version} !== ${initialServerVersion}`,
    );
    assert.equal(initialHealth.dataDir, dataDir, 'health.dataDir should equal sandbox dataDir');
    const initialPid = initialHealth.pid;
    const initialPort = state.port;
    steps.push({
      step: 'boot_slot_v1',
      ok: true,
      port: initialPort,
      pid: initialPid,
      version: initialHealth.version,
      readiness: initialHealth.readiness,
    });
    mark(`boot-healthy port=${initialPort} pid=${initialPid}`);

    const target = await waitPageTarget(cdpPort);
    cdp = createCdp(target.target.webSocketDebuggerUrl);
    await cdp.ready;
    await poll(
      async () => {
        const present = await cdp.evaluate(
          'Boolean(window.petri && window.petri.hotswap && typeof window.petri.hotswap.evolveRun === "function" && typeof window.petri.hotswap.evolveStatus === "function")',
        );
        return { ok: present === true };
      },
      { timeoutMs: 20000, label: 'preload_evolve_bridge' },
    );
    const status0 = await cdp.evaluate('window.petri.hotswap.status()');
    assert.equal(status0.ok, true, `status0: ${JSON.stringify(status0)}`);
    assert.equal(status0.activeSlot && status0.activeSlot.version, '0.0.7');
    const evolve0 = await cdp.evaluate('window.petri.hotswap.evolveStatus()');
    assert.equal(evolve0.ok, true, `evolveStatus0: ${JSON.stringify(evolve0)}`);
    steps.push({ step: 'control_plane_initial', ok: true, activeSlot: status0.activeSlot, evolveDir: evolve0.evidenceDir });

    // ── S3 + S2 + S1：候选 0.0.8 由闭环内部 builder 自产 + 双端口零排队切换 ──
    const candRoot = prepareCandidateSource(resources, { serverVersion: '0.0.8' });
    mark('candidate-v2-source-ready');
    const evolveResult = await cdp.evaluate(
      `window.petri.hotswap.evolveRun({ version: "0.0.8", sourceRoot: ${JSON.stringify(candRoot)}, reason: "self-evolve-drill", mode: "dual-port", observationMs: 800, observeIntervalMs: 150, healthTimeoutMs: 30000, drainTimeoutMs: 30000 }).catch((e) => ({ ok: false, error: String(e) }))`,
      { awaitPromise: true },
    );
    mark(`evolve-v2-result ${JSON.stringify(evolveResult)}`);
    assert.equal(evolveResult && evolveResult.ok, true, `evolveRun 0.0.8 rejected: ${JSON.stringify(evolveResult)}`);
    assert.equal(evolveResult.version, '0.0.8');
    assert.equal(fs.existsSync(evolveResult.evidencePath), true, 'evolution evidence file should exist');
    const evolveEvidence = JSON.parse(fs.readFileSync(evolveResult.evidencePath, 'utf8'));
    assert.equal(evolveEvidence.ok, true, `evolve evidence not ok: ${JSON.stringify(evolveEvidence.steps)}`);
    const stepNames = evolveEvidence.steps.map((s) => s.name);
    for (const requiredStep of ['build', 'migrations', 'probe', 'health', 'switch', 'observe']) {
      assert.equal(stepNames.includes(requiredStep), true, `missing evolve step ${requiredStep}`);
    }

    const afterV2 = await poll(
      async () => {
        const current = slots.readCurrent(storeRoot);
        const status = await cdp.evaluate('window.petri.hotswap.status()');
        const activePort = status && status.dualPort && status.dualPort.activePort;
        if (!current || current.version !== '0.0.8' || !activePort) return { ok: false, current, status };
        const health = await fetchHealth(activePort);
        const okNow =
          health &&
          health.status === 'ok' &&
          health.db_ok === true &&
          health.version === '0.0.8' &&
          health.pid !== initialPid &&
          pidAlive(initialPid) === false &&
          (await fetchHealth(initialPort, 600)) === null;
        return { ok: Boolean(okNow), current, status, health, activePort };
      },
      { timeoutMs: 60000, label: 'dual_port_switch_v2', intervalMs: 400 },
    );
    const runtimeStateV2 = JSON.parse(fs.readFileSync(path.join(storeRoot, 'runtime-state.json'), 'utf8'));
    assert.equal(runtimeStateV2.version, '0.0.8', 'runtime-state.version should be 0.0.8');
    assert.equal(runtimeStateV2.port, afterV2.activePort, 'runtime-state.port should be active dual port');
    assert.equal(runtimeStateV2.dataDir, dataDir, 'runtime-state.dataDir should match sandbox dataDir');
    assert.equal(runtimeStateV2.minShellVersion, shellVersion, 'runtime-state.minShellVersion should come from manifest');
    steps.push({
      step: 'self_evolve_dual_port_switch_v2',
      ok: true,
      previous: evolveResult.previous,
      version: evolveResult.version,
      fromPort: initialPort,
      toPort: afterV2.activePort,
      oldPid: initialPid,
      oldPidAlive: pidAlive(initialPid),
      oldPortHealthy: (await fetchHealth(initialPort, 600)) !== null,
      newPid: afterV2.health.pid,
      newVersion: afterV2.health.version,
      evolveEvidencePath: evolveResult.evidencePath,
      evolveSteps: evolveEvidence.steps,
      runtimeState: runtimeStateV2,
    });

    // ── S5：设置页「关于」区控制面实机渲染 ─────────────────────
    const nav = await cdp.evaluate(
      '(() => { window.location.href = "/settings?section=about"; return true; })()',
      { awaitPromise: false },
    );
    assert.equal(nav, true);
    const ui = await poll(
      async () => {
        const text = await cdp.evaluate(
          '(() => { const el = document.querySelector("[data-testid=runtime-evolution-panel]"); const v = document.querySelector("[data-testid=runtime-active-version]"); return el && v ? v.textContent : null; })()',
        );
        return { ok: typeof text === 'string' && text.includes('v0.0.8'), text };
      },
      { timeoutMs: 30000, label: 'settings_ui_panel', intervalMs: 500 },
    );
    steps.push({ step: 'ui_control_plane', ok: true, activeVersionText: ui.text, url: '/settings?section=about' });

    // ── 坏候选 0.0.9：健康失败 → 隔离 + 指针/活动端口不变 + evidence ──
    const badRoot = prepareCandidateSource(resources, { serverVersion: '0.0.9', badServer: true });
    const badResult = await cdp.evaluate(
      `window.petri.hotswap.evolveRun({ version: "0.0.9", sourceRoot: ${JSON.stringify(badRoot)}, reason: "bad-candidate", healthTimeoutMs: 12000 }).catch((e) => ({ ok: false, error: String(e) }))`,
      { awaitPromise: true },
    );
    mark(`evolve-bad-result ${JSON.stringify(badResult)}`);
    assert.equal(badResult && badResult.ok, false, 'bad candidate should fail health check');
    assert.equal(badResult.code, 'health_failed', `expected health_failed, got ${JSON.stringify(badResult)}`);
    const afterBad = await poll(
      async () => {
        const current = slots.readCurrent(storeRoot);
        const health = await fetchHealth(afterV2.activePort);
        const quarantineDir = path.join(storeRoot, 'quarantine');
        const quarantined = fs.existsSync(quarantineDir)
          ? fs.readdirSync(quarantineDir).filter((name) => name.startsWith('0.0.9-'))
          : [];
        const status = await cdp.evaluate('window.petri.hotswap.status()');
        const okNow =
          current &&
          current.version === '0.0.8' &&
          health &&
          health.status === 'ok' &&
          health.version === '0.0.8' &&
          health.pid === afterV2.health.pid &&
          quarantined.length > 0 &&
          status &&
          status.activeSlot &&
          status.activeSlot.version === '0.0.8' &&
          status.dualPort &&
          status.dualPort.activePort === afterV2.activePort;
        return { ok: Boolean(okNow), current, health, quarantined, status };
      },
      { timeoutMs: 30000, label: 'bad_candidate_isolated', intervalMs: 400 },
    );
    const slotsAfterBad = slots.listSlots(storeRoot).map((s) => s.version);
    assert.equal(slotsAfterBad.includes('0.0.9'), false, 'quarantined 0.0.9 should not remain in slots');
    assert.equal(fs.existsSync(badResult.evidencePath), true, 'bad candidate evidence file should exist');
    const badEvidence = JSON.parse(fs.readFileSync(badResult.evidencePath, 'utf8'));
    assert.equal(badEvidence.ok, false);
    assert.equal(badEvidence.code, 'health_failed');
    // 归档自进化 evidence（沙箱清理后仍可审计）
    const evolveArchiveDir = path.join(path.dirname(EVIDENCE_PATH), 'evolution-evidence');
    fs.mkdirSync(evolveArchiveDir, { recursive: true });
    const archivedV2 = path.join(evolveArchiveDir, '0.0.8.json');
    const archivedBad = path.join(evolveArchiveDir, '0.0.9.json');
    fs.copyFileSync(evolveResult.evidencePath, archivedV2);
    fs.copyFileSync(badResult.evidencePath, archivedBad);
    steps.push({
      step: 'bad_candidate_isolated',
      ok: true,
      code: badResult.code,
      activeVersion: afterBad.current.version,
      activePort: afterBad.status.dualPort.activePort,
      activePidUnchanged: afterBad.health.pid === afterV2.health.pid,
      quarantine: afterBad.quarantined,
      remainingSlots: slotsAfterBad,
      evidencePath: badResult.evidencePath,
      archivedEvidence: [archivedV2, archivedBad],
      evidenceSteps: badEvidence.steps,
    });

    ok = true;
  } catch (e) {
    failure = e && e.stack ? e.stack : String(e);
  } finally {
    if (cdp) cdp.close();
    if (child && !state.exited) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        /* already gone */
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
  }

  const evidence = {
    kind: 'self-evolve-runtime-packaged-drill',
    at: new Date().toISOString(),
    appPath: APP_PATH,
    shellVersion,
    launchArgs: ['--no-sandbox'],
    sandbox,
    ok,
    failure,
    steps,
    logTail: ok ? undefined : state && state.log ? state.log.slice(-4000) : undefined,
  };
  fs.mkdirSync(path.dirname(EVIDENCE_PATH), { recursive: true });
  fs.writeFileSync(EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  if (!KEEP_SANDBOX) {
    try {
      fs.rmSync(sandbox, { recursive: true, force: true });
    } catch {
      /* 临时目录清理 best-effort */
    }
  }
  process.stdout.write(`${JSON.stringify(evidence)}\n`);
  if (!ok) process.exit(1);
}

main().catch((e) => {
  process.stderr.write(`[runtime-self-evolve-packaged-drill] FAIL: ${e && e.stack ? e.stack : e}\n`);
  process.exit(1);
});
