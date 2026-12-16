#!/usr/bin/env node
/**
 * scripts/kernel-boundary-check.mjs — KERNEL-SDK-S1 零宿主依赖门禁。
 *
 * 扫描 host/packages/kernel/**：仅允许 node 安全内置模块、包内相对 require、纯共享包
 * host/packages/std/**；禁止宿主模块（express/electron/db/routes/...）、process.env、
 * 直连网络（fetch）与宿主凭证/DB 单例。
 *
 * 用法：node scripts/kernel-boundary-check.mjs [--root=<dir>] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const rootArg = (args.find((a) => a.startsWith('--root=')) || '').slice('--root='.length);
const scanRoot = rootArg ? path.resolve(ROOT, rootArg) : path.join(ROOT, 'host/packages/kernel');
const jsonMode = args.includes('--json');

const BUILTIN_ALLOW = new Set([
  'crypto', 'path', 'fs', 'util', 'events', 'stream', 'assert', 'buffer', 'url', 'os',
  'node:crypto', 'node:path', 'node:fs', 'node:util', 'node:events', 'node:stream',
  'node:assert', 'node:buffer', 'node:url', 'node:os',
]);
const ALLOWED_STD_ROOT = path.join(ROOT, 'host/packages/std');
const FORBIDDEN_TOKENS = [
  { name: 'process.env', re: /\bprocess\.env\b/ },
  { name: 'fetch', re: /\bfetch\s*\(/ },
  { name: 'getDatabase', re: /\bgetDatabase\s*\(/ },
  { name: 'express-require', re: /\brequire\s*\(\s*['"]express['"]\s*\)/ },
  { name: 'electron-require', re: /\brequire\s*\(\s*['"]electron['"]\s*\)/ },
];

function stripComments(source) {
  return String(source)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
}

function walkJs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJs(full, out);
    else if (/\.(js|cjs|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(full);
  }
  return out;
}

function resolveRelative(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [base, `${base}.js`, `${base}.cjs`, `${base}.mjs`, path.join(base, 'index.js')];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return base;
}

function isInside(target, base) {
  const rel = path.relative(base, target);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function scan() {
  const files = walkJs(scanRoot);
  const violations = [];
  const inRepoKernel = isInside(scanRoot, path.join(ROOT, 'host/packages'));
  let filesScanned = 0;
  for (const file of files) {
    filesScanned += 1;
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    const raw = fs.readFileSync(file, 'utf8');
    const code = stripComments(raw);
    const reqRe = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    let match;
    while ((match = reqRe.exec(raw)) !== null) {
      const spec = match[1];
      if (spec.startsWith('.')) {
        const resolved = resolveRelative(file, spec);
        const allowed = isInside(resolved, scanRoot) || (inRepoKernel && isInside(resolved, ALLOWED_STD_ROOT));
        if (!allowed) violations.push(`${rel}: forbidden relative require ${spec}`);
      } else if (BUILTIN_ALLOW.has(spec)) {
        continue;
      } else {
        violations.push(`${rel}: forbidden require ${spec}`);
      }
    }
    for (const token of FORBIDDEN_TOKENS) {
      if (token.re.test(code)) violations.push(`${rel}: forbidden token ${token.name}`);
    }
  }
  return { root: path.relative(ROOT, scanRoot).split(path.sep).join('/') || scanRoot, filesScanned, violations: [...new Set(violations)], ok: violations.length === 0 };
}

const summary = scan();
if (jsonMode) {
  console.log(JSON.stringify(summary, null, 2));
} else if (summary.ok) {
  console.log(`[kernel-boundary] PASS（${summary.filesScanned} 文件，0 违规）`);
} else {
  console.error(`[kernel-boundary] FAIL（${summary.violations.length} 违规）：`);
  for (const v of summary.violations) console.error(`  - ${v}`);
}
process.exit(summary.ok ? 0 : 1);
