#!/usr/bin/env node
/**
 * W9-07 — 构建产物体积只读报告（report-only）：
 * 统计 frontend/dist 的 JS/CSS/图片总量，列出 >100KB 的资产，不构建、不修改。
 * 与 bundle-size-baseline.mjs（JS 阻塞门）互补，不改变任何门禁退出码。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'frontend', 'dist', 'assets');

if (!fs.existsSync(DIST)) {
  console.log('[w9-assets] frontend/dist/assets 不存在（需先构建）；report-only，跳过。');
  process.exit(0);
}

const groups = { js: [], css: [], image: [] };
for (const e of fs.readdirSync(DIST, { withFileTypes: true })) {
  if (!e.isFile()) continue;
  const size = fs.statSync(path.join(DIST, e.name)).size;
  if (/\.js$/.test(e.name)) groups.js.push([e.name, size]);
  else if (/\.css$/.test(e.name)) groups.css.push([e.name, size]);
  else if (/\.(png|jpg|webp|svg)$/.test(e.name)) groups.image.push([e.name, size]);
}
const fmt = (b) => `${(b / 1024).toFixed(0)}KB`;
for (const [kind, list] of Object.entries(groups)) {
  const total = list.reduce((a, [, n]) => a + n, 0);
  const big = list.filter(([, n]) => n > 100 * 1024).sort((a, b) => b[1] - a[1]);
  console.log(`[w9-assets] ${kind}: ${list.length} 个 / ${fmt(total)}${big.length ? `；>100KB: ${big.slice(0, 5).map(([n, s]) => `${n}(${fmt(s)})`).join(', ')}` : ''}`);
}
console.log('[w9-assets] report-only：不构建、不改动资产、不改变门禁退出码。');
