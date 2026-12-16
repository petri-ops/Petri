#!/usr/bin/env node
/**
 * scripts/kernel-packaged-layout-check.mjs — KERNEL-SDK-S5 模拟 packaged 布局加载测试。
 * 复制 host/packages/{kernel,std} 到临时 Resources/host/packages/，在模拟 petri-server 宿主中
 * 以相对 require 加载并跑一次最小 runtime，验证打包后路径可解析（不重打安装包）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jsonMode = process.argv.includes('--json');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-kernel-packaged-'));
let result = { ok: false, filesCopied: 0, kernelName: null, runtimeStatus: null };
try {
  const resources = path.join(tmp, 'Resources');
  const packagesDir = path.join(resources, 'host', 'packages');
  fs.mkdirSync(packagesDir, { recursive: true });
  for (const name of ['kernel', 'std']) {
    const dest = path.join(packagesDir, name);
    fs.cpSync(fs.realpathSync(path.join(ROOT, 'host', 'packages', name)), dest, { recursive: true });
    if (fs.lstatSync(dest).isSymbolicLink()) throw new Error(`copied package ${name} is still a symlink`);
  }
  const hostDir = path.join(resources, 'host', 'server');
  fs.mkdirSync(hostDir, { recursive: true });
  const hostFile = path.join(hostDir, 'host-smoke.js');
  fs.writeFileSync(hostFile, `'use strict';
const kernel = require('../packages/kernel/index.js');
(async () => {
  const desc = kernel.describeKernel();
  const result = await kernel.runtime.runAgentTask({
    task: { id: 'packaged-smoke', goal: 'hello', tools: [] },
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
  process.stdout.write(JSON.stringify({ kernelName: desc.name, ports: desc.ports.length, runtimeStatus: result.status, output: result.output }) + '\\n');
})().catch((error) => { process.stderr.write(String(error && error.stack ? error.stack : error) + '\\n'); process.exit(1); });
`);
  const run = spawnSync(process.execPath, [hostFile], { cwd: tmp, encoding: 'utf8', timeout: 30000 });
  if (run.status !== 0) throw new Error(run.stderr || run.stdout || 'host smoke failed');
  const parsed = JSON.parse(String(run.stdout || '').trim().split('\n').slice(-1)[0]);
  const countFiles = (dir) => {
    let count = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) count += countFiles(full);
      else count += 1;
    }
    return count;
  };
  const filesCopied = countFiles(path.join(packagesDir, 'kernel')) + countFiles(path.join(packagesDir, 'std'));
  result = {
    ok: parsed.kernelName === '@petri/kernel' && parsed.runtimeStatus === 'completed' && parsed.output === 'packaged-ok' && filesCopied >= 70,
    filesCopied,
    kernelName: parsed.kernelName,
    ports: parsed.ports,
    runtimeStatus: parsed.runtimeStatus,
    output: parsed.output,
  };
} catch (error) {
  result = { ok: false, error: error instanceof Error ? error.message : String(error) };
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
if (jsonMode) process.stdout.write(`${JSON.stringify(result)}\n`);
else if (result.ok) console.log(`[kernel-packaged-layout] PASS（copied ${result.filesCopied} files, ${result.kernelName}, runtime=${result.runtimeStatus}）`);
else {
  console.error(`[kernel-packaged-layout] FAIL: ${result.error || JSON.stringify(result)}`);
  process.exitCode = 1;
}
if (!result.ok) process.exitCode = 1;
