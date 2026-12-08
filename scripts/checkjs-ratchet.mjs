#!/usr/bin/env node
/**
 * W8-11 — 后端关键模块 checkJs 错误数棘轮：从 db / agent-task-store 起，
 * 冻结存量错误数，新增即红，修复后 --write 下调（只减不增）。
 * 与 silent-catch-ratchet / desktop-bridge-ratchet 同款纪律。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(ROOT, 'test', 'checkjs-baseline.json');
const TARGETS = ['core/petri-server/db.js', 'core/petri-server/agent-task-store.js'];

const args = process.argv.slice(2);
const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));

function countErrors() {
  try {
    execFileSync(process.execPath, [
      path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'),
      '--noEmit', '--allowJs', '--checkJs', '--target', 'es2020',
      '--moduleResolution', 'node', '--skipLibCheck', ...TARGETS,
    ], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });
    return 0;
  } catch (e) {
    if (e.code === 'ENOENT') {
      console.error('[checkjs-ratchet] tsc 不可执行——fail-closed，不能当作 0 错误');
      process.exit(2);
    }
    return String(e.stdout || '').split(/\r?\n/).filter((l) => /error TS\d+:/.test(l)).length;
  }
}

const current = countErrors();
if (args.includes('--write')) {
  if (current > baseline.total) {
    console.error(`[checkjs-ratchet] --write 拒绝上调：${baseline.total} → ${current}`);
    process.exit(1);
  }
  baseline.updatedAt = new Date().toISOString().slice(0, 10);
  baseline.total = current;
  baseline.targets = TARGETS;
  fs.writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`[checkjs-ratchet] 基线已写入（total=${current}）`);
  process.exit(0);
}
if (current > baseline.total) {
  console.error(`[checkjs-ratchet] FAIL：checkJs 错误 ${baseline.total} → ${current}（新增 ${current - baseline.total}）`);
  process.exit(1);
}
console.log(`[checkjs-ratchet] PASS（${current}/${baseline.total} 存量错误，只减不增）`);
