#!/usr/bin/env node
/**
 * scripts/kernel-boundary-gates.mjs — 内核/adapter/host SDK 边界门禁统一入口。
 * 依次运行 kernel-boundary-check、kernel-adapters-boundary-check 与 host-sdk-boundary-check，聚合 JSON/退出码。
 */
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jsonMode = process.argv.includes('--json');

function runCheck(rel) {
  const script = path.join(ROOT, rel);
  const res = spawnSync(process.execPath, [script, '--json'], { cwd: ROOT, encoding: 'utf8' });
  let summary = null;
  try { summary = JSON.parse(String(res.stdout || '').trim()); } catch { summary = null; }
  return {
    ok: res.status === 0 && Boolean(summary) && summary.ok === true && Array.isArray(summary.violations) && summary.violations.length === 0,
    exitCode: res.status,
    summary,
    stderr: String(res.stderr || '').trim(),
  };
}

export function runBoundaryGates() {
  const kernel = runCheck('scripts/kernel-boundary-check.mjs');
  const adapters = runCheck('scripts/kernel-adapters-boundary-check.mjs');
  const host = runCheck('scripts/host-sdk-boundary-check.mjs');
  return {
    ok: kernel.ok && adapters.ok && host.ok,
    kernel,
    adapters,
    host,
    filesScanned: {
      kernel: kernel.summary ? kernel.summary.filesScanned : 0,
      adapters: adapters.summary ? adapters.summary.filesScanned : 0,
      host: host.summary ? host.summary.filesScanned : 0,
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = runBoundaryGates();
  if (jsonMode) console.log(JSON.stringify(result, null, 2));
  else if (result.ok) {
    console.log(`[kernel-boundary-gates] PASS（kernel ${result.filesScanned.kernel} 文件 / adapters ${result.filesScanned.adapters} 文件 / host ${result.filesScanned.host} 文件，0 违规）`);
  } else {
    console.error('[kernel-boundary-gates] FAIL：');
    for (const [name, item] of [['kernel', result.kernel], ['adapters', result.adapters], ['host', result.host]]) {
      if (item.ok) continue;
      for (const v of (item.summary && item.summary.violations) || []) console.error(`  - ${name}: ${v}`);
      if (!item.summary) console.error(`  - ${name}: exit=${item.exitCode} ${item.stderr}`);
    }
  }
  if (!result.ok) process.exitCode = 1;
}
