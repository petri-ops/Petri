/**
 * HOST-SDK-H4 HK-01：@petri/host-sdk 组合装配/生命周期/兼容矩阵 +
 * 第二宿主 smoke（独立最小 Web/HTTP + Fetch/SSE UI + 真实 protocol v1 loopback 端到端）。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));

const hostSdk = require(path.join(ROOT, 'core/packages/host-sdk/index.js'));
const LOOPBACK_SERVER = path.join(ROOT, 'scripts/kernel-protocol-loopback-server.mjs');
const WEB_HOST_SERVER = path.join(ROOT, 'core/packages/host-sdk/examples/web-host/server.js');

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function makeTmpDir(prefix = 'petri-h4-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createSqliteDriver(overrides = {}) {
  return {
    open(databasePath, options = {}) {
      const raw = new DatabaseSync(databasePath, { readOnly: options.readOnly === true });
      if (options.busyTimeoutMs && options.readOnly !== true) {
        try { raw.exec(`PRAGMA busy_timeout = ${Math.floor(options.busyTimeoutMs)}`); } catch { /* ignore */ }
      }
      const db = {
        exec(sql) { raw.exec(sql); },
        prepare(sql) {
          const stmt = raw.prepare(sql);
          return {
            run(...params) {
              const result = stmt.run(...params);
              return { changes: Number(result.changes || 0), ...(result.lastInsertRowid !== undefined ? { lastInsertRowid: result.lastInsertRowid } : {}) };
            },
            get(...params) {
              const row = stmt.get(...params);
              return row ? { ...row } : undefined;
            },
            all(...params) {
              return stmt.all(...params).map((row) => ({ ...row }));
            },
          };
        },
        transaction(fn) {
          raw.exec('BEGIN IMMEDIATE');
          try {
            const result = fn();
            raw.exec('COMMIT');
            return result;
          } catch (error) {
            try { raw.exec('ROLLBACK'); } catch { /* ignore */ }
            throw error;
          }
        },
        backup(destinationPath) { return sqliteBackup(raw, destinationPath); },
        pragma(statement) {
          const text = String(statement || '');
          if (text.includes('=')) { raw.exec(`PRAGMA ${text}`); return undefined; }
          return raw.prepare(`PRAGMA ${text}`).all().map((row) => ({ ...row }));
        },
        close() { raw.close(); },
      };
      if (overrides.failOpen) {
        return {
          ...db,
          exec() { throw new Error('database open failed'); },
        };
      }
      if (overrides.failClose) {
        db.close = () => { throw new Error('close failed'); };
      }
      if (overrides.onOpen) overrides.onOpen(db);
      return db;
    },
  };
}

function makeFakeTransport(config = {}) {
  const calls = [];
  const toolResults = [];
  const state = { features: config.features || ['task_events', 'tool_call_callbacks', 'state_persistence', 'reconnect'], describeCalls: 0, capabilitiesCalls: 0, failCapabilities: false };
  const transport = {
    calls,
    toolResults,
    state,
    async requestJson(req) {
      const body = req.body ? JSON.parse(req.body) : null;
      calls.push({ type: 'json', method: req.method, path: req.path, headers: req.headers, body });
      if (req.path === '/protocol/v1/rpc') {
        if (state.failCapabilities && body.kind === 'capabilities') {
          return { status: 500, headers: {}, text: 'boom' };
        }
        if (body.kind === 'describe') {
          state.describeCalls += 1;
          const result = {
            protocolVersion: 1,
            kernel: { name: '@petri/kernel', version: '0.2.0', contractVersion: 1, ports: ['ModelProvider'], hostDependencyFree: true },
            ports: ['ModelProvider'],
            sdk: {
              name: '@petri/kernel-sdk', version: '1.0.0-preview.2', apiVersion: 1, protocolVersion: 1,
              compatibilityMatrix: [{ sdkRange: '^1.0.0', status: 'current', kernelContractVersion: 1, stateSchemaVersion: 1, protocolVersion: 1 }],
            },
          };
          return { status: 200, headers: {}, text: JSON.stringify({ protocolVersion: 1, requestId: body.id, ok: true, result }) };
        }
        if (body.kind === 'capabilities') {
          state.capabilitiesCalls += 1;
          const result = { protocolVersion: 1, features: state.features.slice(), ports: ['ModelProvider'] };
          return { status: 200, headers: {}, text: JSON.stringify({ protocolVersion: 1, requestId: body.id, ok: true, result }) };
        }
        if (body.kind === 'run_task') {
          const result = { protocolVersion: 1, taskId: body.payload.task.id || 't1', status: 'accepted' };
          return { status: 200, headers: {}, text: JSON.stringify({ protocolVersion: 1, requestId: body.id, ok: true, result }) };
        }
        if (body.kind === 'export_state') {
          return { status: 200, headers: {}, text: JSON.stringify({ protocolVersion: 1, requestId: body.id, ok: true, result: { schemaVersion: 1, checksum: 'abc', data: { tasks: [] } } }) };
        }
        return { status: 200, headers: {}, text: JSON.stringify({ protocolVersion: 1, requestId: body.id, ok: true, result: {} }) };
      }
      if (req.path === '/protocol/v1/tool-result') {
        toolResults.push(body);
        return { status: 200, headers: {}, text: JSON.stringify({ proto: 1, ok: true, result: { duplicate: false } }) };
      }
      return { status: 404, headers: {}, text: '{}' };
    },
    async openSse(req) {
      calls.push({ type: 'sse', path: req.path, headers: req.headers });
      if (config.openSse) return config.openSse(req);
      const signal = req.signal;
      const match = /[?&]taskId=([^&]+)/.exec(String(req.path || ''));
      const taskId = match ? decodeURIComponent(match[1]) : 't1';
      async function* frames() {
        yield `data: ${JSON.stringify({ protocolVersion: 1, taskId, seq: 1, type: 'task_started', data: {} })}`;
        await new Promise((resolve) => {
          if (!signal || signal.aborted) { resolve(); return; }
          signal.addEventListener('abort', resolve, { once: true });
        });
      }
      return { status: 200, headers: {}, frames: frames(), readText: async () => '', close() {} };
    },
  };
  return transport;
}

test('H4 包面与边界：host-sdk 元数据/导出/兼容矩阵/API RC 快照、边界门禁正负例与独立依赖约束', async () => {
  const pkg = readJson('core/packages/host-sdk/package.json');
  assert.equal(pkg.name, '@petri/host-sdk');
  assert.equal(pkg.version, '0.1.0-preview.0');
  assert.equal(pkg.private, true);
  assert.equal(pkg.main, 'index.js');
  assert.equal(pkg.types, 'index.d.ts');
  assert.equal(pkg.exports['.'].default, './index.js');
  assert.ok(read('core/packages/host-sdk/README.md').trim().length > 80);
  assert.ok(read('core/packages/host-sdk/CHANGELOG.md').includes('0.1.0-preview.0'));
  assert.equal(hostSdk.HOST_SDK_API_VERSION, 1);
  assert.deepEqual([...hostSdk.HOST_SDK_PROTOCOL_VERSIONS], [1]);
  assert.deepEqual([...hostSdk.HOST_SDK_KERNEL_CONTRACTS], [1]);
  assert.deepEqual(hostSdk.HOST_SDK_COMPATIBILITY_MATRIX, [{
    hostSdkRange: '^0.1.0-preview.0',
    hostApiVersion: 1,
    protocolVersion: 1,
    kernelContractVersion: 1,
    stateSchemaVersion: 1,
    status: 'preview',
  }]);
  assert.equal(typeof hostSdk.createHostSdk, 'function');
  for (const name of ['host-protocol', 'host-tools', 'host-policy', 'host-runtime', 'host-run-state']) {
    const capabilityPkg = readJson(`core/packages/${name}/package.json`);
    assert.equal(capabilityPkg.name, `@petri/${name}`);
    assert.equal(capabilityPkg.version, '0.1.0-preview.0');
    assert.equal(capabilityPkg.private, true);
    assert.equal(fs.existsSync(path.join(ROOT, `core/packages/${name}/index.js`)), true);
    assert.equal(fs.existsSync(path.join(ROOT, `core/packages/${name}/index.d.ts`)), true);
  }
  for (const symbol of ['HostSdkOptions', 'HostSdk', 'HostSdkCompatibilityRow', 'HOST_SDK_COMPATIBILITY_MATRIX', 'createHostSdk']) {
    assert.ok(read('core/packages/host-sdk/index.d.ts').includes(symbol), `host-sdk index.d.ts missing ${symbol}`);
  }

  const freeze = readJson('core/packages/kernel/sdk/protocol.v1.freeze.json');
  const schemaSha = sha256Hex(fs.readFileSync(path.join(ROOT, 'core/packages/kernel/sdk/protocol.v1.schema.json')));
  assert.equal(schemaSha, freeze.schemaSha256, 'protocol v1 schema 冻结 sha 不得变化');
  assert.equal(schemaSha, 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483');

  const sdkSource = read('core/packages/host-sdk/index.js');
  const webSource = [
    read('core/packages/host-sdk/examples/web-host/server.js'),
    read('core/packages/host-sdk/examples/web-host/ui.js'),
    read('core/packages/host-sdk/examples/web-host/sqlite-driver.js'),
  ].join('\n');
  const combined = `${sdkSource}\n${webSource}`;
  assert.equal(/require\(['"][^'"]*(?:petri-server|shared-backend|kernel\/|better-sqlite3|electron|express)[^'"]*['"]\)/.test(combined), false, 'host-sdk/第二宿主不得依赖 Petri 项目代码/DB/Electron');
  assert.equal(/process\.env/.test(combined), false, 'host-sdk 与第二宿主示例不读 env');
  assert.equal(/\bPETRI_[A-Z0-9_]+\b/.test(combined), false, 'host-sdk/第二宿主示例不读取 PETRI_* env');
  assert.equal(/from\s+['"]react['"]|require\(['"]react['"]\)/.test(webSource), false, '第二宿主独立 UI 不使用 React');
  assert.ok(webSource.includes("require('../../index.js')"), '第二宿主必须经 host-sdk 公共入口装配');
  assert.ok(webSource.includes("require('../../../host-tools/index.js')"), '第二宿主仅额外使用 host-tools 公共入口');
  const webRequires = [...webSource.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map((match) => match[1]);
  const allowedWebRequires = new Set(['http', 'fs', 'path', 'crypto', '../../index.js', '../../../host-tools/index.js', './ui.js', './sqlite-driver.js']);
  assert.ok(webRequires.every((spec) => spec.startsWith('node:') || allowedWebRequires.has(spec)), `unexpected web-host requires: ${webRequires.join(',')}`);
  assert.ok(read('core/packages/host-sdk/examples/web-host/README.md').trim().length > 80);

  const boundary = await import(pathToFileURL(path.join(ROOT, 'scripts/host-sdk-boundary-check.mjs')).href);
  const current = boundary.scanHostSdkBoundary();
  assert.equal(current.ok, true, JSON.stringify(current.violations));
  assert.deepEqual(current.violations, []);
  assert.ok(current.filesScanned >= 34, `expected >=34 host sdk files, got ${current.filesScanned}`);

  const tmp = makeTmpDir('petri-h4-boundary-');
  try {
    const badDir = path.join(tmp, 'core/packages/host-sdk');
    fs.mkdirSync(badDir, { recursive: true });
    fs.writeFileSync(path.join(badDir, 'bad.js'), "const db = require('better-sqlite3');\nconst secret = process.env.PETRI_SECRET;\nconst petri = require('../../petri-server/db');\n");
    const negative = boundary.scanHostSdkBoundary(tmp);
    assert.equal(negative.ok, false);
    assert.ok(negative.violations.some((v) => v.includes('bad.js: forbidden require better-sqlite3')));
    assert.ok(negative.violations.some((v) => v.includes('bad.js: forbidden token process.env')));
    assert.ok(negative.violations.some((v) => v.includes('bad.js: forbidden token PETRI_* env')));
    assert.ok(negative.violations.some((v) => v.includes('bad.js: forbidden relative require')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('host-sdk：选项校验无 I/O、requiredFeatures 合并、start 幂等/迁移与 connect 失败回滚重试、close 幂等/错误聚合', async () => {
  const driver = createSqliteDriver();
  const baseProtocol = { endpoint: { host: '127.0.0.1', port: 1 }, token: 'tok' };
  const badCases = [
    undefined,
    {},
    { host: { name: '' }, protocol: baseProtocol, runtime: { dataDir: '/tmp/x', driver } },
    { host: { name: 'h' }, protocol: {}, runtime: { dataDir: '/tmp/x', driver } },
    { host: { name: 'h' }, protocol: { endpoint: { port: 0 } }, runtime: { dataDir: '/tmp/x', driver } },
    { host: { name: 'h' }, protocol: baseProtocol, runtime: {} },
    { host: { name: 'h' }, protocol: baseProtocol, runtime: { dataDir: '/tmp/x' } },
    { host: { name: 'h' }, protocol: baseProtocol, runtime: { dataDir: '/tmp/x', driver }, tools: {} },
    { host: { name: 'h' }, protocol: baseProtocol, runtime: { dataDir: '/tmp/x', driver }, tools: { resolveWorkspace: () => null, extraTools: {} } },
    { host: { name: 'h' }, protocol: baseProtocol, runtime: { dataDir: '/tmp/x', driver }, requiredFeatures: 'task_events' },
    { host: { name: 'h' }, protocol: baseProtocol, runtime: { dataDir: '/tmp/x', driver }, autoMigrate: 'yes' },
    { host: { name: 'h' }, protocol: baseProtocol, runtime: { dataDir: '/tmp/x', driver }, clock: 'bad' },
    { host: { name: 'h' }, protocol: baseProtocol, runtime: { dataDir: '/tmp/x', driver }, policy: { rules: [{ id: 'bad', match: {}, action: 'bogus' }] } },
  ];
  for (const invalid of badCases) {
    assert.throws(() => hostSdk.createHostSdk(invalid), (error) => error.code === 'host_sdk_invalid_options');
  }

  const dir = makeTmpDir();
  const transport = makeFakeTransport();
  const sdk = hostSdk.createHostSdk({
    host: { name: 'unit-host', version: '0.1.0', platform: 'test' },
    protocol: { endpoint: { port: 1 }, token: 'tok', transport },
    runtime: { dataDir: path.join(dir, 'data'), driver },
    clock: () => new Date('2026-07-01T00:00:00.000Z'),
  });
  try {
    assert.equal(sdk.apiVersion, 1);
    assert.equal(sdk.host.name, 'unit-host');
    assert.equal(fs.existsSync(path.join(dir, 'data')), false, 'createHostSdk 不自动建库/写盘');
    assert.equal(sdk.handshake(), null);
    const firstStart = sdk.start();
    const secondStart = sdk.start();
    const [first, second] = await Promise.all([firstStart, secondStart]);
    assert.equal(first, second, '并发 start 返回同一缓存结果');
    assert.equal(first.handshake.protocolVersion, 1);
    assert.equal(first.handshake.kernelContractVersion, 1);
    assert.deepEqual([...first.handshake.requiredFeatures], ['task_events']);
    assert.equal(first.migration.toVersion, 1);
    assert.deepEqual(first.migration.applied, [{ version: 1, name: 'host_runtime_core' }]);
    assert.equal(sdk.handshake().protocolVersion, 1);
    assert.equal(transport.state.describeCalls, 1);
    assert.equal(transport.state.capabilitiesCalls, 1);
    assert.equal((await sdk.start()), first, '已启动后 start 幂等返回缓存结果');
    assert.equal(transport.state.describeCalls, 1);
    assert.equal(transport.state.capabilitiesCalls, 1);
    assert.equal((await sdk.runtime.runs.list()).length, 0);
    const store = sdk.state.createStore({ taskId: 't-state' });
    assert.equal(store.snapshot().status, 'idle');
    const bridgeController = new AbortController();
    const bridgeStore = sdk.state.createStore({ taskId: 't-bridge' });
    const bridge = sdk.state.createEventBridge({ taskId: 't-bridge', store: bridgeStore });
    const bridgePromise = bridge.start();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(bridgeStore.snapshot().lastKernelSeq, 1);
    await sdk.close();
    await bridgePromise;
    assert.equal(transport.calls.some((call) => call.type === 'sse'), true);
    await sdk.close();
    await assert.rejects(() => sdk.runtime.runs.get('x'), (error) => error.code === 'store_closed');
    void bridgeController;
  } finally {
    await sdk.close().catch(() => {});
  }

  const dirTools = makeTmpDir();
  const transportTools = makeFakeTransport({ features: ['task_events'] });
  const toolsSdk = hostSdk.createHostSdk({
    host: { name: 'tools-host' },
    protocol: { endpoint: { port: 1 }, token: 'tok', transport: transportTools },
    runtime: { dataDir: path.join(dirTools, 'data'), driver },
    tools: { resolveWorkspace: () => ({ workspaceId: 'w', root: dirTools }) },
  });
  try {
    await assert.rejects(
      () => toolsSdk.start(),
      (error) => error.code === 'host_sdk_start_failed' && error.details.phase === 'connect' && error.details.causeCode === 'capability_missing'
    );
    assert.equal(transportTools.state.describeCalls, 1);
    await assert.rejects(() => toolsSdk.runtime.runs.get('x'), (error) => error.code === 'store_closed');
    transportTools.state.features = ['task_events', 'tool_call_callbacks'];
    const retried = await toolsSdk.start();
    assert.deepEqual([...retried.handshake.requiredFeatures], ['task_events', 'tool_call_callbacks']);
    assert.equal(transportTools.state.describeCalls, 2, 'connect 失败回滚后重试重新初始化协议/运行时');
    assert.equal((await toolsSdk.runtime.runs.list()).length, 0);
  } finally {
    await toolsSdk.close().catch(() => {});
  }
  fs.rmSync(dirTools, { recursive: true, force: true });

  const dirFlags = makeTmpDir();
  const transportFlags = makeFakeTransport();
  const noMigrate = hostSdk.createHostSdk({
    host: { name: 'flags-host' },
    protocol: { endpoint: { port: 1 }, token: 'tok', transport: transportFlags },
    runtime: { dataDir: path.join(dirFlags, 'data'), driver },
    autoMigrate: false,
    autoConnect: false,
  });
  try {
    const result = await noMigrate.start();
    assert.equal(result.migration, null);
    assert.equal(result.handshake, null);
    assert.equal(transportFlags.calls.length, 0, 'autoConnect:false 不连接协议');
    await assert.rejects(() => noMigrate.runtime.runs.get('x'), (error) => error.code === 'store_unavailable');
  } finally {
    await noMigrate.close();
  }
  fs.rmSync(dirFlags, { recursive: true, force: true });

  const dirFail = makeTmpDir();
  const transportFail = makeFakeTransport();
  const failSdk = hostSdk.createHostSdk({
    host: { name: 'migrate-fail-host' },
    protocol: { endpoint: { port: 1 }, token: 'tok', transport: transportFail },
    runtime: { dataDir: path.join(dirFail, 'data'), driver: { open() { throw new Error('no db'); } } },
  });
  try {
    await assert.rejects(() => failSdk.start(), (error) => error.code === 'host_sdk_start_failed' && error.details.phase === 'migrate');
    assert.equal(transportFail.calls.length, 0, '迁移失败不得连接协议');
  } finally {
    await failSdk.close().catch(() => {});
    fs.rmSync(dirFail, { recursive: true, force: true });
  }

  const dirClose = makeTmpDir();
  const closeSdk = hostSdk.createHostSdk({
    host: { name: 'close-fail-host' },
    protocol: { endpoint: { port: 1 }, token: 'tok', transport: makeFakeTransport() },
    runtime: { dataDir: path.join(dirClose, 'data'), driver: createSqliteDriver() },
    autoConnect: false,
  });
  const originalProtocolClose = closeSdk.protocol.close.bind(closeSdk.protocol);
  const originalRuntimeClose = closeSdk.runtime.close.bind(closeSdk.runtime);
  try {
    await closeSdk.start();
    closeSdk.protocol.close = async () => { throw Object.assign(new Error('protocol close boom'), { code: 'protocol_close_failed' }); };
    closeSdk.runtime.close = async () => { throw Object.assign(new Error('runtime close boom'), { code: 'runtime_close_failed' }); };
    await assert.rejects(() => closeSdk.close(), (error) => error.code === 'host_sdk_close_failed'
      && error.details.errors.length === 2
      && error.details.errors.some((entry) => entry.step === 'protocol')
      && error.details.errors.some((entry) => entry.step === 'runtime'));
    await closeSdk.close();
  } finally {
    await originalProtocolClose().catch(() => {});
    await originalRuntimeClose().catch(() => {});
    fs.rmSync(dirClose, { recursive: true, force: true });
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('host-sdk：tools/dispatcher/approvals/runtime 装配（workspace pack + 审批 presenter/onEvent + audit/idempotency 接线）', async () => {
  const dir = makeTmpDir();
  const workspace = path.join(dir, 'workspace');
  fs.mkdirSync(workspace, { recursive: true });
  fs.writeFileSync(path.join(workspace, 'readme.txt'), 'hello host-sdk\n');
  const events = [];
  const sdk = hostSdk.createHostSdk({
    host: { name: 'wired-host' },
    protocol: { endpoint: { port: 1 }, token: 'tok', transport: makeFakeTransport() },
    runtime: { dataDir: path.join(dir, 'data'), driver: createSqliteDriver() },
    policy: {
      rules: [
        { id: 'allow-read', priority: 100, match: { readOnly: true }, action: 'allow' },
        { id: 'ask-write', priority: 200, match: { toolName: 'workspace_write' }, action: 'ask', requireApprovalScope: 'once', inputEditable: false, reason: 'write-needs-approval' },
      ],
      defaultDecision: 'approval',
    },
    approval: {
      presenter: { async requestApproval(presentation) { assert.equal(presentation.toolName, 'workspace_write'); return { approved: true, reason: 'unit-approve' }; } },
      onEvent: (event) => { events.push(event.type); },
    },
    tools: { resolveWorkspace: () => ({ workspaceId: 'w1', root: workspace }) },
    autoConnect: false,
  });
  try {
    const started = await sdk.start();
    assert.equal(started.handshake, null);
    assert.equal(started.migration.toVersion, 1);
    assert.equal(sdk.tools.listTools().length, 10);
    const readResult = await sdk.toolDispatcher.dispatch({
      callId: 'call-read', tool: 'workspace_read', arguments: { path: 'readme.txt' },
    }, { taskId: 't-wire' });
    assert.equal(readResult.ok, true);
    assert.match(readResult.data.content, /hello host-sdk/);
    const writeResult = await sdk.toolDispatcher.dispatch({
      callId: 'call-write', tool: 'workspace_write', arguments: { path: 'out.txt', content: 'written-by-host-sdk' },
    }, { taskId: 't-wire' });
    assert.equal(writeResult.ok, true);
    assert.equal(fs.readFileSync(path.join(workspace, 'out.txt'), 'utf8'), 'written-by-host-sdk');
    assert.deepEqual(events, ['approval_requested', 'approval_resolved']);
    const pending = await sdk.approvals.listPending('t-wire');
    assert.equal(pending.length, 0);
    const audit = await sdk.runtime.audit.query();
    assert.ok(audit.some((record) => record.kind === 'tool_call' && record.payload.tool === 'workspace_write'));
    assert.ok(audit.some((record) => record.kind === 'tool_result' && record.payload.ok === true));
    assert.equal((await sdk.runtime.audit.verifyChain()).ok, true);
    const idemKeys = await sdk.runtime.idempotency.get('t-wire:call-write');
    assert.equal(idemKeys === null || typeof idemKeys === 'object', true);
    await sdk.runtime.runs.upsert({ taskId: 't-wire', status: 'completed', metadata: { ok: true } });
    assert.equal((await sdk.runtime.runs.get('t-wire')).status, 'completed');
    await sdk.runtime.localEvents.append({ taskId: 't-wire', type: 'approval_requested', data: { requestId: 'apr_demo' } });
    assert.equal((await sdk.runtime.localEvents.latest('t-wire')).type, 'approval_requested');
  } finally {
    await sdk.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function startLoopbackServer({ token, stateFile }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [LOOPBACK_SERVER, '--port', '0', '--state-file', stateFile], {
      cwd: ROOT,
      env: { ...process.env, KERNEL_PROTOCOL_TOKEN: token, KERNEL_PROTOCOL_TOOL_TIMEOUT_MS: '5000' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error('loopback server startup timeout'));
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
      reject(new Error(`loopback server exited early code=${code} signal=${signal} stderr=${stderr}`));
    });
  });
}

function startDropProxy(targetPort) {
  let dropped = false;
  const proxy = http.createServer((req, res) => {
    const upstream = http.request({
      host: '127.0.0.1',
      port: targetPort,
      path: req.url,
      method: req.method,
      headers: req.headers,
    }, (upRes) => {
      if (req.method === 'GET' && String(req.url || '').startsWith('/protocol/v1/events') && !dropped) {
        dropped = true;
        res.writeHead(upRes.statusCode || 500, upRes.headers);
        upRes.once('data', (chunk) => {
          res.write(chunk);
          res.destroy();
          upRes.destroy();
        });
        upRes.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
        return;
      }
      res.writeHead(upRes.statusCode || 500, upRes.headers);
      upRes.pipe(res);
    });
    upstream.on('error', () => {
      if (!res.headersSent) { res.writeHead(502); res.end(); } else { try { res.destroy(); } catch { /* ignore */ } }
    });
    req.pipe(upstream);
  });
  return new Promise((resolve, reject) => {
    proxy.once('error', reject);
    proxy.listen(0, '127.0.0.1', () => {
      resolve({
        port: proxy.address().port,
        dropped: () => dropped,
        close: () => new Promise((done) => {
          proxy.close(() => done());
          if (typeof proxy.closeAllConnections === 'function') proxy.closeAllConnections();
        }),
      });
    });
  });
}

function startWebHostProcess({ dataDir, workspace, protocolPort, token }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      WEB_HOST_SERVER,
      '--port', '0',
      '--data-dir', dataDir,
      '--workspace', workspace,
      '--protocol-host', '127.0.0.1',
      '--protocol-port', String(protocolPort),
      '--token', token,
      '--host-name', 'host-sdk-web-smoke',
      '--host-version', '0.1.0',
    ], {
      cwd: ROOT,
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error('web host startup timeout'));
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
      reject(new Error(`web host exited early code=${code} signal=${signal} stderr=${stderr}`));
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

async function api(base, method, pathname, body) {
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let json = null;
  try { json = await response.json(); } catch { json = null; }
  return { status: response.status, json };
}

async function waitFor(fn, timeoutMs = 8000, intervalMs = 25) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw lastError || new Error('waitFor timeout');
}

async function openSseReader(url) {
  const controller = new AbortController();
  const response = await fetch(url, { signal: controller.signal });
  let text = '';
  const reader = response.body && typeof response.body.getReader === 'function' ? response.body.getReader() : null;
  if (reader) {
    (async () => {
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          text += Buffer.from(chunk.value).toString('utf8');
        }
      } catch { /* aborted */ }
    })();
  }
  return {
    status: response.status,
    get text() { return text; },
    close() {
      try {
        const pending = reader?.cancel();
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      } catch { /* ignore */ }
      controller.abort();
    },
  };
}

test('H4 第二宿主 smoke：独立 Web/HTTP 宿主（Fetch/SSE UI + node:sqlite）经真实 protocol v1 loopback 跑通握手/工具/审批/重连/取消/resume/410/备份/审计', { timeout: 60000 }, async () => {
  const tmp = makeTmpDir('petri-h4-webhost-');
  const token = crypto.randomBytes(18).toString('hex');
  const stateFile = path.join(tmp, 'loopback-state.json');
  const dataDir = path.join(tmp, 'web-host-data');
  const workspace = path.join(tmp, 'web-host-workspace');
  let loopback = null;
  let proxy = null;
  let webHost = null;
  let sse = null;
  try {
    loopback = await startLoopbackServer({ token, stateFile });
    proxy = await startDropProxy(loopback.port);
    webHost = await startWebHostProcess({ dataDir, workspace, protocolPort: proxy.port, token });
    const base = `http://127.0.0.1:${webHost.port}`;

    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('Host SDK Web'));
    assert.ok(html.includes('EventSource'));
    assert.ok(html.includes('fetch('));
    assert.equal(/react|electron/i.test(html), false);

    const health0 = await api(base, 'GET', '/api/health');
    assert.equal(health0.status, 200);
    assert.equal(health0.json.ok, true);
    assert.equal(health0.json.started, false);
    assert.equal(health0.json.host.name, 'host-sdk-web-smoke');
    assert.deepEqual(health0.json.protocolVersions, [1]);
    assert.deepEqual(health0.json.kernelContracts, [1]);
    assert.equal(health0.json.compatibilityMatrix[0].protocolVersion, 1);
    assert.equal(health0.json.compatibilityMatrix[0].kernelContractVersion, 1);

    const beforeStart = await api(base, 'POST', '/api/tasks', { taskId: 'web-before', goal: 'x' });
    assert.equal(beforeStart.status, 409);
    assert.equal(beforeStart.json.error.code, 'host_sdk_not_started');

    const start1 = await api(base, 'POST', '/api/start', {});
    assert.equal(start1.status, 200);
    assert.equal(start1.json.ok, true);
    assert.equal(start1.json.handshake.protocolVersion, 1);
    assert.equal(start1.json.handshake.kernelContractVersion, 1);
    assert.ok(start1.json.handshake.features.includes('task_events'));
    assert.ok(start1.json.handshake.features.includes('tool_call_callbacks'));
    assert.equal(start1.json.migration.toVersion, 1);
    assert.deepEqual(start1.json.migration.applied, [{ version: 1, name: 'host_runtime_core' }]);
    const start2 = await api(base, 'POST', '/api/start', {});
    assert.equal(start2.status, 200);
    assert.equal(start2.json.ok, true);
    assert.equal(start2.json.handshake.protocolVersion, 1);

    const created = await api(base, 'POST', '/api/tasks', { taskId: 'web-1', goal: 'hello-web', tools: ['echo'], permissions: ['*'] });
    assert.equal(created.status, 200);
    assert.equal(created.json.ok, true);
    assert.equal(created.json.taskId, 'web-1');
    sse = await openSseReader(`${base}/api/tasks/web-1/events`);
    assert.equal(sse.status, 200);
    const pending = await waitFor(async () => {
      const res = await api(base, 'GET', '/api/approvals?taskId=web-1');
      return res.json && res.json.ok && res.json.pending.length > 0 ? res.json.pending.at(0) : null;
    });
    assert.equal(pending.toolName, 'echo');
    assert.equal(pending.status, 'pending');
    assert.equal(pending.argsPreview.text, 'hello-web');
    await waitFor(() => (sse.text.includes(pending.requestId) && sse.text.includes('pendingApproval') ? true : null));
    sse.close();
    sse = null;
    const pendingTask = await api(base, 'GET', '/api/tasks/web-1');
    assert.equal(pendingTask.status, 200);
    assert.equal(pendingTask.json.task.snapshot.pendingApproval.requestId, pending.requestId);
    assert.equal(pendingTask.json.task.snapshot.status, 'awaiting_approval');
    const decided = await api(base, 'POST', `/api/approvals/${pending.requestId}/decide`, { decision: 'approved', reason: 'web smoke', actor: 'web-user' });
    assert.equal(decided.status, 200);
    assert.equal(decided.json.ok, true);
    assert.equal(decided.json.approval.status, 'approved');
    const completed = await waitFor(async () => {
      const res = await api(base, 'GET', '/api/tasks/web-1');
      return res.json && res.json.ok && res.json.task.status === 'completed' ? res.json.task : null;
    });
    assert.equal(completed.result.status, 'completed');
    assert.equal(completed.result.output, 'tool:hello-web');
    assert.ok(completed.result.reconnectAttempts >= 1, `expected reconnect via drop proxy, got ${completed.result.reconnectAttempts}`);
    assert.equal(completed.snapshot.status, 'completed');
    assert.equal(completed.snapshot.terminal, true);
    assert.equal(completed.snapshot.output, 'tool:hello-web');
    assert.ok(completed.events >= 4);
    assert.deepEqual((await api(base, 'GET', '/api/approvals?taskId=web-1')).json.pending, []);
    assert.equal(proxy.dropped(), true, 'drop proxy 应至少断开一次 SSE 连接');

    const audit1 = await api(base, 'GET', '/api/audit');
    assert.equal(audit1.status, 200);
    assert.equal(audit1.json.ok, true);
    assert.equal(audit1.json.chain.ok, true);
    assert.ok(audit1.json.records.length >= 2);
    assert.ok(audit1.json.records.some((record) => record.kind === 'tool_call' && record.payload.tool === 'echo'));
    assert.ok(audit1.json.records.some((record) => record.kind === 'tool_result' && record.payload.ok === true));
    assert.equal(JSON.stringify(audit1.json).includes(token), false, '审计不得泄漏 token');
    const auditExport = await api(base, 'GET', '/api/audit/export?format=json');
    assert.equal(auditExport.status, 200);
    assert.equal(JSON.parse(auditExport.json.content).schemaVersion, 1);
    const auditExportJsonl = await api(base, 'GET', '/api/audit/export?format=jsonl');
    assert.ok(auditExportJsonl.json.content.includes('"schemaVersion":1'));

    const db = new DatabaseSync(path.join(dataDir, 'host.db'));
    try {
      const runRow = db.prepare('SELECT status FROM host_runs WHERE task_id = ?').get('web-1');
      assert.equal(runRow.status, 'completed');
      const approvalRows = db.prepare('SELECT status FROM host_approvals WHERE task_id = ?').all('web-1');
      assert.ok(approvalRows.length >= 1);
      assert.equal(approvalRows.at(-1).status, 'approved');
      const localTypes = db.prepare('SELECT type FROM host_local_events WHERE task_id = ? ORDER BY local_seq ASC').all('web-1').map((row) => row.type);
      assert.ok(localTypes.includes('approval_requested'));
      assert.ok(localTypes.includes('approval_resolved'));
      const ledgerRows = db.prepare('SELECT version, name FROM host_schema_migrations ORDER BY version').all();
      assert.deepEqual(ledgerRows.map((row) => ({ version: row.version, name: row.name })), [{ version: 1, name: 'host_runtime_core' }]);
    } finally {
      db.close();
    }

    const backup = await api(base, 'POST', '/api/backup', { label: 'web-smoke' });
    assert.equal(backup.status, 200);
    assert.equal(backup.json.ok, true);
    assert.equal(backup.json.backup.schemaVersion, 1);
    assert.equal(fs.existsSync(backup.json.backup.path), true);
    const backups = await api(base, 'GET', '/api/backups');
    assert.ok(backups.json.backups.some((item) => item.label === 'web-smoke'));
    const restoreNoConfirm = await api(base, 'POST', '/api/restore', { backupPath: backup.json.backup.path });
    assert.equal(restoreNoConfirm.status, 400);
    assert.equal(restoreNoConfirm.json.error.code, 'backup_restore_confirmation_required');
    const restored = await api(base, 'POST', '/api/restore', { backupPath: backup.json.backup.path, confirmReplace: true });
    assert.equal(restored.status, 200);
    assert.equal(restored.json.ok, true);
    const auditAfterRestore = await api(base, 'GET', '/api/audit');
    assert.equal(auditAfterRestore.json.chain.ok, true);
    assert.ok(auditAfterRestore.json.records.length >= audit1.json.records.length);

    const resumed = await api(base, 'POST', '/api/tasks', { taskId: 'web-2', goal: 'again', tools: [], permissions: [], resumeTaskId: 'web-1' });
    assert.equal(resumed.status, 200);
    const resumedDone = await waitFor(async () => {
      const res = await api(base, 'GET', '/api/tasks/web-2');
      return res.json && res.json.ok && res.json.task.status === 'completed' ? res.json.task : null;
    });
    assert.match(String(resumedDone.result.output), /resume:web-1/);
    const replay = await api(base, 'GET', '/api/protocol/events?taskId=web-2&afterSeq=0');
    assert.equal(replay.status, 200);
    assert.equal(replay.json.ok, true);
    assert.ok(replay.json.events.length >= 2);
    assert.ok(replay.json.events.every((event, index) => index === 0 || event.seq > replay.json.events.at(index - 1).seq));
    const gone = await api(base, 'GET', '/api/protocol/events?taskId=web-2&afterSeq=999');
    assert.equal(gone.status, 410);
    assert.equal(gone.json.ok, false);
    assert.equal(gone.json.error.code, 'events_unavailable');
    const exportedState = await api(base, 'GET', '/api/protocol/state');
    assert.equal(exportedState.status, 200);
    assert.equal(exportedState.json.state.schemaVersion, 1);

    const cancelCreated = await api(base, 'POST', '/api/tasks', { taskId: 'web-3', goal: 'cancel-me', tools: ['echo'], permissions: ['*'] });
    assert.equal(cancelCreated.status, 200);
    await waitFor(async () => {
      const res = await api(base, 'GET', '/api/approvals?taskId=web-3');
      return res.json && res.json.ok && res.json.pending.length > 0 ? true : null;
    });
    const cancelled = await api(base, 'POST', '/api/tasks/web-3/cancel', {});
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.json.ok, true);
    assert.equal(cancelled.json.status, 'cancelled');
    const cancelledTask = await api(base, 'GET', '/api/tasks/web-3');
    assert.equal(cancelledTask.json.task.status, 'cancelled');
    await waitFor(async () => {
      const res = await api(base, 'GET', '/api/approvals?taskId=web-3');
      return res.json && res.json.ok && res.json.pending.length === 0 ? true : null;
    });

    const logs = webHost.logs();
    assert.equal(logs.stdout.includes(token), false, '第二宿主 stdout 不得泄漏 token');
    assert.equal(logs.stderr.includes(token), false, '第二宿主 stderr 不得泄漏 token');
    assert.equal(loopback.logs().stdout.includes(token), false, 'loopback server stdout 不得泄漏 token');
  } finally {
    if (sse) sse.close();
    if (webHost) await stopChild(webHost.child);
    if (proxy) await proxy.close();
    if (loopback) await stopChild(loopback.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
