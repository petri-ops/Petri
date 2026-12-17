#!/usr/bin/env node
/**
 * SELF-EVOLVE-RUNTIME S1 — 运行时槽构建 CLI。
 *
 * 用法：
 *   node scripts/runtime-build-slot.mjs --version 0.0.8 --runtime-root <storeRoot> [--out <feedOutDir>]
 *     [--source-root <repoRoot>] [--channel local] [--commit <7hex>] [--min-shell-version 0.0.7]
 *     [--feed-base-url http://127.0.0.1:PORT]
 *
 * 行为：
 *   - 给 --runtime-root 时：从源码树构建槽并 stageSlot + markVerified（含 deps 树装配）；
 *   - 给 --out 时：产出 feed 包（runtime.manifest.json / runtime.tar.gz / feed.json）；
 *   - 输出单行 JSON 摘要；失败 exit 1。
 */
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const builder = require('../src/main/runtime-slot-builder.js');

function parseArgs(argv) {
  const args = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv.at(i) || '';
    if (!key.startsWith('--')) continue;
    const name = key.slice(2);
    const next = argv.at(i + 1);
    if (!next || next.startsWith('--')) {
      args.set(name, true);
    } else {
      args.set(name, next);
      i += 1;
    }
  }
  return args;
}

function defaultCommit() {
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return '0000000';
  }
}

const args = parseArgs(process.argv.slice(2));
const version = args.get('version');
if (!version || version === true) {
  process.stderr.write('runtime-build-slot: --version is required\n');
  process.exit(2);
}
const sourceRoot = typeof args.get('source-root') === 'string' ? path.resolve(args.get('source-root')) : ROOT;
const runtimeRoot = typeof args.get('runtime-root') === 'string' ? path.resolve(args.get('runtime-root')) : null;
const outDir = typeof args.get('out') === 'string' ? path.resolve(args.get('out')) : null;
if (!runtimeRoot && !outDir) {
  process.stderr.write('runtime-build-slot: --runtime-root or --out is required\n');
  process.exit(2);
}
const common = {
  sourceRoot,
  version,
  channel: typeof args.get('channel') === 'string' ? args.get('channel') : 'local',
  commit: typeof args.get('commit') === 'string' ? args.get('commit') : defaultCommit(),
  minShellVersion: typeof args.get('min-shell-version') === 'string' ? args.get('min-shell-version') : undefined,
};

const result = { ok: true };
if (runtimeRoot) {
  const built = builder.buildSlot({ ...common, runtimeRoot });
  result.slot = built;
  if (!built.ok) result.ok = false;
}
if (outDir) {
  const packaged = builder.packageSlotFeed({
    ...common,
    outDir,
    feedBaseUrl: typeof args.get('feed-base-url') === 'string' ? args.get('feed-base-url') : '',
  });
  result.feedPackage = packaged;
  if (!packaged.ok) result.ok = false;
}
process.stdout.write(`${JSON.stringify(result)}\n`);
if (!result.ok) process.exit(1);
