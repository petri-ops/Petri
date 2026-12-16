#!/usr/bin/env node
/**
 * scripts/kernel-adapters-boundary-check.mjs — KERNEL-SDK-S6 adapter 层边界门禁。
 * 扫描 host/packages/kernel-adapters/**：允许 node 内置（含 http/https 网络 adapter）与
 * host/packages/{kernel,std,shared-config}（纯共享包）；禁止直连 petri-server/shared-backend/
 * express/electron/better-sqlite3（宿主依赖必须由工厂注入）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const rootArg = (args.find((a) => a.startsWith('--root=')) || '').slice('--root='.length);
const scanRoot = rootArg ? path.resolve(ROOT, rootArg) : path.join(ROOT, 'host/packages/kernel-adapters');
const jsonMode = args.includes('--json');

const BUILTIN_ALLOW = new Set([
  'crypto', 'path', 'fs', 'os', 'util', 'events', 'stream', 'buffer', 'url', 'http', 'https', 'zlib', 'net', 'tls', 'assert',
  'node:crypto', 'node:path', 'node:fs', 'node:os', 'node:util', 'node:events', 'node:stream', 'node:buffer', 'node:url', 'node:http', 'node:https', 'node:zlib', 'node:net', 'node:tls', 'node:assert',
]);
const ALLOWED_ROOTS = [
  scanRoot,
  path.join(ROOT, 'host/packages/kernel'),
  path.join(ROOT, 'host/packages/std'),
  path.join(ROOT, 'host/packages/shared-config'),
];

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
  for (const candidate of [base, `${base}.js`, `${base}.cjs`, `${base}.mjs`, path.join(base, 'index.js')]) {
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
  let filesScanned = 0;
  for (const file of files) {
    filesScanned += 1;
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    const raw = fs.readFileSync(file, 'utf8');
    const reqRe = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    let match;
    while ((match = reqRe.exec(raw)) !== null) {
      const spec = match[1];
      if (spec.startsWith('.')) {
        const resolved = resolveRelative(file, spec);
        const allowed = ALLOWED_ROOTS.some((root) => isInside(resolved, root));
        if (!allowed) violations.push(`${rel}: forbidden relative require ${spec}`);
      } else if (!BUILTIN_ALLOW.has(spec)) {
        violations.push(`${rel}: forbidden require ${spec}`);
      }
    }
  }
  return { root: path.relative(ROOT, scanRoot).split(path.sep).join('/') || scanRoot, filesScanned, violations: [...new Set(violations)], ok: violations.length === 0 };
}

const summary = scan();
if (jsonMode) console.log(JSON.stringify(summary, null, 2));
else if (summary.ok) console.log(`[kernel-adapters-boundary] PASS（${summary.filesScanned} 文件，0 违规）`);
else {
  console.error(`[kernel-adapters-boundary] FAIL（${summary.violations.length} 违规）：`);
  for (const v of summary.violations) console.error(`  - ${v}`);
}
process.exit(summary.ok ? 0 : 1);
