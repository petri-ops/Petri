#!/usr/bin/env node
'use strict';

/**
 * scripts/lib/css-logical-read.mjs — UPG-P0-04 CSS 逻辑读取（只读、零依赖）。
 *
 * 背景：巨型 CSS 拆为 `@import` 桶 + `<name>.parts/part-NN.{css,module.css}` 后，
 * 既有的「按文件读取 / 按文件棘轮」脚本如果直接读桶文件，会漏掉 partial，并把
 * partial 误当成新增文件。本 helper 把「桶 + 按序内联的 family partials」当作一个
 * 逻辑文件（key 仍为原文件路径），使既有 per-file 棘轮与快照口径保持不变。
 *
 * family 约定（与 scripts/css-modules-ratchet.mjs 一致）：
 *   - `<dir>/<name>.parts/part-NN.css`        → 逻辑根 `<dir>/<name>.css`
 *   - `<dir>/<name>.parts/part-NN.module.css` → 逻辑根 `<dir>/<name>.module.css`
 *   - 只有「目标 partial 的 family 根 === 当前被读文件」的相对 @import 才内联；
 *     普通 @import（如 global.css → custom.css）保持原样，避免改变既有分文件计数。
 *
 * 导出：
 *   - familyRootOf(filePath): string | null
 *   - isFamilyPartial(filePath): boolean
 *   - readCssLogical(filePath, { root? }): string
 *   - collectLogicalCssSources({ root?, cssRoot?, keyBase? }): Map<string, string>
 *   - collectLogicalFrontendSources({ root?, srcRoot?, keyBase?, extensions?, excludeTests? }): Map<string, string>
 */
import fs from 'node:fs';
import path from 'node:path';

const IMPORT_RE = /@import\s+(?:url\(\s*)?(['"])([^'"]+)\1\s*\)?\s*;[ \t]*\r?\n?/g;

function toPosix(value) {
  return String(value).split(path.sep).join('/');
}

/**
 * 若 filePath 位于某个 `<name>.parts/` 家族目录，返回其逻辑根路径（同路径风格）；
 * 否则返回 null。对相对路径、绝对路径、posix 路径均适用。
 */
export function familyRootOf(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0) return null;
  const norm = filePath.replaceAll('\\', '/');
  const isModule = norm.endsWith('.module.css');
  const isPlain = !isModule && norm.endsWith('.css');
  if (!isModule && !isPlain) return null;
  const segs = norm.split('/');
  // 从后往前找最近的 `<name>.parts` 路径段（支持 `.parts` 内再嵌套子目录）。
  let partsIndex = -1;
  for (let i = segs.length - 2; i >= 0; i -= 1) {
    // 误报豁免：路径段来自函数入参（内部 `*.parts/` 约定），非外部对象输入。
    // eslint-disable-next-line security/detect-object-injection
    if (/^.+\.parts$/.test(segs[i])) {
      partsIndex = i;
      break;
    }
  }
  if (partsIndex < 0) return null;
  // eslint-disable-next-line security/detect-object-injection -- 同上，索引来自上一步路径段扫描。
  const rootBase = segs[partsIndex].slice(0, -'.parts'.length);
  if (!rootBase) return null;
  const suffix = isModule ? '.module.css' : '.css';
  return [...segs.slice(0, partsIndex), `${rootBase}${suffix}`].join('/');
}

export function isFamilyPartial(filePath) {
  return familyRootOf(filePath) !== null;
}

function resolveFamilyImport(importerAbs, specifier, rootAbsFile) {
  if (typeof specifier !== 'string' || specifier.length === 0) return null;
  if (!specifier.startsWith('.') && !path.isAbsolute(specifier)) return null;
  let targetAbs;
  try {
    targetAbs = path.resolve(path.dirname(importerAbs), specifier);
  } catch {
    return null;
  }
  if (!fs.existsSync(targetAbs) || !fs.statSync(targetAbs).isFile()) return null;
  const rootBaseDir = path.dirname(rootAbsFile);
  const targetRel = toPosix(path.relative(rootBaseDir, targetAbs));
  const targetRootRel = familyRootOf(targetRel);
  if (targetRootRel === null) return null;
  const targetRootAbs = path.resolve(rootBaseDir, targetRootRel);
  if (targetRootAbs !== rootAbsFile) return null;
  return targetAbs;
}

function inlineFamilyImports(absFile, rootAbsFile, visited) {
  const text = fs.readFileSync(absFile, 'utf8');
  return text.replace(IMPORT_RE, (match, _quote, specifier) => {
    const targetAbs = resolveFamilyImport(absFile, specifier, rootAbsFile);
    if (!targetAbs) return match;
    if (visited.has(targetAbs)) return '';
    visited.add(targetAbs);
    return inlineFamilyImports(targetAbs, rootAbsFile, visited);
  });
}

/**
 * 逻辑读取单个 CSS：若为桶文件则按原顺序内联其 family partials；
 * 传入 partial 时自动解析到其 family 根；普通 CSS 原样返回。
 * 非 CSS 文件按原文返回（便于调用方统一 read 工具）。
 */
export function readCssLogical(filePath, { root = process.cwd() } = {}) {
  if (typeof filePath !== 'string' || filePath.length === 0) {
    throw new TypeError('readCssLogical: filePath 必须是非空字符串');
  }
  let abs = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(root, filePath);
  if (!abs.endsWith('.css')) return fs.readFileSync(abs, 'utf8');
  const familyAbs = familyRootOf(toPosix(abs));
  if (familyAbs !== null && fs.existsSync(familyAbs)) abs = path.resolve(familyAbs);
  if (!fs.existsSync(abs)) throw new Error(`readCssLogical: 文件不存在 ${filePath}`);
  const visited = new Set([abs]);
  return inlineFamilyImports(abs, abs, visited);
}

function walkFiles(dir, acc, extensions) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      walkFiles(full, acc, extensions);
      continue;
    }
    if (entry.isFile() && extensions.test(entry.name)) acc.push(full);
  }
  return acc;
}

function keyFor(abs, rootAbs, baseAbs, keyBase) {
  if (keyBase === 'cssRoot' || keyBase === 'srcRoot') return toPosix(path.relative(baseAbs, abs));
  return toPosix(path.relative(rootAbs, abs));
}

/**
 * 收集 `cssRoot` 下的逻辑 CSS 文件映射：family partials 不单独出现，而是按 @import
 * 顺序内联进其逻辑根；普通 CSS（含 global.css → custom.css）保持各自独立条目。
 * 孤儿 partial（根文件不存在）按原文件返回，避免静默丢失。
 */
export function collectLogicalCssSources({
  root = process.cwd(),
  cssRoot = 'frontend/src',
  keyBase = 'root',
} = {}) {
  const rootAbs = path.resolve(root);
  const cssRootAbs = path.resolve(rootAbs, cssRoot);
  const files = walkFiles(cssRootAbs, [], /\.css$/).sort();
  const roots = [];
  const partials = [];
  for (const abs of files) {
    if (familyRootOf(toPosix(abs)) !== null) partials.push(abs);
    else roots.push(abs);
  }
  const out = new Map();
  for (const abs of roots) {
    out.set(keyFor(abs, rootAbs, cssRootAbs, keyBase), readCssLogical(abs, { root: rootAbs }));
  }
  for (const abs of partials) {
    const rootAbsFile = familyRootOf(toPosix(abs));
    if (!rootAbsFile || !fs.existsSync(rootAbsFile)) {
      out.set(keyFor(abs, rootAbs, cssRootAbs, keyBase), fs.readFileSync(abs, 'utf8'));
    }
  }
  return new Map([...out.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * 收集 `srcRoot` 下全部逻辑源文件（CSS 走 family 聚合，非 CSS 原样）。
 * 供 c53 等「全源扫描」脚本复用，避免 partial 被重复计数或另起 key。
 */
export function collectLogicalFrontendSources({
  root = process.cwd(),
  srcRoot = 'frontend/src',
  keyBase = 'srcRoot',
  extensions = /\.(css|ts|tsx|js|jsx)$/,
  excludeTests = true,
} = {}) {
  const rootAbs = path.resolve(root);
  const srcRootAbs = path.resolve(rootAbs, srcRoot);
  const out = new Map();
  const files = walkFiles(srcRootAbs, [], extensions).sort();
  for (const abs of files) {
    if (excludeTests && /\.(test|spec)\.(ts|tsx|js|jsx)$/.test(path.basename(abs))) continue;
    const rel = toPosix(path.relative(rootAbs, abs));
    const key = keyFor(abs, rootAbs, srcRootAbs, keyBase);
    if (rel.endsWith('.css')) {
      if (familyRootOf(rel) !== null) continue;
      out.set(key, readCssLogical(abs, { root: rootAbs }));
      continue;
    }
    out.set(key, fs.readFileSync(abs, 'utf8'));
  }
  return new Map([...out.entries()].sort(([a], [b]) => a.localeCompare(b)));
}
