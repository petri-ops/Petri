'use strict';

/**
 * BLOCK-360（NSO-W2-1）workspace 根反查——主进程不信任渲染层传入的 root。
 *
 * 真相源：projects 表的 workspace_path（后端创建项目时写入；与桌面侧同一 petri.db，
 * 经 _db-singleton 的同一连接读取，不新增连接源）。判定=renderer 传入路径 realpath 后
 * 与某个登记根 realpath **精确相等**（父目录、兄弟目录、软链指向别处一律不算）。
 * 登记根列举失败 → 调用方 fail-closed（不得回落为放行）。
 */

const fs = require('fs');
const { getBackendPort } = require('../main/env-coordinator');

function realpathOrNull(value) {
  try {
    return fs.realpathSync(value);
  } catch {
    return null;
  }
}

/**
 * @param {string} realRoot           已 realpath 的候选根
 * @param {string[]} registeredRealRoots 已 realpath 的登记根集合
 */
function isRegisteredWorkspaceRoot(realRoot, registeredRealRoots) {
  if (typeof realRoot !== 'string' || !realRoot) return false;
  return Array.isArray(registeredRealRoots) && registeredRealRoots.includes(realRoot);
}

/** 读取 projects 表登记的本地 workspace 根（realpath 归一；不存在的路径跳过）。 */
function listRegisteredWorkspaceRoots() {
  const { openDb } = require('../database/_db-singleton');
  const db = openDb('branch');
  const rows = db
    .prepare("SELECT workspace_path FROM projects WHERE workspace_path IS NOT NULL AND workspace_path != ''")
    .all();
  const roots = new Set();
  for (const row of rows) {
    const real = realpathOrNull(row.workspace_path);
    if (real) roots.add(real);
  }
  return [...roots];
}

/**
 * L1-1（蓝图 L-50）：open-shell 目标解析——候选路径（renderer 传入或 env 兜底）realpath
 * 后必须精确命中登记工作区根（或显式给定的兜底 realpath）；未命中/列举失败一律拒绝。
 * 这是 terminal:open-shell 的字符白名单之外的真白名单（登记根制）。
 */
function resolveOpenShellTarget(targetPath, { listRoots, fallbacks = [] } = {}) {
  if (typeof listRoots !== 'function') return { ok: false, error: 'workspace_roots_unavailable' };
  let registered;
  try {
    registered = listRoots();
  } catch {
    return { ok: false, error: 'workspace_roots_unavailable' };
  }
  if (!Array.isArray(registered)) return { ok: false, error: 'workspace_roots_unavailable' };
  const candidates = [];
  const raw = typeof targetPath === 'string' && targetPath.trim() ? targetPath.trim() : null;
  if (raw) candidates.push(raw);
  for (const f of fallbacks) {
    if (typeof f === 'string' && f.trim()) candidates.push(f.trim());
  }
  for (const candidate of candidates) {
    const real = realpathOrNull(candidate);
    if (real && registered.includes(real)) return { ok: true, path: real };
  }
  return { ok: false, error: 'workspace_not_registered' };
}

/**
 * 异步版登记根查询：先直读本地 SQLite（packaged / Node ABI 匹配时最快）；
 * dev Electron 主进程若遇 better-sqlite3 NODE_MODULE_VERSION 不匹配，回落到后端
 * `/api/data/projects`（同库同进程，ABI 正确）。两路均失败则抛错（调用方 fail-closed）。
 */
async function listRegisteredWorkspaceRootsAsync({
  readLocal = listRegisteredWorkspaceRoots,
  fetchImpl = globalThis.fetch,
} = {}) {
  try {
    return readLocal();
  } catch (localErr) {
    if (typeof fetchImpl !== 'function') throw localErr;
    const port = getBackendPort('r', 3001);
    const resp = await fetchImpl(`http://127.0.0.1:${port}/api/data/projects`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!resp.ok) throw new Error(`backend status ${resp.status}`);
    const body = await resp.json();
    const projects = Array.isArray(body?.projects) ? body.projects : null;
    if (!projects) throw new Error('invalid backend projects payload');
    const roots = new Set();
    for (const row of projects) {
      const real = realpathOrNull(row?.workspace_path);
      if (real) roots.add(real);
    }
    return [...roots];
  }
}

module.exports = {
  isRegisteredWorkspaceRoot,
  listRegisteredWorkspaceRoots,
  listRegisteredWorkspaceRootsAsync,
  resolveOpenShellTarget,
};
