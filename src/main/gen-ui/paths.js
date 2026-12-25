/**
 * src/main/gen-ui/paths.js
 *
 * BLOCK-166 [C 层] 可视化输出根与路径包含校验（纵深防御——模型输出 path 不可信）。
 * 输出根（D1）：<workspace>/.petri/gen-ui/<conversationId>/。
 *
 * GENUI-CROSS-SESSION-PATH-2026-12-25：跨会话命中一律只读（绝不 rename 他会话目录）。
 */

const path = require('path');
const crypto = require('crypto');

const CONVERSATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** D4 scope key：sha256(workspacePath + conversationId) 十六进制（widgetState 持久化键）。 */
function computeScopeKey(workspacePath, conversationId) {
  return crypto.createHash('sha256').update(`${workspacePath}${conversationId}`).digest('hex');
}

/** 会话 id 形状校验（防 scope 根构造穿越）。 */
function isValidConversationId(conversationId) {
  return typeof conversationId === 'string' && CONVERSATION_ID_PATTERN.test(conversationId);
}

/** 计算会话 scope 根（纯函数；不创建目录——模型经文件工具写入时自建）。 */
function computeScopeRoot(workspacePath, conversationId) {
  if (!workspacePath || !path.isAbsolute(workspacePath)) {
    throw Object.assign(new Error('workspace path must be absolute'), { code: 'invalid-workspace' });
  }
  if (!isValidConversationId(conversationId)) {
    throw Object.assign(new Error('invalid conversation id'), { code: 'invalid-conversation' });
  }
  return path.join(workspacePath, '.petri', 'gen-ui', conversationId);
}

/** 根包含校验基元：filePath realpath 后必须严格落在 rootReal 内（调用方保证 rootReal 已 realpath）。 */
function assertInsideRoot(rootReal, filePath, escapeMessage) {
  const fs = require('fs');
  let real;
  try {
    real = fs.realpathSync(filePath);
  } catch {
    throw Object.assign(new Error('fragment file not found'), { code: 'file-not-found' });
  }
  const rootWithSep = rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep;
  if (real !== rootReal && !real.startsWith(rootWithSep)) {
    throw Object.assign(new Error(escapeMessage), { code: 'outside-scope' });
  }
  return real;
}

/**
 * realpath 包含校验：filePath 解析后必须严格落在 scopeRoot 内。
 * 调用方保证 scopeRoot 已 realpath；本函数只校验 filePath。
 * 返回归一化后的绝对路径；不符合抛 {code:'outside-scope'}。
 */
function assertInsideScope(scopeRootReal, filePath) {
  return assertInsideRoot(scopeRootReal, filePath, 'fragment path escapes session gen-ui scope');
}

/**
 * gen-ui 根包含校验：跨会话只读共享时的外层边界。
 * 允许落在别的会话目录下，但绝不允许逃出 <workspace>/.petri/gen-ui（realpath 防符号链接逃逸）。
 */
function assertInsideGenUiRoot(workspacePath, filePath) {
  const fs = require('fs');
  const genUiRoot = path.join(workspacePath, '.petri', 'gen-ui');
  let rootReal;
  try {
    rootReal = fs.realpathSync(genUiRoot);
  } catch {
    throw Object.assign(new Error('gen-ui root not found'), { code: 'file-not-found' });
  }
  return assertInsideRoot(rootReal, filePath, 'fragment path escapes workspace gen-ui root');
}

/** scope 根 realpath（目录必须已存在——模型写入 fragment 时创建）。 */
function realpathScopeRoot(scopeRoot) {
  const fs = require('fs');
  try {
    return fs.realpathSync(scopeRoot);
  } catch {
    throw Object.assign(new Error('gen-ui scope root not found'), { code: 'file-not-found' });
  }
}

/**
 * GENUI-CROSS-SESSION-PATH-2026-12-25 — fragment 路径只读回退解析。
 *
 * 历史缺陷：旧实现在 basename 命中他会话目录时，把整个他会话目录改名搬到自己名下。
 * 分叉会话逐条复制消息原文（::visualize 里的绝对路径仍指向源会话目录）→ 命中回退 →
 * 源会话目录被搬走 → 源会话 scheme 协议按旧路径读盘 404 → 历史内嵌图消失。
 *
 * 现行为：只读命中，绝不改名/移动任何目录。
 *   ① 规范会话目录直查；
 *   ② 指令自带绝对路径直查（限 gen-ui 根内，分叉会话路径指向源会话目录）；
 *   ③ basename 扫各会话目录（mtime 最新优先）。
 *
 * @returns {{ path: string, repaired: boolean, shared: boolean } | null} null=无候选
 */
function resolveFragmentPath({ workspacePath, conversationId, filePath }) {
  const fs = require('fs');
  const genUiRoot = path.join(workspacePath, '.petri', 'gen-ui');
  const basename = path.basename(String(filePath || '').replaceAll('\\', '/'));
  if (!basename || basename.startsWith('.')) return null;
  const canonicalDir = path.join(genUiRoot, conversationId);
  // ① 规范位直查
  const canonicalFile = path.join(canonicalDir, basename);
  try {
    if (fs.statSync(canonicalFile).isFile()) return { path: canonicalFile, repaired: false, shared: false };
  } catch { /* 落回退 */ }
  // ② 指令自带绝对路径直查（只读共享；词法上先限定在 gen-ui 根内，realpath 由调用方校验）
  if (path.isAbsolute(String(filePath || ''))) {
    const resolved = path.resolve(String(filePath));
    const rootWithSep = genUiRoot.endsWith(path.sep) ? genUiRoot : genUiRoot + path.sep;
    if (resolved.startsWith(rootWithSep)) {
      try {
        if (fs.statSync(resolved).isFile()) return { path: resolved, repaired: false, shared: true };
      } catch { /* 源目录已不在 → 落 basename 扫描 */ }
    }
  }
  // ③ 回退：扫各会话目录找同名 basename（mtime 最新优先）；只读返回，不改名
  let genUiEntries = [];
  try { genUiEntries = fs.readdirSync(genUiRoot, { withFileTypes: true }); } catch { return null; }
  const candidates = [];
  for (const entry of genUiEntries) {
    if (!entry.isDirectory()) continue;
    const dirPath = path.join(genUiRoot, entry.name);
    const hit = path.join(dirPath, basename);
    try {
      const st = fs.statSync(hit);
      if (st.isFile()) candidates.push({ path: hit, dirName: entry.name, mtime: st.mtimeMs });
    } catch { /* 无该文件 */ }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.mtime - a.mtime);
  const best = candidates[0];
  return { path: best.path, repaired: false, shared: best.dirName !== conversationId };
}

/**
 * 统一解析入口（IPC prepare 单点）：会话 scope 直查优先，失败落只读回退，
 * 回退结果仍须通过 gen-ui 根包含校验。
 *
 * @returns {{ path: string, shared: boolean }}
 * @throws 首查错误（无回退命中时原样抛出）/ outside-scope（回退路径逃出 gen-ui 根）
 */
function resolveScopedFragment({ workspacePath, conversationId, filePath }) {
  const scopeRoot = computeScopeRoot(workspacePath, conversationId);
  let scopeError = null;
  try {
    const scopeRootReal = realpathScopeRoot(scopeRoot);
    const candidate = path.isAbsolute(filePath) ? filePath : path.join(scopeRootReal, filePath);
    return { path: assertInsideScope(scopeRootReal, candidate), shared: false };
  } catch (error) {
    scopeError = error;
  }
  const rescued = resolveFragmentPath({ workspacePath, conversationId, filePath });
  if (!rescued) throw scopeError;
  return { path: assertInsideGenUiRoot(workspacePath, rescued.path), shared: rescued.shared };
}

module.exports = {
  resolveFragmentPath,
  resolveScopedFragment,
  isValidConversationId,
  computeScopeRoot,
  computeScopeKey,
  realpathScopeRoot,
  assertInsideScope,
  assertInsideGenUiRoot,
};
