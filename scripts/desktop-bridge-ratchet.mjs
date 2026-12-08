#!/usr/bin/env node
/**
 * W8-12 — 前端绕过 desktopBridge 直读 window.petri* 的存量棘轮。
 * 与 silent-catch-ratchet 同款：按文件冻结存量，新增即红，--write 只减不增。
 * quality:arch（dependency-cruiser）只看 import 图，看不到 contextBridge 全局，故单列文本门。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(ROOT, 'test', 'desktop-bridge-baseline.json');
const SCAN_ROOT = path.join(ROOT, 'frontend', 'src');
const SKIP = new Set(['node_modules', 'dist']);

// 直接全局访问（含 TS cast 形态）；desktopBridge.ts 自身实现与 *.test.* 模拟槽豁免
const DIRECT_RE = /window\.(?:petriDesktop|petri|petriAgentFlags|electronAPI|electron)\b/g;
const CAST_RE = /\(\s*window\s+as[^)]*\)\s*\.\s*(?:petriDesktop|petri)\b/g;

export function countBypasses(text) {
  const src = String(text).split(/\r?\n/).filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');
  return (src.match(DIRECT_RE) || []).length + (src.match(CAST_RE) || []).length;
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name)) out.push(full);
  }
  return out;
}

export function scan() {
  const counts = {};
  for (const file of walk(SCAN_ROOT)) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    if (rel === 'frontend/src/lib/desktopBridge.ts' || rel === 'frontend/src/lib/electron.d.ts') continue;
    const n = countBypasses(fs.readFileSync(file, 'utf8'));
    if (n) counts[rel] = n;
  }
  return counts;
}

const args = process.argv.slice(2);
const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
const counts = scan();

if (args.includes('--write')) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total > baseline.total) {
    console.error(`[desktop-bridge-ratchet] --write 拒绝上调（只减不增）：${baseline.total} → ${total}`);
    process.exit(1);
  }
  baseline.updatedAt = new Date().toISOString().slice(0, 10);
  baseline.total = total;
  baseline.files = counts;
  fs.writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`[desktop-bridge-ratchet] 基线已写入（total=${total}）`);
  process.exit(0);
}

const issues = [];
for (const [file, n] of Object.entries(counts)) {
  const expected = new Map(Object.entries(baseline.files)).get(file) || 0;
  if (n > expected) issues.push(`${file}: ${expected} → ${n}（新增 ${n - expected}）`);
}
for (const [file, n] of Object.entries(baseline.files)) {
  if (!new Set(Object.keys(counts)).has(file) && n > 0) issues.push(`${file}: 基线 ${n} → 0（请 --write 下调）`);
}
if (issues.length) {
  console.error(`[desktop-bridge-ratchet] FAIL:\n  ${issues.join('\n  ')}`);
  process.exit(1);
}
const total = Object.values(counts).reduce((a, b) => a + b, 0);
console.log(`[desktop-bridge-ratchet] PASS（${Object.keys(counts).length} 文件 / ${total} 处存量，棘轮只减不增）`);
