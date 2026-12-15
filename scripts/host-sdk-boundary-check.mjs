#!/usr/bin/env node
/**
 * scripts/host-sdk-boundary-check.mjs — Host SDK 边界门禁（H1/H2/H3/H4）。
 * 扫描 core/packages/host-protocol、host-run-state、host-policy、host-tools、host-runtime、host-sdk（含第二宿主示例）：
 * - 仅允许 Node 内置、包内相对 require、std，以及明确白名单的共享纯原语
 *   （host-protocol -> kernel-sdk-ts/protocol.js；host-policy/host-tools/host-runtime -> kernel/lib/{canonical-json,redaction}.js）；
 * - 禁止 @petri/kernel 运行时 / petri-server / shared-backend / express / electron / DB / PETRI_* env；
 * - process.env 仅允许出现在 host-tools/lib/node-adapters.js（受控白名单 sanitizeEnv 实现）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST_PACKAGES = [
  {
    rel: 'core/packages/host-protocol',
    allowedFiles: ['core/packages/kernel-sdk-ts/protocol.js'],
    allowProcessEnv: [],
  },
  {
    rel: 'core/packages/host-run-state',
    allowedFiles: [],
    allowProcessEnv: [],
  },
  {
    rel: 'core/packages/host-policy',
    allowedFiles: ['core/packages/kernel/lib/canonical-json.js', 'core/packages/kernel/lib/redaction.js'],
    allowProcessEnv: [],
  },
  {
    rel: 'core/packages/host-tools',
    allowedFiles: ['core/packages/kernel/lib/canonical-json.js', 'core/packages/kernel/lib/redaction.js'],
    allowProcessEnv: ['core/packages/host-tools/lib/node-adapters.js'],
  },
  {
    rel: 'core/packages/host-runtime',
    allowedFiles: ['core/packages/kernel/lib/canonical-json.js', 'core/packages/kernel/lib/redaction.js'],
    allowProcessEnv: [],
  },
  {
    rel: 'core/packages/host-sdk',
    allowedFiles: [
      'core/packages/host-protocol/index.js',
      'core/packages/host-tools/index.js',
      'core/packages/host-policy/index.js',
      'core/packages/host-runtime/index.js',
      'core/packages/host-run-state/index.js',
    ],
    allowProcessEnv: [],
  },
];
const BUILTIN_ALLOW = new Set([
  'crypto', 'path', 'fs', 'fs/promises', 'os', 'util', 'events', 'stream', 'buffer', 'url', 'http', 'https', 'zlib', 'net', 'tls',
  'assert', 'string_decoder', 'timers', 'child_process', 'sqlite',
  'node:crypto', 'node:path', 'node:fs', 'node:fs/promises', 'node:os', 'node:util', 'node:events', 'node:stream', 'node:buffer',
  'node:url', 'node:http', 'node:https', 'node:zlib', 'node:net', 'node:tls', 'node:assert', 'node:string_decoder',
  'node:timers', 'node:child_process', 'node:sqlite',
]);
const FORBIDDEN_TOKENS = [
  { name: 'process.env', re: /\bprocess\.env\b/, allowFileException: true },
  { name: 'PETRI_* env', re: /\bPETRI_[A-Z0-9_]+\b/ },
  { name: 'getDatabase', re: /\bgetDatabase\s*\(/ },
  { name: 'express', re: /\brequire\s*\(\s*['"]express['"]\s*\)/ },
  { name: 'electron', re: /\brequire\s*\(\s*['"]electron['"]\s*\)/ },
  { name: 'better-sqlite3', re: /\brequire\s*\(\s*['"]better-sqlite3['"]\s*\)/ },
  { name: 'petri-server', re: /\brequire\s*\(\s*['"][^'"]*petri-server[^'"]*['"]\s*\)/ },
  { name: 'shared-backend', re: /\brequire\s*\(\s*['"][^'"]*shared-backend[^'"]*['"]\s*\)/ },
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

export function scanHostSdkBoundary(rootDir = ROOT) {
  const violations = [];
  let filesScanned = 0;
  const stdRoot = path.join(rootDir, 'core/packages/std');
  for (const pkg of HOST_PACKAGES) {
    const scanRoot = path.join(rootDir, pkg.rel);
    const allowedFiles = (pkg.allowedFiles || []).map((rel) => path.join(rootDir, rel));
    for (const file of walkJs(scanRoot)) {
      filesScanned += 1;
      const rel = path.relative(rootDir, file).split(path.sep).join('/');
      const raw = fs.readFileSync(file, 'utf8');
      const reqRe = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
      let match;
      while ((match = reqRe.exec(raw)) !== null) {
        const spec = match[1];
        if (spec.startsWith('.')) {
          const resolved = resolveRelative(file, spec);
          const allowed = isInside(resolved, scanRoot)
            || isInside(resolved, stdRoot)
            || allowedFiles.some((allowedFile) => resolved === allowedFile);
          if (!allowed) violations.push(`${rel}: forbidden relative require ${spec}`);
        } else if (!BUILTIN_ALLOW.has(spec)) {
          violations.push(`${rel}: forbidden require ${spec}`);
        }
      }
      for (const token of FORBIDDEN_TOKENS) {
        if (token.allowFileException && (pkg.allowProcessEnv || []).includes(rel)) continue;
        if (token.re.test(raw)) violations.push(`${rel}: forbidden token ${token.name}`);
      }
    }
  }
  return {
    root: HOST_PACKAGES.map((pkg) => pkg.rel).join(' + '),
    filesScanned,
    violations: [...new Set(violations)],
    ok: violations.length === 0,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rootArg = process.argv.find((arg) => arg.startsWith('--root='));
  const summary = scanHostSdkBoundary(rootArg ? path.resolve(rootArg.slice('--root='.length)) : ROOT);
  if (process.argv.includes('--json')) console.log(JSON.stringify(summary, null, 2));
  else if (summary.ok) console.log(`[host-sdk-boundary] PASS（${summary.filesScanned} 文件，0 违规）`);
  else {
    console.error(`[host-sdk-boundary] FAIL（${summary.violations.length} 违规）：`);
    for (const v of summary.violations) console.error(`  - ${v}`);
  }
  if (!summary.ok) process.exitCode = 1;
}
