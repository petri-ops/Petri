#!/usr/bin/env node
/**
 * scripts/kernel-packaged-real-check.mjs — S10：校验真实打包产物 Resources/core/packages/... 加载。
 * 使用打包后的 Electron 运行时（ELECTRON_RUN_AS_NODE=1）加载 kernel / kernel-adapters
 * 与宿主旧路径薄 binder，并核对包版本、CHANGELOG 与 build-subject。只读，不发布。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const jsonMode = args.includes('--json');
const appArg = (args.find((a) => a.startsWith('--app=')) || '').slice('--app='.length);
const appPath = path.resolve(ROOT, appArg || path.join('dist', 'mac-arm64', 'Petri.app'));
const resources = path.join(appPath, 'Contents', 'Resources');
const executable = path.join(appPath, 'Contents', 'MacOS', 'Petri');

const countFiles = (dir) => {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    count += entry.isDirectory() ? countFiles(full) : 1;
  }
  return count;
};

let result = { ok: false, appPath, resources };
try {
  if (!fs.existsSync(executable)) throw new Error(`packaged executable missing: ${executable}`);
  const expectedPackages = ['kernel', 'kernel-adapters', 'kernel-cli', 'kernel-sdk-ts', 'std', 'shared-config'];
  const packages = {};
  for (const name of expectedPackages) {
    const dir = path.join(resources, 'core', 'packages', name);
    if (!fs.existsSync(dir)) throw new Error(`missing packaged package dir: core/packages/${name}`);
    const pkgJsonPath = path.join(dir, 'package.json');
    const pkg = fs.existsSync(pkgJsonPath) ? JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')) : null;
    Object.defineProperty(packages, name, {
      value: {
        files: countFiles(dir),
        name: pkg ? pkg.name : null,
        version: pkg ? pkg.version : null,
        private: pkg ? pkg.private === true : null,
        hasChangelog: fs.existsSync(path.join(dir, 'CHANGELOG.md')),
      },
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  for (const rel of [
    'core/petri-server/server.js',
    'core/petri-server/helpers/tools-executor/active-job.js',
    'core/petri-server/helpers/observability/funnel-log.js',
    'core/packages/kernel/index.js',
    'core/packages/kernel-adapters/index.js',
  ]) {
    if (!fs.existsSync(path.join(resources, rel))) throw new Error(`missing packaged resource: ${rel}`);
  }
  const buildSubjectPath = path.join(resources, 'g0-build-subject.json');
  let buildSubject = null;
  if (fs.existsSync(buildSubjectPath)) {
    const raw = JSON.parse(fs.readFileSync(buildSubjectPath, 'utf8'));
    buildSubject = {
      sourceCommit: raw.sourceCommit || null,
      platform: raw.platform || null,
      architecture: raw.architecture || null,
      packageVersion: raw.packageVersion || null,
    };
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-kpack-real-'));
  try {
    const script = path.join(tmp, 'verify.cjs');
    fs.writeFileSync(script, `'use strict';
const path = require('path');
const resources = process.env.PETRI_RESOURCES;
const kernel = require(path.join(resources, 'core/packages/kernel/index.js'));
const adapters = require(path.join(resources, 'core/packages/kernel-adapters/index.js'));
const oldActiveJob = require(path.join(resources, 'core/petri-server/helpers/tools-executor/active-job.js'));
const oldFunnel = require(path.join(resources, 'core/petri-server/helpers/observability/funnel-log.js'));
(async () => {
  const desc = kernel.describeKernel();
  const result = await kernel.runtime.runAgentTask({
    task: { id: 'packaged-real-smoke', goal: 'hello', tools: [] },
    modelProvider: {
      id: 'packaged-mock',
      getCapabilities: () => ({ models: ['mock'], tools: false, streaming: false }),
      complete: async () => ({ content: 'packaged-ok', toolCalls: [], usage: { inputTokens: 1, outputTokens: 1, costCNY: 0 } }),
    },
    toolRegistry: { listTools: () => [], getTool: () => null, execute: async () => ({ ok: false, error: 'tool_not_found' }) },
    policy: { evaluate: () => ({ decision: 'allow', reason: 'smoke' }) },
    events: { emit() {} },
    config: { maxSteps: 2 },
  });
  const map = new Map();
  const owner = oldActiveJob.claimActiveToolJob(map, { jobId: 'packaged-j1', toolId: 'echo' });
  const released = oldActiveJob.releaseActiveToolJob(map, 'packaged-j1', owner);
  process.stdout.write(JSON.stringify({
    electronRunAsNode: process.env.ELECTRON_RUN_AS_NODE === '1',
    nodeVersion: process.version,
    kernelName: desc.name,
    kernelVersion: desc.version,
    contractVersion: desc.contractVersion,
    ports: desc.ports.length,
    sdkVersion: kernel.sdk.SDK_VERSION,
    runtimeStatus: result.status,
    output: result.output,
    adaptersKeys: Object.keys(adapters).sort(),
    oldBinderActiveJob: typeof oldActiveJob.claimActiveToolJob === 'function' && released === true,
    oldBinderFunnel: typeof oldFunnel.recordFunnelEvent === 'function',
  }) + '\\n');
})().catch((error) => { process.stderr.write(String(error && error.stack ? error.stack : error) + '\\n'); process.exit(1); });
`);
    const run = spawnSync(executable, [script], {
      cwd: tmp,
      encoding: 'utf8',
      timeout: 60000,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PETRI_RESOURCES: resources },
    });
    if (run.status !== 0) throw new Error(run.stderr || run.stdout || 'packaged runtime smoke failed');
    const load = JSON.parse(String(run.stdout || '').trim().split('\n').slice(-1)[0]);
    result = {
      ok: load.electronRunAsNode === true
        && load.kernelName === '@petri/kernel'
        && load.kernelVersion === packages.kernel.version
        && load.sdkVersion === packages['kernel-sdk-ts'].version
        && load.runtimeStatus === 'completed'
        && load.output === 'packaged-ok'
        && load.oldBinderActiveJob === true
        && load.oldBinderFunnel === true
        && packages.kernel.files >= 70
        && packages['kernel-adapters'].files >= 35
        && packages.kernel.hasChangelog === true
        && packages['kernel-adapters'].hasChangelog === true,
      appPath,
      resources,
      buildSubject,
      packages,
      load,
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
} catch (error) {
  result = { ...result, ok: false, error: error instanceof Error ? error.message : String(error) };
}

if (jsonMode) process.stdout.write(`${JSON.stringify(result)}\n`);
else if (result.ok) {
  console.log(`[kernel-packaged-real] PASS（${result.load.kernelName} ${result.load.kernelVersion}, sdk ${result.load.sdkVersion}, runtime=${result.load.runtimeStatus}, output=${result.load.output}）`);
} else {
  console.error(`[kernel-packaged-real] FAIL：${result.error || JSON.stringify(result)}`);
}
if (!result.ok) process.exitCode = 1;
