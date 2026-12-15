/**
 * KERNEL-SDK-S3 HK-01 — 仓内对外 SDK 面：版本化/兼容矩阵/协议 schema/薄 client/文档与示例。
 * 注：独立仓 / npm 发布按计划另行裁决；本包只落仓内 SDK 面，不对外分发。
 */
import assert from 'node:assert/strict';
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
const kernel = require(path.join(ROOT, 'core/packages/kernel/index.js'));

test('S3 SDK 面导出版本/兼容矩阵/弃用策略并校验契约兼容', () => {
  const sdk = kernel.sdk;
  assert.ok(sdk);
  assert.equal(sdk.SDK_API_VERSION, 1);
  assert.equal(sdk.PROTOCOL_VERSION, 1);
  assert.match(sdk.SDK_VERSION, /^\d+\.\d+\.\d+/);
  assert.ok(Array.isArray(sdk.COMPATIBILITY_MATRIX) && sdk.COMPATIBILITY_MATRIX.length >= 1);
  const current = sdk.checkKernelCompatibility({
    kernelContractVersion: kernel.KERNEL_CONTRACT_VERSION,
    stateSchemaVersion: kernel.state.KERNEL_STATE_SCHEMA_VERSION,
    protocolVersion: sdk.PROTOCOL_VERSION,
  });
  assert.equal(current.compatible, true);
  assert.deepEqual(current.reasons, []);
  const bad = sdk.checkKernelCompatibility({ kernelContractVersion: 2, stateSchemaVersion: 1, protocolVersion: 1 });
  assert.equal(bad.compatible, false);
  assert.ok(bad.reasons.some((reason) => reason.includes('kernelContractVersion')));
  assert.equal(sdk.DEPRECATION_POLICY.minMinorReleases >= 1, true);
  assert.equal(sdk.DEPRECATION_POLICY.requireReplacement, true);
  assert.ok(sdk.DESCRIPTION_SCHEMA_VERSION >= 1);
  assert.equal(sdk.describeSdk().apiVersion, 1);
  assert.equal(sdk.describeSdk().kernelName, '@petri/kernel');
});

test('S3 协议 v1：schema JSON 在场 + request/response 校验/版本协商/结构化错误', () => {
  const schemaPath = path.join(ROOT, 'core/packages/kernel/sdk/protocol.v1.schema.json');
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  assert.equal(schema.protocolVersion, 1);
  assert.ok(schema.properties && schema.properties.kind && schema.properties.protocolVersion && schema.properties.payload);
  assert.ok(schema.$defs && schema.$defs.error && schema.$defs.request && schema.$defs.response);
  assert.ok(!JSON.stringify(schema).includes('格物') && !JSON.stringify(schema).includes('Petri Desktop'), '公开协议 schema 不得含私有提示词/人设');

  const sdk = kernel.sdk;
  const request = sdk.createRequest('describe', {}, { id: 'req-1' });
  assert.equal(request.protocolVersion, 1);
  assert.equal(request.kind, 'describe');
  assert.equal(request.id, 'req-1');
  assert.throws(() => sdk.createRequest('not-a-kind', {}), (err) => err.code === 'invalid_protocol_kind');
  assert.throws(() => sdk.parseMessage({ protocolVersion: 2, id: 'x', kind: 'describe', payload: {} }), (err) => err.code === 'unsupported_protocol_version');
  const response = sdk.createResponse(request, { ok: true, result: { hello: 'world' } });
  assert.equal(response.protocolVersion, 1);
  assert.equal(response.requestId, 'req-1');
  assert.equal(response.ok, true);
  assert.deepEqual(response.result, { hello: 'world' });
  const failure = sdk.createResponse(request, { ok: false, error: { code: 'capability_missing', message: 'missing tool port apiKey=secret-value' } });
  assert.equal(failure.ok, false);
  assert.equal(failure.error.code, 'capability_missing');
  assert.ok(!failure.error.message.includes('secret-value'), '协议错误消息必须脱敏');
});

test('S3 薄 client + protocol server 往返（in-process transport / capability 协商）', async () => {
  const sdk = kernel.sdk;
  const server = sdk.createKernelServer({
    kernel,
    runTask: async ({ task }) => ({
      status: 'completed',
      output: `srv:${task.id}:${task.goal}`,
      steps: 1,
      usage: { inputTokens: 3, outputTokens: 2, totalTokens: 5, costCNY: 0.0001 },
      trace: [],
      artifacts: [],
    }),
  });
  const transport = sdk.createInProcessTransport(server);
  const client = sdk.createKernelClient({ transport });
  const desc = await client.describe();
  assert.equal(desc.kernel.name, '@petri/kernel');
  assert.equal(desc.protocolVersion, 1);
  assert.ok(desc.ports.includes('Orchestrator'));
  const result = await client.runTask({ id: 'c1', goal: 'hello' });
  assert.equal(result.status, 'completed');
  assert.equal(result.output, 'srv:c1:hello');
  const exported = await client.exportState({ tasks: [{ id: 'c1' }], metadata: { apiKey: 'abc-secret' } });
  assert.equal(exported.schemaVersion, 1);
  assert.equal(exported.data.metadata.apiKey, '[REDACTED]');
  const imported = await client.importState(exported);
  assert.equal(imported.schemaVersion, 1);
  assert.equal(imported.data.tasks.length, 1);
  await assert.rejects(() => client.request('unknown-kind', {}), (err) => err.code === 'invalid_protocol_kind' || err.code === 'unsupported_kind');
  const noRunner = sdk.createKernelServer({ kernel });
  const noRunnerClient = sdk.createKernelClient({ transport: sdk.createInProcessTransport(noRunner) });
  await assert.rejects(() => noRunnerClient.runTask({ id: 'x', goal: 'y' }), (err) => err.code === 'capability_missing');
  assert.throws(() => sdk.createKernelClient({}), (err) => err.code === 'invalid_transport');
});

test('S3 CLI 协议模式 + Python 薄 client（JSON 协议跨语言）', () => {
  const sdk = kernel.sdk;
  const request = sdk.createRequest('run_task', {
    task: { id: 'proto-1', goal: 'echo hello', tools: ['echo'], permissions: ['read', 'write'] },
  }, { id: 'r1' });
  const res = spawnSync(process.execPath, [
    path.join(ROOT, 'core/packages/kernel-cli/cli.js'),
    '--protocol', '--auto-approve', '--store', path.join(os.tmpdir(), `petri-ksdk-proto-${process.pid}.json`),
  ], { cwd: ROOT, encoding: 'utf8', input: `${JSON.stringify(request)}\n`, timeout: 30000 });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const line = res.stdout.trim().split('\n').filter(Boolean).slice(-1)[0];
  const response = JSON.parse(line);
  assert.equal(response.protocolVersion, 1);
  assert.equal(response.requestId, 'r1');
  assert.equal(response.ok, true);
  assert.equal(response.result.status, 'completed');
  assert.equal(response.result.output, 'echo:echo hello');

  const py = spawnSync('python3', ['--version'], { encoding: 'utf8' });
  if (py.status === 0) {
    const script = `
import json, sys
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'core/packages/kernel/sdk/clients/python'))})
from petri_kernel_client import PetriKernelClient
client = PetriKernelClient(cli_path=${JSON.stringify(path.join(ROOT, 'core/packages/kernel-cli/cli.js'))}, cli_args=['--auto-approve','--store', ${JSON.stringify(path.join(os.tmpdir(), `petri-ksdk-py-${process.pid}.json`))}])
try:
    desc = client.describe()
    res = client.run_task({'id':'py-1','goal':'echo py','tools':['echo'],'permissions':['read','write']})
    print(json.dumps({'kernel': desc['kernel']['name'], 'status': res['status'], 'output': res['output']}))
finally:
    client.close()
`;
    const pyRun = spawnSync('python3', ['-c', script], { cwd: ROOT, encoding: 'utf8', timeout: 30000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    assert.equal(pyRun.status, 0, pyRun.stderr || pyRun.stdout);
    const parsed = JSON.parse(pyRun.stdout.trim().split('\n').slice(-1)[0]);
    assert.equal(parsed.kernel, '@petri/kernel');
    assert.equal(parsed.status, 'completed');
    assert.equal(parsed.output, 'echo:echo py');
  }
});

test('S3 Java 薄 client：javac 编译 + 通过 CLI --protocol 跑通 describe/run_task', () => {
  const javac = spawnSync('javac', ['-version'], { encoding: 'utf8' });
  if (javac.status !== 0) return;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-java-'));
  try {
    const javaFile = path.join(ROOT, 'core/packages/kernel/sdk/clients/java/PetriKernelClient.java');
    const compile = spawnSync('javac', ['-d', tmp, javaFile], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.equal(compile.status, 0, compile.stderr || compile.stdout);
    const main = `import java.util.*;
public class Main {
  public static void main(String[] args) throws Exception {
    PetriKernelClient client = new PetriKernelClient("node", ${JSON.stringify(path.join(ROOT, 'core/packages/kernel-cli/cli.js'))}, Arrays.asList("--auto-approve", "--store", ${JSON.stringify(path.join(tmp, 'store.json'))}));
    System.out.println(client.describe());
    char q = '"';
    String taskJson = "{" + q + "id" + q + ":" + q + "java-1" + q + "," + q + "goal" + q + ":" + q + "echo java" + q + "," + q + "tools" + q + ":[" + q + "echo" + q + "]," + q + "permissions" + q + ":[" + q + "read" + q + "," + q + "write" + q + "]}";
    System.out.println(client.runTask(taskJson));
  }
}`;
    fs.writeFileSync(path.join(tmp, 'Main.java'), main);
    const compileMain = spawnSync('javac', ['-cp', tmp, '-d', tmp, path.join(tmp, 'Main.java')], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.equal(compileMain.status, 0, compileMain.stderr || compileMain.stdout);
    const run = spawnSync('java', ['-cp', tmp, 'Main'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.equal(run.status, 0, run.stderr || run.stdout);
    const lines = run.stdout.trim().split('\n').filter(Boolean);
    assert.ok(lines[0].includes('"ok":true') && lines[0].includes('@petri/kernel'));
    assert.ok(lines[1].includes('"ok":true') && lines[1].includes('echo:echo java'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('S3 文档/示例/TS client：quickstart 可运行、TS 可编译、发布边界声明在场', () => {
  const readme = read('core/packages/kernel/README.md');
  assert.ok(readme.includes('quickstart') || readme.includes('Quickstart') || readme.includes('快速开始'));
  assert.ok(readme.includes('npm publish') || readme.includes('独立仓') || readme.includes('待 owner'));
  assert.ok(readme.includes('protocol') || readme.includes('协议'));
  const example = spawnSync(process.execPath, [path.join(ROOT, 'core/packages/kernel/examples/quickstart.mjs')], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  assert.equal(example.status, 0, example.stderr || example.stdout);
  const parsed = JSON.parse(example.stdout.trim().split('\n').slice(-1)[0]);
  assert.equal(parsed.status, 'completed');
  assert.equal(parsed.output, 'quickstart-ok');
  const tsPath = path.join(ROOT, 'core/packages/kernel-sdk-ts/index.ts');
  const ts = fs.readFileSync(tsPath, 'utf8');
  assert.ok(ts.includes('export function createKernelClient'));
  assert.ok(ts.includes('runTask'));
  const tscBin = path.join(ROOT, 'node_modules', '.bin', 'tsc');
  if (fs.existsSync(tscBin)) {
    const compiled = spawnSync(tscBin, ['--noEmit', '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', tsPath], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
  }
  const tsPkg = JSON.parse(read('core/packages/kernel-sdk-ts/package.json'));
  assert.equal(tsPkg.private, true, '对外发布前保持 private（独立仓/npm 发布待 owner 单独发令）');
});
