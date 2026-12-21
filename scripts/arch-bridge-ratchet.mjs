#!/usr/bin/env node
/**
 * W8-03 — 架构门禁动态桥接清单：dependency-cruiser 只看字面 import，看不到
 * require(resolveCore(...)) / require(path.join(PROJECT_ROOT,'petri-server',...))
 * 与 core→src/main/env-coordinator 反向 require。按文件冻结存量，新增即红，
 * --write 只减不增（与 silent-catch / console 棘轮同款）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(ROOT, 'test', 'arch-bridge-baseline.json');
const SKIP = new Set(['node_modules', 'dist', 'build', '.git']);

// 动态 require 到 server（R5 实质违反，字面规则看不见）
const TO_BACKEND = [
  /require\(\s*resolveCore\(\s*['"]server['"]/g,
  // SERVER-PROMOTE：后端提升到项目根后，桥写法从 _resolveResource('host','server') 变为
  // _resolveResource('server', ...)（首段直接是 server），两种形态都计。
  /require\(\s*_resolveResource\(\s*['"]host['"]\s*,\s*['"]server['"]/g,
  /require\(\s*_resolveResource\(\s*['"]server['"]/g,
  /require\(\s*path\.join\([^)]*['"]server['"]/g,
];
// core → src/main/env-coordinator 反向 require（R3 唯一登记桥）
const TO_ENV_COORD = /require\(['"][^'"]*src\/main\/env-coordinator(?:\.js)?['"]\)/g;

export function countBridges(text, rel) {
  let n = 0;
  for (const re of TO_BACKEND) n += (String(text).match(re) || []).length;
  if (rel.startsWith('host/') || rel.startsWith('server/')) n += (String(text).match(TO_ENV_COORD) || []).length;
  return n;
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(js|mjs|cjs)$/.test(e.name)) out.push(full);
  }
  return out;
}

export function scan() {
  const counts = {};
  for (const root of ['src', 'server', 'vendor']) {
    for (const file of walk(path.join(ROOT, root))) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      const n = countBridges(fs.readFileSync(file, 'utf8'), rel);
      if (n) counts[rel] = n;
    }
  }
  return counts;
}

const args = process.argv.slice(2);
const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
const counts = scan();

if (args.includes('--write')) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total > baseline.total) {
    console.error(`[arch-bridge-ratchet] --write 拒绝上调：${baseline.total} → ${total}`);
    process.exit(1);
  }
  baseline.updatedAt = new Date().toISOString().slice(0, 10);
  baseline.total = total;
  baseline.files = counts;
  fs.writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`[arch-bridge-ratchet] 基线已写入（total=${total}）`);
  process.exit(0);
}

const issues = [];
for (const [file, n] of Object.entries(counts)) {
  const expected = new Map(Object.entries(baseline.files)).get(file) || 0;
  if (n > expected) issues.push(`${file}: ${expected} → ${n}`);
}
for (const [file, n] of Object.entries(baseline.files)) {
  if (n > 0 && !new Set(Object.keys(counts)).has(file)) issues.push(`${file}: 基线 ${n} → 0（请 --write 下调）`);
}
if (issues.length) {
  console.error(`[arch-bridge-ratchet] FAIL:\n  ${issues.join('\n  ')}`);
  process.exit(1);
}
console.log(`[arch-bridge-ratchet] PASS（${Object.keys(counts).length} 文件 / ${Object.values(counts).reduce((a, b) => a + b, 0)} 处存量桥接，只减不增）`);
