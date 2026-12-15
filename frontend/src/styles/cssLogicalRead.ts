/**
 * cssLogicalRead.ts — UPG-P0-04 前端测试侧 CSS 逻辑读取（只读、零依赖）。
 *
 * 与 scripts/lib/css-logical-read.mjs 同口径：把 `@import` 桶 + `<name>.parts/*` 视为
 * 一个逻辑 CSS 文件（key 仍为原路径），供 theme-token-contract 等按文件棘轮/直读测试使用。
 * 约定：`<dir>/<name>.parts/part-NN.css` → `<dir>/<name>.css`；
 *       `<dir>/<name>.parts/part-NN.module.css` → `<dir>/<name>.module.css`。
 *       普通 @import（如 global.css → custom.css）不内联，保持既有分文件计数。
 */
import fs from 'node:fs';
import path from 'node:path';

const IMPORT_RE = /@import\s+(?:url\(\s*)?(['"])([^'"]+)\1\s*\)?\s*;[ \t]*\r?\n?/g;

function toPosix(value: string): string {
  return value.split(path.sep).join('/');
}

/** 位于 `<name>.parts/` 家族目录时返回逻辑根路径（同路径风格）；否则 null。 */
export function familyRootOf(filePath: string): string | null {
  if (typeof filePath !== 'string' || filePath.length === 0) return null;
  const norm = filePath.replaceAll('\\', '/');
  const isModule = norm.endsWith('.module.css');
  const isPlain = !isModule && norm.endsWith('.css');
  if (!isModule && !isPlain) return null;
  const segs = norm.split('/');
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

function resolveFamilyImport(importerAbs: string, specifier: string, rootAbsFile: string): string | null {
  if (typeof specifier !== 'string' || specifier.length === 0) return null;
  if (!specifier.startsWith('.') && !path.isAbsolute(specifier)) return null;
  const targetAbs = path.resolve(path.dirname(importerAbs), specifier);
  if (!fs.existsSync(targetAbs) || !fs.statSync(targetAbs).isFile()) return null;
  const rootBaseDir = path.dirname(rootAbsFile);
  const targetRel = toPosix(path.relative(rootBaseDir, targetAbs));
  const targetRootRel = familyRootOf(targetRel);
  if (targetRootRel === null) return null;
  const targetRootAbs = path.resolve(rootBaseDir, targetRootRel);
  if (targetRootAbs !== rootAbsFile) return null;
  return targetAbs;
}

function inlineFamilyImports(absFile: string, rootAbsFile: string, visited: Set<string>): string {
  const text = fs.readFileSync(absFile, 'utf8');
  return text.replace(IMPORT_RE, (match, _quote: string, specifier: string) => {
    const targetAbs = resolveFamilyImport(absFile, specifier, rootAbsFile);
    if (!targetAbs) return match;
    if (visited.has(targetAbs)) return '';
    visited.add(targetAbs);
    return inlineFamilyImports(targetAbs, rootAbsFile, visited);
  });
}

/** 逻辑读取 CSS：桶文件按原顺序内联 family partials；partial 传入时解析到其逻辑根。 */
export function readCssLogical(filePath: string): string {
  let abs = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(process.cwd(), filePath);
  if (!abs.endsWith('.css')) return fs.readFileSync(abs, 'utf8');
  const familyAbs = familyRootOf(toPosix(abs));
  if (familyAbs !== null && fs.existsSync(familyAbs)) abs = path.resolve(familyAbs);
  if (!fs.existsSync(abs)) throw new Error(`readCssLogical: 文件不存在 ${filePath}`);
  return inlineFamilyImports(abs, abs, new Set([abs]));
}

/** CSS 走逻辑读取，其余文件按原文读取（测试统一 read helper）。 */
export function readLogicalSource(filePath: string): string {
  return filePath.endsWith('.css') ? readCssLogical(filePath) : fs.readFileSync(filePath, 'utf8');
}
