#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-s3.mjs — KERNEL-SDK-S3 Golden（仓内对外 SDK 面：版本/协议/client/文档/边界）。
 * 注：独立仓 / npm 发布遵循计划红线，保持待 owner 单独发令（不执行任何发布动作）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'agent-kernel-sdk-s3', 'KERNEL-SDK-S3.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const kernel = require(path.join(ROOT, 'core/packages/kernel/index.js'));
const sdk = kernel.sdk;
const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s3-'));

try {
  // 1. 版本/兼容矩阵/弃用策略
  const desc = sdk.describeSdk();
  const compatOk = sdk.checkKernelCompatibility({
    kernelContractVersion: kernel.KERNEL_CONTRACT_VERSION,
    stateSchemaVersion: kernel.state.KERNEL_STATE_SCHEMA_VERSION,
    protocolVersion: sdk.PROTOCOL_VERSION,
  });
  const compatBad = sdk.checkKernelCompatibility({ kernelContractVersion: 2, stateSchemaVersion: 9, protocolVersion: 2 });
  gate('sdk_version_compat_deprecation', desc.name === '@petri/kernel-sdk' && /^\d+\.\d+\.\d+/.test(desc.version)
    && desc.apiVersion === 1 && desc.protocolVersion === 1 && desc.kernelName === '@petri/kernel'
    && compatOk.compatible === true && compatBad.compatible === false && compatBad.reasons.length >= 2
    && sdk.DEPRECATION_POLICY.requireReplacement === true && sdk.DEPRECATION_POLICY.minMinorReleases >= 1,
  `version=${desc.version} api=${desc.apiVersion} protocol=${desc.protocolVersion} compat=${compatOk.compatible} badReasons=${compatBad.reasons.length}`);

  // 2. 协议 schema + validator
  const schema = JSON.parse(read('core/packages/kernel/sdk/protocol.v1.schema.json'));
  const req = sdk.createRequest('describe', {}, { id: 'golden-1' });
  const reqKinds = schema.properties.kind.enum;
  const errorResponse = sdk.createResponse(req, { ok: false, error: { code: 'err_code', message: 'apiKey=super-secret-value' } });
  let versionRejected = false;
  try { sdk.parseMessage({ protocolVersion: 2, id: 'x', kind: 'describe', payload: {} }); } catch (e) { versionRejected = e.code === 'unsupported_protocol_version'; }
  let kindRejected = false;
  try { sdk.createRequest('bogus', {}); } catch (e) { kindRejected = e.code === 'invalid_protocol_kind'; }
  gate('protocol_schema_validators', schema.protocolVersion === 1 && schema.$defs && schema.$defs.error && schema.$defs.stateEnvelope
    && reqKinds.includes('run_task') && reqKinds.includes('export_state') && reqKinds.includes('import_state')
    && versionRejected && kindRejected && !errorResponse.error.message.includes('super-secret-value')
    && !JSON.stringify(schema).includes('格物') && !JSON.stringify(schema).includes('Petri Desktop'),
  `kinds=${reqKinds.length} versionRejected=${versionRejected} kindRejected=${kindRejected} redacted=${!errorResponse.error.message.includes('super-secret-value')}`);

  // 3. 薄 client + server 往返
  const server = sdk.createKernelServer({
    kernel,
    runTask: async ({ task }) => ({ status: 'completed', output: `srv:${task.id}:${task.goal}`, steps: 1, usage: { inputTokens: 2, outputTokens: 1, totalTokens: 3, costCNY: 0.0001 }, trace: [], artifacts: [] }),
  });
  const client = sdk.createKernelClient({ transport: sdk.createInProcessTransport(server) });
  const cDesc = await client.describe();
  const cRun = await client.runTask({ id: 'g1', goal: 'hello' });
  const cState = await client.exportState({ tasks: [{ id: 'g1' }], metadata: { apiKey: 'state-secret' } });
  const cImported = await client.importState(cState);
  const noRunner = sdk.createKernelClient({ transport: sdk.createInProcessTransport(sdk.createKernelServer({ kernel })) });
  let missingCapability = false;
  try { await noRunner.runTask({ id: 'x', goal: 'y' }); } catch (e) { missingCapability = e.code === 'capability_missing'; }
  gate('client_server_roundtrip', cDesc.kernel.name === '@petri/kernel' && cDesc.protocolVersion === 1
    && cRun.output === 'srv:g1:hello' && cState.schemaVersion === 1 && cState.data.metadata.apiKey === '[REDACTED]'
    && cImported.data.tasks.length === 1 && missingCapability,
  `describe=${cDesc.kernel.name} run=${cRun.output} stateChecksum=${Boolean(cState.checksum)} missingCapability=${missingCapability}`);

  // 4. CLI --protocol + Python 薄 client
  const protoReq = sdk.createRequest('run_task', { task: { id: 'proto-g', goal: 'echo hello', tools: ['echo'], permissions: ['read', 'write'] } }, { id: 'g-r1' });
  const cliRes = spawnSync(process.execPath, [
    path.join(ROOT, 'core/packages/kernel-cli/cli.js'), '--protocol', '--auto-approve', '--store', path.join(tmp, 'proto-store.json'),
  ], { cwd: ROOT, encoding: 'utf8', input: `${JSON.stringify(protoReq)}\n`, timeout: 30000 });
  let cliResp = null;
  try { cliResp = JSON.parse(String(cliRes.stdout || '').trim().split('\n').filter(Boolean).slice(-1)[0]); } catch { cliResp = null; }
  gate('cli_protocol_mode', cliRes.status === 0 && cliResp && cliResp.ok === true && cliResp.requestId === 'g-r1'
    && cliResp.result && cliResp.result.status === 'completed' && cliResp.result.output === 'echo:echo hello',
  cliResp ? `ok=${cliResp.ok} output=${cliResp.result ? cliResp.result.output : '?'}` : 'parse-fail');

  const pyVersion = spawnSync('python3', ['--version'], { encoding: 'utf8' });
  if (pyVersion.status === 0) {
    const pyScript = `
import json, sys
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'core/packages/kernel/sdk/clients/python'))})
from petri_kernel_client import PetriKernelClient
c = PetriKernelClient(${JSON.stringify(path.join(ROOT, 'core/packages/kernel-cli/cli.js'))}, ['--auto-approve', '--store', ${JSON.stringify(path.join(tmp, 'py-store.json'))}])
d = c.describe()
r = c.run_task({'id':'py-g','goal':'echo py','tools':['echo'],'permissions':['read','write']})
c.close()
print(json.dumps({'kernel': d['kernel']['name'], 'status': r['status'], 'output': r['output']}))
`;
    const pyRes = spawnSync('python3', ['-c', pyScript], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
    let pyParsed = null;
    try { pyParsed = JSON.parse(String(pyRes.stdout || '').trim().split('\n').slice(-1)[0]); } catch { pyParsed = null; }
    gate('python_client', pyRes.status === 0 && pyParsed && pyParsed.kernel === '@petri/kernel' && pyParsed.status === 'completed' && pyParsed.output === 'echo:echo py',
      pyParsed ? `kernel=${pyParsed.kernel} output=${pyParsed.output}` : `fail:${pyRes.stderr || pyRes.stdout}`);
  } else {
    gate('python_client', true, 'skipped: python3 unavailable');
  }

  // 5. Java 薄 client（javac 可用时编译+运行）
  const javac = spawnSync('javac', ['-version'], { encoding: 'utf8' });
  if (javac.status === 0) {
    const javaDir = path.join(tmp, 'java');
    fs.mkdirSync(javaDir, { recursive: true });
    const javaFile = path.join(ROOT, 'core/packages/kernel/sdk/clients/java/PetriKernelClient.java');
    const compile = spawnSync('javac', ['-d', javaDir, javaFile], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    const main = `import java.util.*;
public class Main {
  public static void main(String[] args) throws Exception {
    PetriKernelClient client = new PetriKernelClient("node", ${JSON.stringify(path.join(ROOT, 'core/packages/kernel-cli/cli.js'))}, Arrays.asList("--auto-approve", "--store", ${JSON.stringify(path.join(tmp, 'java-store.json'))}));
    System.out.println(client.describe());
    char q = '"';
    String taskJson = "{" + q + "id" + q + ":" + q + "java-g" + q + "," + q + "goal" + q + ":" + q + "echo java" + q + "," + q + "tools" + q + ":[" + q + "echo" + q + "]," + q + "permissions" + q + ":[" + q + "read" + q + "," + q + "write" + q + "]}";
    System.out.println(client.runTask(taskJson));
  }
}`;
    fs.writeFileSync(path.join(javaDir, 'Main.java'), main);
    const compileMain = compile.status === 0
      ? spawnSync('javac', ['-cp', javaDir, '-d', javaDir, path.join(javaDir, 'Main.java')], { cwd: ROOT, encoding: 'utf8', timeout: 60000 })
      : { status: 1, stderr: compile.stderr, stdout: compile.stdout };
    const run = compileMain.status === 0
      ? spawnSync('java', ['-cp', javaDir, 'Main'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 })
      : { status: 1, stderr: compileMain.stderr || compileMain.stdout, stdout: '' };
    const lines = String(run.stdout || '').trim().split('\n').filter(Boolean);
    gate('java_client', compile.status === 0 && compileMain.status === 0 && run.status === 0
      && lines[0] && lines[0].includes('"ok":true') && lines[0].includes('@petri/kernel')
      && lines[1] && lines[1].includes('"ok":true') && lines[1].includes('echo:echo java'),
    compile.status === 0 && compileMain.status === 0 && run.status === 0 ? 'compiled+ran describe/run_task' : `fail:${run.stderr || compile.stderr || 'unknown'}`);
  } else {
    gate('java_client', true, 'skipped: javac unavailable');
  }

  // 6. TS client 类型检查
  const tscBin = path.join(ROOT, 'node_modules', '.bin', 'tsc');
  const tsPath = path.join(ROOT, 'core/packages/kernel-sdk-ts/index.ts');
  const tsPkg = JSON.parse(read('core/packages/kernel-sdk-ts/package.json'));
  let tsOk = true;
  let tsDetail = 'tsc unavailable';
  if (fs.existsSync(tscBin)) {
    const tsc = spawnSync(tscBin, ['--noEmit', '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', tsPath], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    tsOk = tsc.status === 0;
    tsDetail = `tscExit=${tsc.status}`;
  }
  gate('ts_client_typecheck', tsOk && tsPkg.private === true && read('core/packages/kernel-sdk-ts/index.ts').includes('createKernelClient'),
    `${tsDetail} private=${tsPkg.private}`);

  // 7. quickstart example
  const ex = spawnSync(process.execPath, [path.join(ROOT, 'core/packages/kernel/examples/quickstart.mjs')], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  let exParsed = null;
  try { exParsed = JSON.parse(String(ex.stdout || '').trim().split('\n').slice(-1)[0]); } catch { exParsed = null; }
  gate('quickstart_example', ex.status === 0 && exParsed && exParsed.status === 'completed' && exParsed.output === 'quickstart-ok',
    exParsed ? `status=${exParsed.status} output=${exParsed.output}` : 'fail');

  // 8. 文档/发布边界/协议安全
  const readme = read('core/packages/kernel/README.md');
  const kernelPkg = JSON.parse(read('core/packages/kernel/package.json'));
  gate('docs_and_release_boundary', readme.includes('Quickstart') && readme.includes('Protocol v1') && readme.includes('发布边界')
    && /独立仓|npm publish/.test(readme) && /待 owner/.test(readme)
    && kernelPkg.private === true && tsPkg.private === true,
  `README=${readme.length}B kernelPrivate=${kernelPkg.private} sdkPrivate=${tsPkg.private}`);

  // 9. 边界门禁
  const boundary = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kernel-boundary-check.mjs'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  const boundarySummary = JSON.parse(boundary.stdout || '{}');
  gate('boundary_gate', boundary.status === 0 && boundarySummary.ok === true && boundarySummary.violations.length === 0 && boundarySummary.filesScanned >= 33,
    `files=${boundarySummary.filesScanned} violations=${boundarySummary.violations ? boundarySummary.violations.length : '?'}`);

  const evidence = {
    schemaVersion: 1,
    kind: 'kernel-sdk-s3-evidence',
    generatedAt: new Date().toISOString(),
    sdk: desc,
    protocol: { version: sdk.PROTOCOL_VERSION, kinds: schema.properties.kind.enum, schemaFile: 'core/packages/kernel/sdk/protocol.v1.schema.json' },
    clients: {
      js: 'core/packages/kernel/sdk/protocol.js (createKernelClient/createKernelServer)',
      ts: 'core/packages/kernel-sdk-ts/index.ts',
      python: 'core/packages/kernel/sdk/clients/python/petri_kernel_client.py',
      java: 'core/packages/kernel/sdk/clients/java/PetriKernelClient.java',
    },
    cliProtocol: cliResp,
    boundary: boundarySummary,
    releaseBoundary: {
      kernelPrivate: kernelPkg.private,
      sdkPrivate: tsPkg.private,
      published: false,
      note: '独立仓 / npm publish 待 owner 单独发令；本包未执行任何发布/分发动作。',
    },
    gates: {
      allPass: checks.every((c) => c.ok),
      passed: checks.filter((c) => c.ok).length,
      total: checks.length,
      failed: checks.filter((c) => !c.ok).map((c) => c.name),
      items: checks,
    },
    honestGaps: [
      '独立仓 / npm publish / 对外分发未执行（按计划红线待 owner 单独发令）；当前 @petri/kernel 与 @petri/kernel-sdk 均 private。',
      '协议 v1 为仓内预览（SDK 1.0.0-preview.1）；正式 v1 冻结/兼容承诺在对外发布裁决时确认。',
      '真实 Provider 与公网测试不在本包；client 均以 CLI mock 宿主/进程内 server 验证。',
    ],
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
  if (!evidence.gates.allPass) process.exitCode = 1;
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
