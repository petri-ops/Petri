'use strict';

/**
 * PKG-1 packaged runtime smoke（由打包后的 Electron 以 ELECTRON_RUN_AS_NODE=1 执行）。
 * 输入 env：PETRI_RESOURCES=<Resources 或 win-unpacked/resources>。
 * 验证：Resources/core/packages 加载、kernel runtime、宿主薄 binder、host-protocol 客户端
 * 与 packaged kernel SDK protocol server 的 describe/capabilities/runTask smoke。
 */

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function countFiles(dir) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    count += entry.isDirectory() ? countFiles(full) : 1;
  }
  return count;
}

async function main() {
  const resources = String(process.env.PETRI_RESOURCES || '').trim();
  if (!resources || !fs.existsSync(resources)) throw new Error('PETRI_RESOURCES missing');
  const expectVersion = String(process.env.PETRI_EXPECT_VERSION || '').trim();
  const kernel = require(path.join(resources, 'core/packages/kernel/index.js'));
  const adapters = require(path.join(resources, 'core/packages/kernel-adapters/index.js'));
  const oldActiveJob = require(path.join(resources, 'core/petri-server/helpers/tools-executor/active-job.js'));
  const oldFunnel = require(path.join(resources, 'core/petri-server/helpers/observability/funnel-log.js'));
  const hostProtocol = require(path.join(resources, 'core/packages/host-protocol/index.js'));
  const hostSdk = require(path.join(resources, 'core/packages/host-sdk/index.js'));
  const expectedPackages = ['kernel', 'kernel-adapters', 'kernel-cli', 'kernel-sdk-ts', 'std', 'shared-config', 'host-protocol', 'host-sdk', 'host-tools', 'host-policy', 'host-runtime', 'host-run-state'];
  const packages = new Map();
  for (const name of expectedPackages) {
    const dir = path.join(resources, 'core', 'packages', name);
    if (!fs.existsSync(dir)) throw new Error(`missing packaged package: core/packages/${name}`);
    const pkgPath = path.join(dir, 'package.json');
    const pkg = fs.existsSync(pkgPath) ? readJson(pkgPath) : null;
    packages.set(name, {
      name: pkg ? pkg.name : null,
      version: pkg ? pkg.version : null,
      privateField: pkg ? pkg.private === true : null,
      files: countFiles(dir),
      hasChangelog: fs.existsSync(path.join(dir, 'CHANGELOG.md')),
    });
  }
  for (const rel of [
    'core/petri-server/server.js',
    'core/petri-server/helpers/tools-executor/active-job.js',
    'core/petri-server/helpers/observability/funnel-log.js',
    'core/packages/kernel/index.js',
    'core/packages/kernel-adapters/index.js',
    'core/packages/host-protocol/index.js',
    'core/packages/host-sdk/index.js',
  ]) {
    if (!fs.existsSync(path.join(resources, rel))) throw new Error(`missing packaged resource: ${rel}`);
  }
  const buildSubject = fs.existsSync(path.join(resources, 'g0-build-subject.json'))
    ? readJson(path.join(resources, 'g0-build-subject.json'))
    : null;
  if (!buildSubject) throw new Error('missing packaged g0-build-subject.json');
  if (expectVersion && buildSubject.packageVersion !== expectVersion) {
    throw new Error(`packaged build-subject version mismatch: ${buildSubject.packageVersion} != ${expectVersion}`);
  }

  const desc = kernel.describeKernel();
  const runtimeResult = await kernel.runtime.runAgentTask({
    task: { id: 'pkg1-packaged-runtime-smoke', goal: 'hello', tools: [] },
    modelProvider: {
      id: 'pkg1-packaged-mock',
      getCapabilities: () => ({ models: ['mock'], tools: false, streaming: false }),
      complete: async () => ({ content: 'packaged-ok', toolCalls: [], usage: { inputTokens: 1, outputTokens: 1, costCNY: 0 } }),
    },
    toolRegistry: { listTools: () => [], getTool: () => null, execute: async () => ({ ok: false, error: 'tool_not_found' }) },
    policy: { evaluate: () => ({ decision: 'allow', reason: 'smoke' }) },
    events: { emit() {} },
    config: { maxSteps: 2 },
  });
  const activeJobMap = new Map();
  const owner = oldActiveJob.claimActiveToolJob(activeJobMap, { jobId: 'pkg1-j1', toolId: 'echo' });
  const released = oldActiveJob.releaseActiveToolJob(activeJobMap, 'pkg1-j1', owner);

  // packaged protocol client smoke: in-process minimal protocol v1 RPC server over packaged kernel SDK
  const protocolServer = kernel.sdk.createKernelServer({
    kernel,
    features: ['task_events', 'tool_call_callbacks', 'task_orchestration', 'packaged_smoke'],
    runTask: async ({ task }) => ({
      taskId: task.id,
      status: 'completed',
      output: 'protocol-client-ok',
      error: null,
      steps: 1,
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, costCNY: 0 },
      traceTypes: ['task_started', 'task_completed'],
      artifacts: [],
    }),
  });
  const token = 'packaged-smoke-token';
  const httpServer = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/protocol/v1/rpc') {
      let body = '';
      req.on('data', (chunk) => { body += String(chunk); });
      req.on('end', async () => {
        try {
          if (String(req.headers.authorization || '') !== `Bearer ${token}`) {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ protocolVersion: 1, requestId: '', ok: false, error: { code: 'unauthorized', message: 'unauthorized' } }));
            return;
          }
          const parsed = JSON.parse(body || '{}');
          const response = await protocolServer.handle(parsed);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(response));
        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ protocolVersion: 1, requestId: '', ok: false, error: { code: error.code || 'bad_request', message: error.message || 'bad request' } }));
        }
      });
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  let protocolSmoke;
  try {
    const port = httpServer.address().port;
    const client = hostProtocol.createHostProtocolClient({
      endpoint: { host: '127.0.0.1', port },
      token,
      requiredFeatures: ['task_events'],
    });
    try {
      const handshake = await client.connect();
      const caps = await client.capabilities();
      const run = await client.runTask({ id: 'pkg1-protocol-smoke', goal: 'hello', tools: [], permissions: [] }, {});
      protocolSmoke = {
        handshakeProtocolVersion: handshake.protocolVersion,
        kernelContractVersion: handshake.kernelContractVersion,
        features: Array.isArray(caps.features) ? caps.features : [],
        runTaskStatus: run && run.status ? run.status : null,
        runTaskOutput: run && run.output ? run.output : null,
      };
    } finally {
      await client.close();
    }
  } finally {
    await new Promise((resolve) => httpServer.close(resolve));
  }

  const ok = process.env.ELECTRON_RUN_AS_NODE === '1'
    && desc.name === '@petri/kernel'
    && desc.contractVersion === 1
    && runtimeResult.status === 'completed'
    && runtimeResult.output === 'packaged-ok'
    && typeof adapters === 'object'
    && typeof oldActiveJob.claimActiveToolJob === 'function'
    && released === true
    && typeof oldFunnel.recordFunnelEvent === 'function'
    && typeof hostProtocol.createHostProtocolClient === 'function'
    && typeof hostSdk.createHostSdk === 'function'
    && protocolSmoke.handshakeProtocolVersion === 1
    && protocolSmoke.features.includes('task_orchestration')
    && protocolSmoke.runTaskStatus === 'completed'
    && protocolSmoke.runTaskOutput === 'protocol-client-ok'
    && packages.get('kernel').name === '@petri/kernel'
    && packages.get('kernel').hasChangelog === true;

  process.stdout.write(`${JSON.stringify({
    ok,
    electronRunAsNode: process.env.ELECTRON_RUN_AS_NODE === '1',
    nodeVersion: process.version,
    electronVersion: process.versions.electron || null,
    platform: process.platform,
    arch: process.arch,
    kernelName: desc.name,
    kernelVersion: desc.version,
    contractVersion: desc.contractVersion,
    portsCount: Array.isArray(desc.ports) ? desc.ports.length : 0,
    sdkVersion: kernel.sdk.SDK_VERSION,
    runtimeStatus: runtimeResult.status,
    runtimeOutput: runtimeResult.output,
    adaptersLoaded: typeof adapters === 'object',
    oldBinderActiveJob: typeof oldActiveJob.claimActiveToolJob === 'function' && released === true,
    oldBinderFunnel: typeof oldFunnel.recordFunnelEvent === 'function',
    hostProtocolLoaded: typeof hostProtocol.createHostProtocolClient === 'function',
    hostSdkLoaded: typeof hostSdk.createHostSdk === 'function',
    protocolClient: protocolSmoke,
    buildSubject: {
      sourceCommit: buildSubject.sourceCommit || null,
      platform: buildSubject.platform || null,
      architecture: buildSubject.architecture || null,
      packageVersion: buildSubject.packageVersion || null,
    },
    packages: Object.fromEntries(packages),
  })}\n`);
  if (!ok) process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(`${String(error && error.stack ? error.stack : error)}\n`);
  process.stdout.write(`${JSON.stringify({ ok: false, error: String(error && error.message ? error.message : error) })}\n`);
  process.exitCode = 1;
});
