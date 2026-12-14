#!/usr/bin/env node
/**
 * UPG-P0-02 — docs-touch 提交占比监控（30 天滑动窗口，目标 < 30%）。
 *
 * 口径与 scripts/project-health-metrics.mjs 的 docsTouch 完全一致：
 *   窗口 = [date-30d, date]；命中 = 该提交改动过 docs/ 下任意文件；ratio = docsTouchCommits / totalCommits。
 *
 * 用法：
 *   node scripts/docs-touch-monitor.mjs                     # 写 report + 追加 history 一行
 *   node scripts/docs-touch-monitor.mjs --out <p> --history <p> --no-history
 *   node scripts/docs-touch-monitor.mjs --check            # 防回归：ratio 高于上一条记录即 exit 1
 *
 * 诚实边界：目标 <30% 是趋势目标不是当前硬门——当前占比常高于目标时 status=above_target 且 exit 0；
 * --check 只拦「比上一条记录更高」的回归（下降趋势门）。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DEFAULT_OUT = 'acceptance/upgrade-2026-12-14/docs-touch-report.json';
const DEFAULT_HISTORY = 'acceptance/upgrade-2026-12-14/docs-touch-history.jsonl';

function arg(name, fallback = null) {
  const i = process.argv.indexOf(name);
  if (i === -1) return fallback;
  const next = process.argv[i + 1];
  return next && !next.startsWith('--') ? next : true;
}

function measure(date) {
  const since = new Date(Date.parse(`${date}T00:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10);
  const log = execFileSync('git', ['log', `--since=${since} 00:00:00`, '--format=__COMMIT__%H', '--name-only'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  let totalCommits = 0;
  let docsTouchCommits = 0;
  let touchesDocs = false;
  const flush = () => {
    if (totalCommits > 0 && touchesDocs) docsTouchCommits += 1;
  };
  for (const rawLine of log.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('__COMMIT__')) {
      if (totalCommits > 0) flush();
      totalCommits += 1;
      touchesDocs = false;
    } else if (line.startsWith('docs/')) {
      touchesDocs = true;
    }
  }
  if (totalCommits > 0) flush();
  return {
    windowDays: 30,
    since,
    totalCommits,
    docsTouchCommits,
    ratio: totalCommits > 0 ? Number((docsTouchCommits / totalCommits).toFixed(4)) : null,
  };
}

function readHistory(historyRel) {
  const abs = path.resolve(ROOT, historyRel);
  if (!fs.existsSync(abs)) return { abs, records: [] };
  const records = fs
    .readFileSync(abs, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  return { abs, records };
}

function main() {
  const date = String(arg('--date', process.env.DOCS_TOUCH_DATE || new Date().toISOString().slice(0, 10)));
  const target = Number(arg('--target', 0.3));
  const outRel = String(arg('--out', DEFAULT_OUT));
  const historyRel = String(arg('--history', DEFAULT_HISTORY));
  const outAbs = path.resolve(ROOT, outRel);
  const { abs: historyAbs, records } = readHistory(historyRel);

  const m = measure(date);
  const prev = records.length ? records[records.length - 1] : null;
  const trend = !prev || prev.ratio === null || m.ratio === null
    ? 'none'
    : m.ratio < prev.ratio
      ? 'down'
      : m.ratio > prev.ratio
        ? 'up'
        : 'flat';
  const status = m.ratio !== null && m.ratio < target ? 'meets_target' : 'above_target';
  const report = {
    schemaVersion: 1,
    kind: 'docs-touch-monitor',
    date,
    ...m,
    target,
    status,
    previous: prev ? { date: prev.date, ratio: prev.ratio } : null,
    trend,
  };

  if (process.argv.includes('--check')) {
    if (prev && prev.ratio !== null && m.ratio !== null && m.ratio > prev.ratio) {
      console.error(`docs-touch --check FAIL：ratio ${m.ratio} > 上一条记录 ${prev.ratio}（${prev.date}）——写放大回归`);
      process.exit(1);
    }
    console.log(`docs-touch --check PASS（ratio ${m.ratio}，上一条 ${prev ? prev.ratio : 'n/a'}，target ${target}，${status}）`);
    return;
  }

  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  fs.writeFileSync(outAbs, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  if (!process.argv.includes('--no-history')) {
    fs.mkdirSync(path.dirname(historyAbs), { recursive: true });
    fs.appendFileSync(historyAbs, `${JSON.stringify({ date, ratio: m.ratio, totalCommits: m.totalCommits, docsTouchCommits: m.docsTouchCommits })}\n`);
  }
  console.log(`docs-touch → ${outRel}（ratio ${m.ratio} = ${m.docsTouchCommits}/${m.totalCommits}，target <${target}，${status}，trend ${trend}）`);
}

main();
