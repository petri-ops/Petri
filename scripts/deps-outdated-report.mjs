#!/usr/bin/env node
/**
 * W8-18 — 依赖过时只读报告（report-only，永不改变退出码）：
 * 对三棵依赖树跑 npm outdated；区分 wanted（同 major，安全）与 latest-major（需裁决）。
 * 不升级任何包、不改 lock、不改 package.json。
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TREES = [ROOT, path.join(ROOT, 'frontend'), path.join(ROOT, 'core', 'petri-server')];

function major(v) {
  const s = String(v || '').replace(/^[^0-9]*/, '');
  return Number.parseInt(s.split('.')[0] || '0', 10);
}

for (const dir of TREES) {
  const rel = path.relative(ROOT, dir) || '(root)';
  let data = {};
  try {
    // Windows: npm 是 bash shim，execFileSync 直接 spawn 会 ENOENT；用 shell + 固定命令（无外部输入）。
    const out = execFileSync('npm outdated --json --long', {
      cwd: dir, encoding: 'utf8', shell: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 90_000,
    });
    const start = out.indexOf('{');
    data = JSON.parse(start >= 0 ? out.slice(start) : '{}');
  } catch (e) {
    try {
      const text = String(e.stdout || '');
      const start = text.indexOf('{');
      data = JSON.parse(start >= 0 ? text.slice(start) : '{}');
    } catch { data = {}; }
  }
  const entries = Object.entries(data);
  const safe = entries.filter(([, v]) => major(v.current) === major(v.latest) && v.wanted !== v.current);
  const majors = entries.filter(([, v]) => major(v.current) !== major(v.latest));
  console.log(`[deps-outdated] ${rel}: ${entries.length} 过时 / ${safe.length} 同 major 可安全更新 / ${majors.length} 大版本需裁决`);
  if (majors.length) {
    for (const [name, v] of majors.slice(0, 8)) console.log(`  ${name}: ${v.current} → ${v.latest}`);
    if (majors.length > 8) console.log(`  …另 ${majors.length - 8} 项`);
  }
}
console.log('[deps-outdated] report-only：本脚本不升级任何依赖，大版本按 DEPENDENCY-CHANGE-CHECKLIST 逐项裁决。');
