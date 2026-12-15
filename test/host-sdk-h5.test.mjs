/**
 * HOST-SDK-H5 HK-01：5+1 包 API 1.0 冻结 + Petri 纯净版迁移 + project skills 归属盘点。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { assertHostProtocolContract, assertHostTaskStreamContract } from './helpers/host-sdk-contract.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const hostSdk = require(path.join(ROOT, 'core/packages/host-sdk/index.js'));
const LOOPBACK_SERVER = path.join(ROOT, 'scripts/kernel-protocol-loopback-server.mjs');
const SERVICE_PATH = path.join(ROOT, 'core/petri-server/kernel-protocol/service.js');

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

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

test('H5 API 1.0 冻结：5+1 包版本/CHANGELOG/兼容矩阵/冻结记录与 protocol v1 schema 锁定', () => {
  const packages = ['host-protocol', 'host-tools', 'host-policy', 'host-runtime', 'host-run-state', 'host-sdk'];
  for (const name of packages) {
    const pkg = readJson(`core/packages/${name}/package.json`);
    assert.equal(pkg.name, `@petri/${name}`);
    assert.equal(pkg.version, '1.0.0');
    assert.equal(pkg.private, true);
    assert.equal(pkg.main, 'index.js');
    assert.equal(pkg.types, 'index.d.ts');
    assert.ok(read(`core/packages/${name}/CHANGELOG.md`).includes('1.0.0'), `${name} CHANGELOG 缺 1.0.0`);
    assert.ok(read(`core/packages/${name}/README.md`).includes('1.0.0'), `${name} README 缺 1.0.0`);
  }
  const freeze = readJson('core/packages/host-sdk/host-sdk.v1.freeze.json');
  assert.equal(freeze.schemaVersion, 1);
  assert.equal(freeze.kind, 'host-sdk-api-freeze');
  assert.equal(freeze.status, 'frozen');
  assert.equal(freeze.hostSdkVersion, '1.0.0');
  assert.equal(freeze.apiVersion, 1);
  assert.equal(freeze.protocolVersion, 1);
  assert.equal(freeze.kernelContractVersion, 1);
  assert.equal(freeze.stateSchemaVersion, 1);
  const protocolSchemaPath = 'core/packages/kernel/sdk/protocol.v1.schema.json';
  const actualSchemaSha = sha256Hex(fs.readFileSync(path.join(ROOT, protocolSchemaPath)));
  const protocolFreeze = readJson('core/packages/kernel/sdk/protocol.v1.freeze.json');
  assert.equal(actualSchemaSha, protocolFreeze.schemaSha256, 'protocol v1 schema 冻结 sha 不得变化');
  assert.equal(actualSchemaSha, 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483');
  assert.equal(freeze.protocolSchemaSha256, actualSchemaSha, 'API freeze 必须锁定 protocol v1 schema sha');
  assert.deepEqual(freeze.compatibilityMatrix, [{
    hostSdkRange: '^1.0.0',
    hostApiVersion: 1,
    protocolVersion: 1,
    kernelContractVersion: 1,
    stateSchemaVersion: 1,
    status: 'current',
  }]);
  assert.deepEqual(hostSdk.HOST_SDK_COMPATIBILITY_MATRIX, freeze.compatibilityMatrix);
  assert.equal(hostSdk.HOST_SDK_API_VERSION, 1);
  assert.deepEqual([...hostSdk.HOST_SDK_PROTOCOL_VERSIONS], [1]);
  assert.deepEqual([...hostSdk.HOST_SDK_KERNEL_CONTRACTS], [1]);
  assert.deepEqual(freeze.deprecationPolicy, { minMinorReleases: 2, minDays: 90, requireReplacement: true, breakingRequiresMajor: true });
  assert.equal(freeze.packages.length, 6);
  for (const name of packages) {
    const mod = require(path.join(ROOT, `core/packages/${name}/index.js`));
    const pkg = readJson(`core/packages/${name}/package.json`);
    const entry = freeze.packages.find((item) => item.name === `@petri/${name}`);
    assert.ok(entry, `freeze 缺包 ${name}`);
    assert.equal(entry.version, '1.0.0');
    assert.equal(entry.private, true);
    assert.equal(entry.path, `core/packages/${name}`);
    assert.equal(pkg.version, '1.0.0');
    assert.deepEqual(entry.exports, Object.keys(mod).sort(), `${name} 公共 exports 与冻结记录不一致`);
  }
  assert.ok(readJson('core/packages/host-sdk/package.json').files.includes('host-sdk.v1.freeze.json'));
  assert.equal(typeof hostSdk.createHostSdk, 'function');
});

test('H5 Petri 纯宿主：旧 client shim 退役，kernel-protocol 适配仅使用 host 公共入口/自有同步持久化', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'core/petri-server/kernel-protocol/client.js')), false, '旧 client.js shim 必须已删除');
  const files = fs.readdirSync(path.join(ROOT, 'core/petri-server/kernel-protocol')).filter((name) => name.endsWith('.js')).sort();
  assert.deepEqual(files, ['approval.js', 'config.js', 'host-policy.js', 'host-tools-exec.js', 'host-tools.js', 'service.js']);
  const allowedHostRequire = /^\.\.\/\.\.\/packages\/host-(?:protocol|tools|policy|runtime|run-state|sdk)\/index\.js$/;
  for (const file of files) {
    const source = read(`core/petri-server/kernel-protocol/${file}`);
    assert.equal(source.includes('packages/host-') && source.includes('/lib/'), false, `${file} 不得依赖 host 包内部 lib`);
    assert.equal(/require\(\s*['"][^'"]*packages\/host-[^'"]*['"]\s*\)/.test(source) && !allowedHostRequire.test((/require\(\s*['"]([^'"]*packages\/host-[^'"]*)['"]\s*\)/.exec(source) || ['', ''])[1]), false, `${file} host 包 require 必须是公共 index.js`);
    for (const match of source.matchAll(/require\(\s*['"]([^'"]*packages\/host-[^'"]*)['"]\s*\)/g)) {
      assert.ok(allowedHostRequire.test(match[1]), `${file} 非公共 host require: ${match[1]}`);
    }
    assert.equal(/require\(\s*['"]\.\/client['"]\s*\)/.test(source), false, `${file} 不得引用已退役 client shim`);
  }
  const serviceSource = read('core/petri-server/kernel-protocol/service.js');
  assert.ok(serviceSource.includes("require('../../packages/host-protocol/index.js')"));
  assert.ok(serviceSource.includes('createHostProtocolClient'));
  assert.ok(serviceSource.includes('runTaskStream'));
  const ledger = read('docs/shim-retirement-ledger.md');
  assert.ok(ledger.includes('已退役（H5 删除）'));
  assert.ok(ledger.includes('HOST-SDK-H5 Petri 纯净版迁移'));
  assert.ok(read('core/petri-server/kernel-protocol/host-policy.js').includes("require('../../packages/host-policy/index.js')"));
  assert.ok(read('core/petri-server/kernel-protocol/host-tools.js').includes("require('../../packages/host-tools/index.js')"));
});

test('H5 Petri 纯宿主真实 loopback smoke：service 经 @petri/host-protocol 公共入口跑通 describe/capabilities/stream/tool', { timeout: 60000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-h5-pure-'));
  const token = crypto.randomBytes(16).toString('hex');
  let server = null;
  try {
    server = await startLoopbackServer({ token, stateFile: path.join(tmp, 'state.json') });
    const { createKernelProtocolService } = require(SERVICE_PATH);
    const env = {
      PETRI_KERNEL_EXECUTION_BACKEND: 'protocol',
      KERNEL_PROTOCOL_HOST: '127.0.0.1',
      KERNEL_PROTOCOL_PORT: String(server.port),
      KERNEL_PROTOCOL_TOKEN: token,
      KERNEL_PROTOCOL_RECONNECT_MAX_ATTEMPTS: '2',
      KERNEL_PROTOCOL_RECONNECT_DELAY_MS: '20',
    };
    const service = createKernelProtocolService({ env });
    const desc = await service.describe();
    const caps = await service.capabilities();
    assertHostProtocolContract({
      protocolVersion: desc.protocolVersion,
      kernelContractVersion: desc.kernel.contractVersion,
      features: caps.features,
      ports: caps.ports,
    });
    assert.equal(desc.kernel.name, '@petri/kernel');
    const status = await service.status({ probe: true });
    assert.equal(status.ok, true);
    assert.equal(status.backend, 'protocol');
    const run = await service.runTask({
      task: { id: 'h5-echo', goal: 'h5-loopback', tools: ['echo'], permissions: ['read'] },
      context: { maxSteps: 2 },
    });
    assertHostTaskStreamContract(run, { output: 'tool:h5-loopback' });
    assert.deepEqual(run.hostToolCallbacks, ['echo']);
    assert.equal(service.getConfig().mode, 'protocol');
    assert.equal(JSON.stringify(status).includes(token), false, 'status 不得泄漏 token');
  } finally {
    if (server) await stopChild(server.child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('H5 skills 归属盘点与过期文档清理：三分类标注 + 7 project skills + 技能文档状态', async () => {
  const inventory = read('docs/project-skills-ownership-2026-12-15.md');
  for (const label of ['Petri 宿主专用', '迁去内核仓', '共享']) assert.ok(inventory.includes(label), `inventory 缺分类 ${label}`);
  const projectSkills = ['aesthetic-atlas', 'capability-intake', 'petri-code-review', 'petri-css-theme', 'petri-dev-infra', 'petri-project-governance', 'petri-ui-design'];
  const skillDirs = fs.readdirSync(path.join(ROOT, '.agents/skills')).sort();
  assert.deepEqual(skillDirs, projectSkills.slice().sort());
  for (const skill of projectSkills) {
    assert.ok(inventory.includes(`\`${skill}\``), `inventory 缺 skill ${skill}`);
    const source = read(`.agents/skills/${skill}/SKILL.md`);
    assert.ok(source.includes('归属（2026-12-15 H5 新结构）'), `${skill} 缺归属标注`);
    assert.ok(source.includes('Petri 宿主专用') || source.includes('共享') || source.includes('迁去内核仓'), `${skill} 归属标签不合法`);
    for (const bridge of ['.claude/skills', '.codebuddy/skills']) {
      const linkPath = path.join(ROOT, bridge, skill);
      assert.equal(fs.lstatSync(linkPath).isSymbolicLink(), true, `${bridge}/${skill} 必须是符号链接`);
      assert.equal(fs.readlinkSync(linkPath), `../../.agents/skills/${skill}`);
    }
  }
  const builtIn = readJson('resources/skills/manifest.json');
  assert.equal(Object.keys(builtIn.skills).length, 14);
  for (const id of Object.keys(builtIn.skills)) assert.ok(inventory.includes(id), `inventory 缺内置技能 ${id}`);
  for (const doc of ['docs/skills-registry.md', 'docs/skills-schema.md', 'docs/skills-workflow-integration.md']) {
    const source = read(doc);
    assert.equal(source.includes('**设计稿**（待实现）'), false, `${doc} 仍含过期「设计稿（待实现）」状态`);
    assert.ok(source.includes('2026-12-15 H5 新结构') || source.includes('2026-12-15 H5 归属'), `${doc} 缺 H5 归属标注`);
  }
  const architecture = read('docs/architecture/skills-architecture.md');
  assert.ok(architecture.includes('迁去内核仓'));
  assert.ok(architecture.includes('最后更新：2026-12-15'));
  const registry = readJson('docs/DOC-REGISTRY.json');
  assert.ok(registry.documents.some((doc) => doc.id === 'PROJECT-SKILLS-OWNERSHIP-2026-12-15'));
  assert.ok(registry.documents.some((doc) => doc.id === 'HOST-SDK-H5'));
});
