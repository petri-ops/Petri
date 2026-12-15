#!/usr/bin/env node
/**
 * scripts/host-sdk-boundary-check.mjs — Host SDK 边界门禁（H1）。
 * 扫描 core/packages/host-protocol 与 core/packages/host-run-state：
 * - 仅允许 Node 内置、包内相对 require、共享协议核心 core/packages/kernel-sdk-ts/protocol.js 与 std；
 * - 禁止 @petri/kernel 运行时 / petri-server / shared-backend / express / electron / DB / process.env。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST_PACKAGES = ['core/packages/host-protocol', 'core/packages/host-run-state'];
const BUILTIN_ALLOW = new Set([
  'crypto', 'path', 'fs', 'os', 'util', 'events', 'stream', 'buffer', 'url', 'http', 'https', 'zlib', 'net', 'tls',
  'assert', 'string_decoder', 'timers',
  'node:crypto', 'node:path', 'node:fs', 'node:os', 'node:util', 'node:events', 'node:stream', 'node:buffer',
  'node:url', 'node:http', 'node:https', 'node:zlib', 'node:net', 'node:tls', 'node:assert', 'node:string_decoder',
  'node:timers',
]);
const SHARED_PROTOCOL_CORE = path.join(ROOT, 'core/packages/kernel-sdk-ts/protocol.js');
const STD_ROOT = path.join(ROOT, 'core/packages/std');
const FORBIDDEN_TOKENS = [
  { name: 'process.env', re: /\bprocess\.env\b/ },
  { name: 'getDatabase', re: /\bgetDatabase\s*\(/ },
  { name: 'express', re: /\brequire\s*\(\s*['"]express['"]\s*\)/ },
  { name: 'electron', re: /\brequire\s*\(\s*['"]electron['"]\s*\)/ },
  { name: 'better-sqlite3', re: /\brequire\s*\(\s*['"]better-sqlite3['"]\s*\)/ },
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

export function scanHostSdkBoundary() {
  const violations = [];
  let filesScanned = 0;
  for (const relRoot of HOST_PACKAGES) {
    const scanRoot = path.join(ROOT, relRoot);
    for (const file of walkJs(scanRoot)) {
      filesScanned += 1;
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      const raw = fs.readFileSync(file, 'utf8');
      const reqRe = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
      let match;
      while ((match = reqRe.exec(raw)) !== null) {
        const spec = match[1];
        if (spec.startsWith('.')) {
          const resolved = resolveRelative(file, spec);
          const allowed = isInside(resolved, scanRoot)
            || isInside(resolved, STD_ROOT)
            || (relRoot === 'core/packages/host-protocol' && resolved === SHARED_PROTOCOL_CORE);
          if (!allowed) violations.push(`${rel}: forbidden relative require ${spec}`);
        } else if (!BUILTIN_ALLOW.has(spec)) {
          violations.push(`${rel}: forbidden require ${spec}`);
        }
      }
      for (const token of FORBIDDEN_TOKENS) {
        if (token.re.test(raw)) violations.push(`${rel}: forbidden token ${token.name}`);
      }
    }
  }
  return { root: HOST_PACKAGES.join(' + '), filesScanned, violations: [...new Set(violations)], ok: violations.length === 0 };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const summary = scanHostSdkBoundary();
  if (process.argv.includes('--json')) console.log(JSON.stringify(summary, null, 2));
  else if (summary.ok) console.log(`[host-sdk-boundary] PASS（${summary.filesScanned} 文件，0 违规）`);
  else {
    console.error(`[host-sdk-boundary] FAIL（${summary.violations.length} 违规）：`);
    for (const v of summary.violations) console.error(`  - ${v}`);
  }
  if (!summary.ok) process.exitCode = 1;
}
