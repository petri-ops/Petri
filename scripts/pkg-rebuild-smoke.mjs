#!/usr/bin/env node
/**
 * PKG-REBUILD-SMOKE P2 — MAIN-REPO-EXTRACT 后打包态重建 smoke（macOS arm64，真实产物只读校验）。
 *
 * 校验：
 *   A. 产物对账：dist/mac-arm64/Petri.app Info.plist 版本 / Mach-O arm64 /
 *      Resources/g0-build-subject.json（darwin/arm64/version/sourceCommit=HEAD）
 *   B. DMG 对账：dist/Petri-<version>-arm64.dmg sha512+size 与 dist/latest-mac.yml 一致；
 *      DMG 只读挂载后内部 Petri.app Info.plist 版本一致
 *   C. Resources 内容：18 包（kernel 6 + host-sdk 7 含 host-executors + runtime-kit +
 *      pack-sdk + electron-backend/electron-security + skill-sdk）在场且 name/version
 *      与真源一致；shared-packages 2 目录 + frontend/dist 构建产物在场
 *   D. packaged runtime smoke：ELECTRON_RUN_AS_NODE=1 跑 pkg1-packaged-runtime-smoke.cjs
 *      （kernel/adapters/旧 binder/host-protocol client runTask）
 *   E. 真实启动 smoke：真实 Petri.app 离屏启动 → /api/health（status ok / db_ok /
 *      write_probe_ok / readiness / version / dataDir）→ CDP 页面（window.petri 桥 +
 *      渲染非空）→ 核心 GET API（/api/ai/settings、/api/app/onboarding-status、
 *      /api/ai/health）→ 干净退出
 *
 * 用法：node scripts/pkg-rebuild-smoke.mjs [--app=<path>] [--out=<json>] [--skip-dmg]
 * 退出码 0=全部断言通过；报告写入 --out（默认 acceptance/pkg-rebuild-smoke-2026-12-17/p2-smoke.json）。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARGV = process.argv.slice(2);
const argValue = (name) => {
  const hit = ARGV.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};
const APP_PATH = path.resolve(
  argValue('app') || process.env.PETRI_PACKAGED_APP || path.join(ROOT, 'dist', 'mac-arm64', 'Petri.app'),
);
const OUT_PATH = path.resolve(
  argValue('out') ||
    process.env.PETRI_SMOKE_OUT ||
    path.join(ROOT, 'acceptance', 'pkg-rebuild-smoke-2026-12-17', 'p2-smoke.json'),
);
const SKIP_DMG = ARGV.includes('--skip-dmg') || process.env.PETRI_SMOKE_SKIP_DMG === '1';
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const SERVER_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'host', 'server', 'package.json'), 'utf8')).version;
const SIDECAR = path.join(ROOT, 'scripts', 'pkg1-packaged-runtime-smoke.cjs');
const EXECUTABLE = path.join(APP_PATH, 'Contents', 'MacOS', 'Petri');
const RESOURCES = path.join(APP_PATH, 'Contents', 'Resources');
const EXPECTED_PACKAGES = [
  'kernel', 'kernel-adapters', 'kernel-cli', 'kernel-sdk-ts', 'shared-config', 'std',
  'host-protocol', 'host-run-state', 'host-policy', 'host-tools', 'host-runtime', 'host-sdk', 'host-executors',
  'runtime-kit', 'pack-sdk', 'electron-backend', 'electron-security', 'skill-sdk',
];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sha512File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('base64')));
    stream.on('error', reject);
  });
}

function parseManifestYaml(text) {
  const version = (text.match(/^version:\s*(\S+)/m) || [])[1] || null;
  const files = [];
  const fileBlock = text.slice(text.indexOf('files:'));
  const entryRe = /-\s*url:\s*(\S+)[\s\S]*?sha512:\s*(\S+)[\s\S]*?size:\s*(\d+)/g;
  let match;
  while ((match = entryRe.exec(fileBlock)) !== null) {
    files.push({ url: match[1], sha512: match[2], size: Number(match[3]) });
  }
  return { version, files };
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

async function poll(fn, { timeoutMs, intervalMs = 300, label }) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await fn();
      if (last && last.ok) return last;
    } catch (error) {
      last = { ok: false, error: error && error.message ? error.message : String(error) };
    }
    await sleep(intervalMs);
  }
  throw new Error(`poll_timeout:${label}: ${JSON.stringify(last)}`);
}

async function fetchJson(url, timeoutMs = 3000) {
  const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  const text = await resp.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: resp.status, json, text: text.slice(0, 200) };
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
    async evaluate(expression) {
      const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(`evaluate_exception:${result.exceptionDetails.text || 'unknown'}`);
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
      } catch (error) {
        return { ok: false, error: error && error.message };
      }
    },
    { timeoutMs, label: 'cdp_page_target' },
  );
}

const steps = [];
function record(step, ok, detail) {
  steps.push({ step, ok: Boolean(ok), ...(detail === undefined ? {} : { detail }) });
  if (!ok) throw new Error(`step_failed:${step}: ${JSON.stringify(detail)}`);
}

function repoPackageMeta(name) {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'host', 'packages', name, 'package.json'), 'utf8'));
  return {
    name: pkg.name,
    version: pkg.version,
    hasChangelog: fs.existsSync(path.join(ROOT, 'host', 'packages', name, 'CHANGELOG.md')),
  };
}

async function checkArtifact() {
  if (!fs.existsSync(EXECUTABLE)) throw new Error(`packaged executable missing: ${EXECUTABLE}`);
  if (!fs.existsSync(RESOURCES)) throw new Error(`packaged resources missing: ${RESOURCES}`);
  const infoPlist = path.join(APP_PATH, 'Contents', 'Info.plist');
  const plist = spawnSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', infoPlist], {
    encoding: 'utf8',
    timeout: 30000,
  });
  const infoVersion = String(plist.stdout || '').trim();
  record('info_plist_version', infoVersion === VERSION, { infoVersion, expected: VERSION });

  const lipo = spawnSync('lipo', ['-archs', EXECUTABLE], { encoding: 'utf8', timeout: 30000 });
  const archs = String(lipo.stdout || '').trim();
  record('executable_arch_arm64', archs.split(/\s+/).includes('arm64'), { archs });

  const subjectPath = path.join(RESOURCES, 'g0-build-subject.json');
  const subject = JSON.parse(fs.readFileSync(subjectPath, 'utf8'));
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  record('build_subject_platform', subject.platform === 'darwin', { platform: subject.platform });
  record('build_subject_arch', subject.architecture === 'arm64', { architecture: subject.architecture });
  record('build_subject_version', subject.packageVersion === VERSION, { packageVersion: subject.packageVersion });
  record('build_subject_source_commit', subject.sourceCommit === head, {
    sourceCommit: subject.sourceCommit,
    head,
  });
  record('build_subject_baseline', Boolean(subject.baseline && subject.baseline.baselineId), {
    baselineId: subject.baseline && subject.baseline.baselineId,
    baselineVersion: subject.baseline && subject.baseline.baselineVersion,
  });
  return { infoVersion, archs, buildSubject: subject };
}

async function checkDmg() {
  if (SKIP_DMG) return { skipped: true };
  const dmgPath = path.join(ROOT, 'dist', `Petri-${VERSION}-arm64.dmg`);
  const manifestPath = path.join(ROOT, 'dist', 'latest-mac.yml');
  record('dmg_exists', fs.existsSync(dmgPath), { dmgPath });
  record('manifest_exists', fs.existsSync(manifestPath), { manifestPath });
  const manifest = parseManifestYaml(fs.readFileSync(manifestPath, 'utf8'));
  record('manifest_version', manifest.version === VERSION, { manifestVersion: manifest.version, expected: VERSION });
  const entry = manifest.files.find((f) => f.url === path.basename(dmgPath));
  record('manifest_entry_present', Boolean(entry), { files: manifest.files.map((f) => f.url) });
  const bytes = fs.statSync(dmgPath).size;
  record('manifest_size_matches', entry.size === bytes, { manifestSize: entry.size, bytes });
  const sha512 = await sha512File(dmgPath);
  record('manifest_sha512_matches', entry.sha512 === sha512, { manifestSha512: entry.sha512, sha512 });

  let mountPoint = null;
  try {
    mountPoint = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-pkg-rebuild-mnt-'));
    const attach = spawnSync('hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mountPoint, dmgPath], {
      encoding: 'utf8',
      timeout: 180000,
    });
    record('dmg_attach', attach.status === 0, { status: attach.status, stderr: String(attach.stderr || '').slice(0, 200) });
    const appEntry = fs.readdirSync(mountPoint).find((n) => n.endsWith('.app'));
    record('dmg_contains_app', Boolean(appEntry), { entries: fs.readdirSync(mountPoint) });
    const dmgPlist = path.join(mountPoint, appEntry, 'Contents', 'Info.plist');
    const plist = spawnSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', dmgPlist], {
      encoding: 'utf8',
      timeout: 30000,
    });
    const dmgVersion = String(plist.stdout || '').trim();
    record('dmg_app_version', dmgVersion === VERSION, { dmgVersion, expected: VERSION });
    return { dmg: path.basename(dmgPath), bytes, sha512, mountedVersion: dmgVersion };
  } finally {
    if (mountPoint) {
      spawnSync('hdiutil', ['detach', mountPoint, '-force'], { encoding: 'utf8', timeout: 60000 });
      fs.rmSync(mountPoint, { recursive: true, force: true });
    }
  }
}

function checkResources() {
  const pkgDir = path.join(RESOURCES, 'host', 'packages');
  const packaged = {};
  for (const name of EXPECTED_PACKAGES) {
    const dir = path.join(pkgDir, name);
    if (!fs.existsSync(dir)) throw new Error(`missing packaged package: host/packages/${name}`);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const source = repoPackageMeta(name);
    record(`resource_pkg_${name}`, pkg.name === source.name && pkg.version === source.version, {
      packaged: `${pkg.name}@${pkg.version}`,
      source: `${source.name}@${source.version}`,
    });
    if (source.hasChangelog) {
      record(`resource_pkg_changelog_${name}`, fs.existsSync(path.join(dir, 'CHANGELOG.md')), { name });
    }
    packaged[name] = { name: pkg.name, version: pkg.version };
  }
  for (const shared of ['shared-pack-assets', 'shared-telemetry']) {
    record(`resource_shared_${shared}`, fs.existsSync(path.join(RESOURCES, 'host', 'shared-packages', shared)), {
      shared,
    });
  }
  const frontendIndex = path.join(RESOURCES, 'frontend', 'dist', 'index.html');
  const frontendAssets = path.join(RESOURCES, 'frontend', 'dist', 'assets');
  record('resource_frontend_dist', fs.existsSync(frontendIndex) && fs.existsSync(frontendAssets), {
    index: fs.existsSync(frontendIndex),
    assets: fs.existsSync(frontendAssets),
  });
  return { packageCount: EXPECTED_PACKAGES.length, packaged };
}

function checkRuntimeSmoke() {
  const run = spawnSync(EXECUTABLE, [SIDECAR], {
    encoding: 'utf8',
    timeout: 180000,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PETRI_RESOURCES: RESOURCES, PETRI_EXPECT_VERSION: VERSION },
  });
  const lines = String(run.stdout || '').trim().split('\n').filter(Boolean).reverse();
  let sidecar = null;
  for (const line of lines) {
    try {
      sidecar = JSON.parse(line);
      break;
    } catch {
      /* keep scanning */
    }
  }
  record('runtime_smoke_exit', run.status === 0 && sidecar && sidecar.ok === true, {
    status: run.status,
    stderr: String(run.stderr || '').slice(0, 300),
  });
  record('runtime_smoke_old_binders', sidecar.oldBinderActiveJob === true && sidecar.oldBinderFunnel === true, {
    oldBinderActiveJob: sidecar.oldBinderActiveJob,
    oldBinderFunnel: sidecar.oldBinderFunnel,
  });
  const protocolClient = sidecar.protocolClient || {};
  record(
    'runtime_smoke_protocol_client',
    protocolClient.runTaskStatus === 'completed' && protocolClient.runTaskOutput === 'protocol-client-ok',
    protocolClient,
  );
  record('runtime_smoke_kernel', sidecar.kernelName === '@petri/kernel' && Boolean(sidecar.kernelVersion), {
    kernelName: sidecar.kernelName,
    kernelVersion: sidecar.kernelVersion,
    contractVersion: sidecar.contractVersion,
    portsCount: sidecar.portsCount,
  });
  return {
    nodeVersion: sidecar.nodeVersion,
    arch: sidecar.arch,
    kernelVersion: sidecar.kernelVersion,
    protocolClient,
  };
}

async function checkLaunch() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-pkg-rebuild-smoke-'));
  const dataDir = path.join(tmpRoot, 'data');
  const userDataDir = path.join(tmpRoot, 'userdata');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(userDataDir, { recursive: true });
  const cdpPort = await freePort();
  const state = { log: '', port: null, exited: false, exitCode: null };
  const appEnv = {
    ...process.env,
    NODE_ENV: 'production',
    PETRI_LOCAL_DATA_DIR: dataDir,
    PETRI_DISABLE_SAFE_STORAGE: '1',
  };
  delete appEnv.ELECTRON_RUN_AS_NODE;
  delete appEnv.PETRI_TEST_INSTANCE;
  const child = spawn(
    EXECUTABLE,
    ['--no-sandbox', `--user-data-dir=${userDataDir}`, `--remote-debugging-port=${cdpPort}`],
    { cwd: ROOT, detached: true, env: appEnv, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let cdp = null;
  try {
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

    const healthPoll = await poll(
      async () => {
        if (state.exited) return { ok: false, error: `app_exited_${state.exitCode}` };
        if (!state.port) return { ok: false, error: 'port_not_logged' };
        const health = await fetchJson(`http://127.0.0.1:${state.port}/api/health`).catch(() => null);
        const h = health && health.json;
        if (!h || h.status !== 'ok' || h.db_ok !== true || h.write_probe_ok !== true) {
          return { ok: false, health: h || health };
        }
        return { ok: true, health: h };
      },
      { timeoutMs: 120000, label: 'packaged_app_health', intervalMs: 400 },
    );
    const health = healthPoll.health;
    record('launch_health_ok', health.readiness === true, { readiness: health.readiness, status: health.status });
    record('launch_health_version', health.version === SERVER_VERSION, {
      version: health.version,
      expected: SERVER_VERSION,
    });
    record('launch_health_datadir', health.dataDir === dataDir, { dataDir: health.dataDir });
    record('launch_health_instance', Boolean(health.instanceId && health.pid), {
      instanceId: health.instanceId,
      pid: health.pid,
    });

    const target = await waitPageTarget(cdpPort);
    cdp = createCdp(target.target.webSocketDebuggerUrl);
    await cdp.ready;
    const uiPoll = await poll(
      async () => {
        const snap = await cdp.evaluate(
          '(() => ({ petriBridge: Boolean(window.petri && typeof window.petri === "object"), bridgeKeys: window.petri ? Object.keys(window.petri).length : 0, title: document.title, rootChildren: document.getElementById("root") ? document.getElementById("root").children.length : -1, bodyTextLen: document.body ? document.body.innerText.trim().length : 0 }))()',
        );
        if (!snap || snap.petriBridge !== true) return { ok: false, snap };
        if (!(snap.rootChildren > 0 || snap.bodyTextLen > 0)) return { ok: false, snap };
        return { ok: true, snap };
      },
      { timeoutMs: 45000, label: 'page_render_and_bridge', intervalMs: 400 },
    );
    record('page_preload_bridge', uiPoll.snap.petriBridge === true && uiPoll.snap.bridgeKeys > 0, uiPoll.snap);
    record('page_rendered', uiPoll.snap.rootChildren > 0 || uiPoll.snap.bodyTextLen > 0, {
      rootChildren: uiPoll.snap.rootChildren,
      bodyTextLen: uiPoll.snap.bodyTextLen,
      title: uiPoll.snap.title,
    });

    const settings = await fetchJson(`http://127.0.0.1:${state.port}/api/ai/settings`);
    record('api_ai_settings', settings.status === 200 && settings.json && settings.json.status === 'ok', {
      status: settings.status,
      keys: settings.json ? Object.keys(settings.json) : [],
    });
    const onboarding = await fetchJson(`http://127.0.0.1:${state.port}/api/app/onboarding-status`);
    record('api_onboarding_status', onboarding.status === 200 && onboarding.json && typeof onboarding.json === 'object', {
      status: onboarding.status,
    });
    const aiHealth = await fetchJson(`http://127.0.0.1:${state.port}/api/ai/health`);
    record('api_ai_health', aiHealth.status === 200 && aiHealth.json && aiHealth.json.status === 'ok', {
      status: aiHealth.status,
    });

    return {
      port: state.port,
      pid: health.pid,
      instanceId: health.instanceId,
      version: health.version,
      readiness: health.readiness,
      page: uiPoll.snap,
    };
  } finally {
    if (cdp) cdp.close();
    if (!state.exited) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        try {
          child.kill('SIGTERM');
        } catch {
          /* already gone */
        }
      }
      const deadline = Date.now() + 10000;
      while (!state.exited && Date.now() < deadline) await sleep(150);
      if (!state.exited) {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          /* already gone */
        }
        await sleep(400);
      }
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

async function main() {
  const report = {
    schemaVersion: 1,
    kind: 'pkg-rebuild-smoke',
    ok: false,
    version: VERSION,
    timestamp: new Date().toISOString(),
    appPath: APP_PATH,
    steps,
  };
  try {
    report.artifact = await checkArtifact();
    report.dmg = await checkDmg();
    report.resources = checkResources();
    report.runtimeSmoke = checkRuntimeSmoke();
    report.launch = await checkLaunch();
    report.ok = true;
  } catch (error) {
    report.error = error && error.message ? error.message : String(error);
    report.ok = false;
  }
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  const failed = steps.filter((s) => !s.ok).map((s) => s.step);
  console.log(JSON.stringify({ ok: report.ok, steps: steps.length, failed, out: OUT_PATH }));
  process.exit(report.ok ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
