#!/usr/bin/env node
/**
 * W8-11 — 后端关键模块 checkJs 错误数棘轮：从 db / agent-task-store 起，
 * 冻结存量错误数，新增即红，修复后 --write 下调（只减不增）。
 * 与 silent-catch-ratchet / desktop-bridge-ratchet 同款纪律。
 *
 * FORMAT-RHYTHM-REMEDIATION-2026-12-19 S-04 扩面与口径留因：
 *  - 计数 = TARGETS 导入闭包内**本仓文件**的错误。排除 vendor/ 兄弟仓代码：不在本仓修复面，
 *    且随 pin 变动，计入会把兄弟仓变更变成本仓红（原口径含闭包内全部文件）。
 *  - 扩面：`--write --expand "<留因>"` 才允许上调，且仅限 TARGETS 新增模块；既有模块闭包的
 *    错误数不得借扩面上涨。每次扩面写入 baseline.expansions（日期/新增模块/留因/读数）。
 *
 * 用法：node scripts/checkjs-ratchet.mjs                          校验（只减不增）
 *       node scripts/checkjs-ratchet.mjs --write                  下调基线
 *       node scripts/checkjs-ratchet.mjs --write --expand "<留因>"  新增模块入册
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(ROOT, 'test', 'checkjs-baseline.json');
const TARGETS = [
  'server/db.js',
  'server/agent-task-store.js',
  'server/db/connection.js',
  'server/config.js',
  'server/bootstrap.js',
  'server/server.js',
  'server/mcp/registry.js',
  'server/agent-runner.js',
  'server/loop-orchestrator.js',
];
const ABOUT = 'W8-11 后端关键模块 checkJs 错误数棘轮：TARGETS 导入闭包内本仓文件的错误合计；存量冻结、新增即红、修复后 --write 下调；新增模块入册须 --write --expand "<留因>"。';
const COUNTING = 'own-repo files in TARGETS import closure (vendor/ excluded)';
const NOT_OWN = /^(?:host|vendor)\//; // VENDOR-LAYOUT：外部 SDK 挂载点归位 vendor/，兄弟仓代码仍不计入本仓棘轮
const ERROR_LINE = /^([^\s(]+)\(\d+,\d+\): error TS\d+:/;

/** tsc 输出 → { total, files }：只计本仓文件。 */
export function collectErrors(output) {
  const counts = new Map();
  for (const line of String(output || '').split(/\r?\n/)) {
    const m = ERROR_LINE.exec(line);
    if (!m || NOT_OWN.test(m[1])) continue;
    counts.set(m[1], (counts.get(m[1]) || 0) + 1);
  }
  return { total: [...counts.values()].reduce((a, b) => a + b, 0), files: Object.fromEntries(counts) };
}

/** 写入决策（纯函数）：下调恒可；上调仅限「新增模块 + 留因 + 既有模块闭包未涨」。 */
export function decideWrite({ baseline, current, previousTargetsCurrent, targets, reason }) {
  const prevTargets = Array.isArray(baseline.targets) && baseline.targets.length ? baseline.targets : targets;
  const added = targets.filter((t) => !prevTargets.includes(t));
  if (current.total > baseline.total) {
    if (!reason) {
      return { ok: false, error: `--write 拒绝上调：${baseline.total} → ${current.total}（新增模块入册须 --write --expand "<留因>"）` };
    }
    if (!added.length) {
      return { ok: false, error: `--expand 拒绝：TARGETS 无新增模块却上涨 ${baseline.total} → ${current.total}` };
    }
    if (previousTargetsCurrent.total > baseline.total) {
      return { ok: false, error: `--expand 拒绝：既有模块闭包错误 ${baseline.total} → ${previousTargetsCurrent.total} 上涨，扩面不豁免` };
    }
  }
  return { ok: true, added };
}

function runTsc(targets) {
  try {
    execFileSync(process.execPath, [
      path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'),
      '--noEmit', '--allowJs', '--checkJs', '--target', 'es2020',
      '--moduleResolution', 'node', '--skipLibCheck', ...targets,
    ], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });
    return '';
  } catch (e) {
    if (e.code === 'ENOENT') {
      console.error('[checkjs-ratchet] tsc 不可执行——fail-closed，不能当作 0 错误');
      process.exit(2);
    }
    return String(e.stdout || '');
  }
}

function main() {
  const args = process.argv.slice(2);
  const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
  const current = collectErrors(runTsc(TARGETS));

  if (args.includes('--write')) {
    const expandIdx = args.indexOf('--expand');
    const reason = expandIdx >= 0 ? String(args[expandIdx + 1] || '').trim() : '';
    const prevTargets = Array.isArray(baseline.targets) && baseline.targets.length ? baseline.targets : TARGETS;
    const expanding = Boolean(reason) && current.total > baseline.total && TARGETS.some((t) => !prevTargets.includes(t));
    const previousTargetsCurrent = expanding ? collectErrors(runTsc(prevTargets)) : current;
    const decision = decideWrite({ baseline, current, previousTargetsCurrent, targets: TARGETS, reason });
    if (!decision.ok) {
      console.error(`[checkjs-ratchet] ${decision.error}`);
      process.exit(1);
    }
    const today = new Date().toISOString().slice(0, 10);
    const next = {
      _about: ABOUT,
      schemaVersion: 2,
      counting: COUNTING,
      updatedAt: today,
      total: current.total,
      targets: TARGETS,
      files: current.files,
      expansions: baseline.expansions || [],
    };
    if (decision.added.length && current.total > baseline.total) {
      next.expansions.push({ date: today, added: decision.added, from: baseline.total, to: current.total, reason });
    }
    fs.writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`[checkjs-ratchet] 基线已写入（total=${current.total}，${Object.keys(current.files).length} 文件${decision.added.length ? `；扩面入册 ${decision.added.length} 模块` : ''}）`);
    return;
  }
  if (current.total > baseline.total) {
    console.error(`[checkjs-ratchet] FAIL：checkJs 错误 ${baseline.total} → ${current.total}（新增 ${current.total - baseline.total}）`);
    process.exit(1);
  }
  console.log(`[checkjs-ratchet] PASS（${current.total}/${baseline.total} 存量错误，只减不增）`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
