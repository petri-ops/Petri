/**
 * KERNEL-SDK-S11 HK-01 — EXTERNAL-CONDITIONS 裁决落地：
 * G-03 Java client 实测、G-09 protocol v1 仓内冻结基线、G-10 本地端点就绪（待端点）、G-04 不发布边界。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));

function resolveJdk() {
  const dirs = [];
  if (process.env.JAVA_HOME) dirs.push(path.join(process.env.JAVA_HOME, 'bin'));
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) if (dir) dirs.push(dir);
  for (const dir of [
    '/opt/homebrew/opt/openjdk@17/bin',
    '/opt/homebrew/opt/openjdk@21/bin',
    '/opt/homebrew/opt/openjdk/bin',
    '/usr/local/opt/openjdk@17/bin',
    '/usr/local/opt/openjdk/bin',
  ]) dirs.push(dir);
  const seen = new Set();
  for (const dir of dirs) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    const javac = path.join(dir, 'javac');
    const java = path.join(dir, 'java');
    if (!fs.existsSync(javac) || !fs.existsSync(java)) continue;
    const probe = spawnSync(javac, ['-version'], { encoding: 'utf8', timeout: 15000 });
    if (probe.status === 0) return { javac, java, javacVersion: String(probe.stdout + probe.stderr).trim().split('\n')[0] };
  }
  return null;
}

test('S11 G-03：JDK 可用时 javac 编译 Java client 并通过 kernel-cli --protocol 跑通 describe/run_task', (t) => {
  const jdk = resolveJdk();
  if (!jdk) {
    t.skip('未找到可用 JDK（javac/java）');
    return;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s11-java-'));
  try {
    const javaFile = path.join(ROOT, 'host/packages/kernel/sdk/clients/java/PetriKernelClient.java');
    const compile = spawnSync(jdk.javac, ['-d', tmp, javaFile], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.equal(compile.status, 0, compile.stderr || compile.stdout);
    const store = path.join(tmp, 'store.json');
    const main = `import java.util.*;
public class Main {
  public static void main(String[] args) throws Exception {
    PetriKernelClient client = new PetriKernelClient("node", ${JSON.stringify(path.join(ROOT, 'host/packages/kernel-cli/cli.js'))}, Arrays.asList("--auto-approve", "--store", ${JSON.stringify(store)}));
    System.out.println(client.describe());
    char q = '"';
    String taskJson = "{" + q + "id" + q + ":" + q + "java-s11" + q + "," + q + "goal" + q + ":" + q + "echo java s11" + q + "," + q + "tools" + q + ":[" + q + "echo" + q + "]," + q + "permissions" + q + ":[" + q + "read" + q + "," + q + "write" + q + "]}";
    System.out.println(client.runTask(taskJson));
  }
}`;
    fs.writeFileSync(path.join(tmp, 'Main.java'), main);
    const compileMain = spawnSync(jdk.javac, ['-cp', tmp, '-d', tmp, path.join(tmp, 'Main.java')], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.equal(compileMain.status, 0, compileMain.stderr || compileMain.stdout);
    const run = spawnSync(jdk.java, ['-cp', tmp, 'Main'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.equal(run.status, 0, run.stderr || run.stdout);
    const lines = run.stdout.trim().split('\n').filter(Boolean);
    assert.ok(lines[0].includes('"ok":true') && lines[0].includes('@petri/kernel'), lines[0]);
    assert.ok(lines[1].includes('"ok":true') && lines[1].includes('echo:echo java s11'), lines[1]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('S11 G-09：protocol v1 仓内冻结基线（preview、不公告、breaking-only-major、schema 指纹锁定）', () => {
  const freeze = readJson('host/packages/kernel/sdk/protocol.v1.freeze.json');
  const kernel = require(path.join(ROOT, 'host/packages/kernel/index.js'));
  const sdk = kernel.sdk;
  assert.equal(freeze.schemaVersion, 1);
  assert.equal(freeze.kind, 'kernel-sdk-protocol-v1-freeze');
  assert.equal(freeze.status, 'in-repo-frozen-preview');
  assert.equal(freeze.announced, false);
  assert.equal(freeze.protocolVersion, 1);
  assert.equal(freeze.apiVersion, 1);
  assert.equal(freeze.kernelContractVersion, kernel.KERNEL_CONTRACT_VERSION);
  assert.equal(freeze.stateSchemaVersion, kernel.state.KERNEL_STATE_SCHEMA_VERSION);
  assert.equal(freeze.descriptionSchemaVersion, sdk.DESCRIPTION_SCHEMA_VERSION);
  assert.equal(freeze.breakingChangesPolicy, 'major-only');
  assert.equal(freeze.sdkVersionAtFreeze, sdk.SDK_VERSION);
  assert.match(sdk.SDK_VERSION, /^1\.0\.0-preview\.\d+$/);
  const schema = fs.readFileSync(path.join(ROOT, 'host/packages/kernel/sdk/protocol.v1.schema.json'));
  const sha = crypto.createHash('sha256').update(schema).digest('hex');
  assert.equal(freeze.schemaSha256, sha, 'protocol.v1.schema.json 变更必须显式重打仓内冻结基线');
  assert.equal(sdk.PROTOCOL_V1_FREEZE.status, 'in-repo-frozen-preview');
  assert.equal(sdk.PROTOCOL_V1_FREEZE.announced, false);
  assert.equal(sdk.PROTOCOL_V1_FREEZE.breakingChangesPolicy, 'major-only');
  assert.equal(sdk.DEPRECATION_POLICY.breakingRequiresMajor, true);
  assert.match(read('host/packages/kernel/README.md'), /in-repo-frozen-preview/);
});

test('S11 G-10：参考 adapter 就绪且缺配置 fail-closed；端点未提供前不执行线上调用', () => {
  const adapterPath = path.join(ROOT, 'host/packages/kernel-cli/adapters/openai-compatible.js');
  const { createOpenAICompatibleProvider } = require(adapterPath);
  assert.equal(typeof createOpenAICompatibleProvider, 'function');
  assert.throws(() => createOpenAICompatibleProvider({}), (err) => err.code === 'provider_config_missing');
  const env = { ...process.env };
  delete env.KERNEL_CLI_API_KEY;
  delete env.KERNEL_CLI_BASE_URL;
  delete env.KERNEL_CLI_MODEL;
  const res = spawnSync(process.execPath, [
    path.join(ROOT, 'host/packages/kernel-cli/cli.js'),
    '--provider', 'openai-compatible', '--goal', 'local-smoke-pending-endpoint', '--json',
  ], { cwd: ROOT, encoding: 'utf8', env, timeout: 30000 });
  assert.equal(res.status, 1);
  assert.match(res.stderr + res.stdout, /provider_config_missing/);
});

test('S11 G-04：确认不发布——包 private、无 publishConfig、package scripts 无对外发布命令', () => {
  for (const dir of ['host/packages/kernel', 'host/packages/kernel-adapters', 'host/packages/kernel-cli', 'host/packages/kernel-sdk-ts']) {
    const pkg = readJson(`${dir}/package.json`);
    assert.equal(pkg.private, true);
    assert.equal(pkg.publishConfig, undefined);
  }
  const rootPkg = readJson('package.json');
  for (const script of Object.values(rootPkg.scripts || {})) {
    assert.doesNotMatch(String(script), /\bnpm\s+publish\b|\bgh\s+release\b/);
  }
});
