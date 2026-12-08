#!/usr/bin/env node
/**
 * W8-07 — core/petri-server/helpers/ 平铺文件棘轮：冻结当前顶层文件数，
 * 新增文件必须进域子目录；既有顶层文件只减不增。
 * 与 silent-catch-ratchet 同款（基线只减不增）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(ROOT, 'test', 'helpers-placement-baseline.json');
const HELPERS = path.join(ROOT, 'core', 'petri-server', 'helpers');

const args = process.argv.slice(2);
const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
const files = fs.readdirSync(HELPERS, { withFileTypes: true })
  .filter((e) => e.isFile() && /\.(js|mjs|cjs)$/.test(e.name))
  .map((e) => e.name).sort();
const current = files.length;

if (args.includes('--write')) {
  if (current > baseline.total) {
    console.error(`[helpers-placement] --write 拒绝上调：${baseline.total} → ${current}`);
    process.exit(1);
  }
  baseline.updatedAt = new Date().toISOString().slice(0, 10);
  baseline.total = current;
  baseline.files = files;
  fs.writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`[helpers-placement] 基线已写入（顶层 ${current} 文件）`);
  process.exit(0);
}

const issues = [];
const known = new Set(baseline.files);
for (const f of files) if (!known.has(f)) issues.push(`新增顶层文件 ${f}（应进域子目录）`);
const now = new Set(files);
for (const f of baseline.files) if (!now.has(f)) issues.push(`基线文件 ${f} 已移走（请 --write 下调）`);
if (issues.length) {
  console.error(`[helpers-placement] FAIL:\n  ${issues.join('\n  ')}`);
  process.exit(1);
}
console.log(`[helpers-placement] PASS（顶层 ${current}/${baseline.total} 文件，只减不增）`);
