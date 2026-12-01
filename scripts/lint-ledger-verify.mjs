#!/usr/bin/env node
/**
 * scripts/lint-ledger-verify.mjs — L0-6（蓝图 L-40/L-88）：lint 台账机械可信 + warnings 分域只减。
 *
 * 两件事：
 *   ① eslint-suppressions.json 必须是 eslint 输出的机械投影——用「空抑制表」跑一次
 *      `eslint . --format json`，逐 file/rule 比对抑制账本 count 与实际违规数：
 *        actual > ledger → 手改 count 或新增违规未走 --suppress-all（必红）；
 *        actual < ledger → 债务已收缩，跑 `npx eslint . --prune-suppressions` 收敛（必红直到收敛）；
 *        实际有违规而账本无条目 → 未登记违规（必红，修根因或 --suppress-all 入账）。
 *      从此「锁的是代码不是账本」：台账只能由 eslint 生成/修剪，裸改即红。
 *   ② warnings 分域只减棘轮——production/test/scripts 三域 warning 计数写入
 *      test/lint-warnings-baseline.json，新增（任一域上涨）即红；下降提示 --update 下调。
 *
 * 用法：node scripts/lint-ledger-verify.mjs [--update]
 *   --update  重打 warnings 基线（只写基线文件，不改抑制台账——台账只归 eslint 管）。
 * 退出码：0 PASS / 1 FAIL（含基线缺席 fail-closed）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEDGER = path.join(ROOT, 'eslint-suppressions.json');
const WARN_BASELINE = path.join(ROOT, 'test', 'lint-warnings-baseline.json');
const UPDATE = process.argv.includes('--update');

const domainOf = (file) => {
  if (/\.test\.|\/test\/|^test\//.test(file)) return 'test';
  if (/^scripts\/|^frontend\/scripts\//.test(file)) return 'scripts';
  return 'production';
};

/** 纯函数：抑制台账 == 实际违规（双向相等=机械投影）。供 CLI 与负测契约共用。 */
export function compareLedger(ledger, errorsByFileRule) {
  const issues = [];
  const ledgerFiles = Object.keys(ledger).length;
  let ledgerCount = 0;
  let matchCount = 0;
  for (const [file, byRule] of Object.entries(ledger)) {
    for (const [rule, spec] of Object.entries(byRule)) {
      const expected = Number(spec?.count);
      ledgerCount += 1;
      if (!Number.isFinite(expected)) { issues.push(`台账条目缺 count：${file} :: ${rule}`); continue; }
      const actual = errorsByFileRule.get(file)?.get(rule) || 0;
      if (actual > expected) {
        issues.push(`${file} :: ${rule} 实际 ${actual} > 账本 ${expected}（手改 count 或新增违规未走 --suppress-all——新增违规必红）`);
      } else if (actual < expected) {
        issues.push(`${file} :: ${rule} 实际 ${actual} < 账本 ${expected}（债务已收缩——跑 npx eslint . --prune-suppressions 收敛台账后复跑）`);
      } else {
        matchCount += 1;
      }
    }
  }
  for (const [file, byRule] of errorsByFileRule) {
    for (const [rule, actual] of byRule) {
      const ledgerCountFor = ledger[file]?.[rule]?.count || 0;
      if (!ledgerCountFor) issues.push(`${file} :: ${rule} 实际 ${actual} 处违规未入抑制台账（修根因，或 npx eslint . --suppress-all 入账留痕）`);
    }
  }
  return { issues, ledgerFiles, ledgerCount, matchCount };
}

/** 纯函数：warnings 分域只减棘轮（L-88）。返回 issues 与下降提示。 */
export function compareWarnDomains(current, baseline) {
  const issues = [];
  const improvements = [];
  if (!baseline) {
    issues.push('warnings 分域基线缺席（fail-closed——带 --update 首打基线）');
    return { issues, improvements };
  }
  for (const d of ['production', 'test', 'scripts']) {
    const base = Number(baseline.domains?.[d]);
    if (!Number.isFinite(base)) { issues.push(`warnings 基线缺域 ${d}`); continue; }
    if (current[d] > base) issues.push(`warnings ${d} 域 ${current[d]} > 基线 ${base}（新增 warning 即红——L-88 分域只减）`);
    else if (current[d] < base) improvements.push(`warnings ${d} 域下降 ${base} → ${current[d]}（--update 可下调基线）`);
  }
  return { issues, improvements };
}

/**
 * BLOCK-468 / S4：--update 的纯函数决策（修旧 `if (!baseline && UPDATE)` 死代码路径）。
 *
 * 三场景（棘轮语义不放宽，与 compareWarnDomains 只减判据同源）：
 *   - baseline 缺席 → action='create'，写当前全域（首打，旧能力保留）；
 *   - 任一域 current > baseline → action='reject'、ok=false、issues 逐域列红（拒绝上调，不放宽）；
 *   - 全域 current ≤ baseline → action='update'、domains=min(current,baseline)（真正下调；持平幂等）。
 * 不写盘、不依赖时间；main 的 --update 分支据此决策，基线语义一字未放宽。
 */
export function planWarnBaselineUpdate(current, baseline) {
  // own-enumerable 查找（BLOCK-456 先例）：键来自冻结三域常量，零 object-injection 告警。
  const ownGet = (obj, key) => Object.entries(obj).find(([k]) => k === key)?.[1];
  if (!baseline) {
    return { action: 'create', ok: true, domains: { ...current }, total: Object.values(current).reduce((a, b) => a + b, 0), issues: [] };
  }
  const issues = [];
  for (const d of ['production', 'test', 'scripts']) {
    const base = Number(ownGet(baseline.domains ?? {}, d));
    if (!Number.isFinite(base)) { issues.push(`warnings 基线缺域 ${d}`); continue; }
    const cur = Number(ownGet(current, d));
    if (cur > base) issues.push(`warnings ${d} 域 ${cur} > 基线 ${base}（--update 拒绝上调——L-88 分域只减不放宽）`);
  }
  if (issues.length) return { action: 'reject', ok: false, domains: null, total: null, issues };
  const domains = Object.fromEntries(['production', 'test', 'scripts'].map((d) => [
    d, Math.min(Number(ownGet(current, d)), Number(ownGet(baseline.domains, d))),
  ]));
  const total = Object.values(domains).reduce((a, b) => a + b, 0);
  return { action: 'update', ok: true, domains, total, issues: [] };
}

function runEslintUnsuppressed() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'block404-lint-'));
  const emptySuppressions = path.join(tmpDir, 'empty-suppressions.json');
  fs.writeFileSync(emptySuppressions, '{}');
  try {
    const eslintBin = path.join(ROOT, 'node_modules', 'eslint', 'bin', 'eslint.js');
    // 自定义计数 formatter（内建 json 会带全文件 source，实测 11MB+ 直接爆内存/管道）
    const fmt = path.join(ROOT, 'scripts', 'lib', 'eslint-counts-formatter.cjs');
    // item97/Wave_0A：必须用独立缓存目录。eslint 缓存 key 不含 suppressions-location，
    // 与 quality:lint 共用 node_modules/.cache/petri-eslint/.eslintcache 会读到「带抑制表」
    // 的结果，使空抑制表的逐条计数失真（假绿/假红）。隔离后本门缓存只对应空抑制表语义。
    const ledgerCache = path.join(ROOT, 'node_modules', '.cache', 'petri-eslint-ledger', '.eslintcache');
    let out;
    try {
      out = execFileSync(process.execPath, [eslintBin, '.', '--format', fmt,
        '--cache', '--cache-location', ledgerCache, '--cache-strategy', 'content',
        '--suppressions-location', emptySuppressions], {
        cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 900000,
      });
    } catch (e) {
      // 抑制表为空时存在违规 = eslint exit 1 是**预期**路径；stdout 仍带完整计数。
      // exit 2 = 配置/执行层真错误，照抛（fail-closed）。
      if (e.status === 1 && e.stdout) out = String(e.stdout);
      else throw e;
    }
    return JSON.parse(out);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function main() {
  const report = runEslintUnsuppressed();
  const errorsByFileRule = new Map();
  const warnByDomain = { production: 0, test: 0, scripts: 0 };
  let errorTotal = 0;
  let warnTotal = 0;
  // formatter 输出：{ "<abs>": { errors, warnings, rules: {ruleId: n} } }
  for (const [abs, counts] of Object.entries(report || {})) {
    const rel = path.relative(ROOT, abs).replaceAll('\\', '/');
    errorTotal += Number(counts.errors) || 0;
    warnTotal += Number(counts.warnings) || 0;
    warnByDomain[domainOf(rel)] += Number(counts.warnings) || 0;
    const byRule = new Map(Object.entries(counts.rules || {}));
    if (byRule.size) errorsByFileRule.set(rel, byRule);
  }

  const issues = [];
  // ① 抑制台账 == 实际违规（机械投影）
  let ledger;
  try {
    ledger = JSON.parse(fs.readFileSync(LEDGER, 'utf8'));
  } catch (e) {
    console.error(`[lint:ledger] 抑制台账不可读：${e.message}`);
    process.exit(1);
  }
  const ledgerCheck = compareLedger(ledger, errorsByFileRule);
  issues.push(...ledgerCheck.issues);

  // ② warnings 分域只减棘轮（L-88）
  let baseline = null;
  try {
    baseline = JSON.parse(fs.readFileSync(WARN_BASELINE, 'utf8'));
  } catch { /* 首次运行缺基线 */ }
  if (UPDATE) {
    // BLOCK-468 / S4：基线在场也可 --update 下调（旧 `!baseline && UPDATE` 是死代码）；
    // 纯函数拒上调，棘轮语义与 compareWarnDomains 同源、一字未放宽。
    const plan = planWarnBaselineUpdate(warnByDomain, baseline);
    if (plan.ok) {
      const fresh = {
        schemaVersion: 1,
        kind: 'lint-warnings-domain-baseline',
        domains: plan.domains,
        total: plan.total,
        generatedAt: new Date().toISOString(),
        note: 'L0-6（L-88）warnings 分域只减棘轮基线；只许 --update 下调，任一域上涨即红',
      };
      fs.writeFileSync(WARN_BASELINE, JSON.stringify(fresh, null, 2) + '\n');
      console.log(`[lint:ledger] warnings 基线已 ${plan.action}（production=${plan.domains.production} test=${plan.domains.test} scripts=${plan.domains.scripts} total=${plan.total}）`);
    } else {
      issues.push(...plan.issues);
    }
  } else {
    const warnCheck = compareWarnDomains(warnByDomain, baseline);
    issues.push(...warnCheck.issues);
    for (const i of warnCheck.improvements) console.log(`[lint:ledger] ${i}`);
  }

  console.log(`[lint:ledger] 实际违规 ${errorTotal} 处 / 台账 ${ledgerCheck.ledgerFiles} 文件 ${ledgerCheck.ledgerCount} 条（逐条相等 ${ledgerCheck.matchCount}）；warnings ${warnTotal}（P${warnByDomain.production}/T${warnByDomain.test}/S${warnByDomain.scripts}）`);
  if (issues.length) {
    console.error(`[lint:ledger] FAIL（${issues.length} 项）`);
    for (const i of issues.slice(0, 30)) console.error(`  ✖ ${i}`);
    if (issues.length > 30) console.error(`  …另外 ${issues.length - 30} 项`);
    process.exitCode = 1;
  } else {
    console.log('[lint:ledger] PASS（台账=eslint 机械投影；warnings 分域未上涨）');
  }
}

main();
