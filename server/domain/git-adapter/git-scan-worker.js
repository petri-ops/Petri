'use strict';

/**
 * git-scan-worker.js — Git 工作树只读扫描专职 Worker（M3-PERF-ISOLATION）。
 * 部署于 server/domain/git-adapter/（打包态位于 extraResources 解包目录），
 * 复用 createGitAdapter 单一真源，不触碰 git-adapter.js；完整序列化 GitAdapterError。
 */

const { parentPort } = require('node:worker_threads');
const { createGitAdapter, GitAdapterError } = require('../git-adapter');

/**
 * 执行一次只读 Git 扫描操作。
 * @param {string} op
 * @param {{ gitDir: string, workTree: string, remoteSsh?: { alias: string } | null }} target
 * @param {any} args
 */
function runScan(op, target, args) {
  const adapter = createGitAdapter(target);
  if (op === 'workingTreeStatus') {
    const mode = args && typeof args.untracked === 'string' ? args.untracked : 'all';
    const status = adapter.repositoryStatus({ untracked: mode });
    return {
      files: status.entries.map((e) => ({
        path: e.path,
        oldPath: e.oldPath || null,
        status: e.status,
        indexStatus: e.indexStatus,
        worktreeStatus: e.worktreeStatus,
        staged: !!e.staged,
        untracked: !!e.untracked,
        conflicted: !!e.conflicted,
      })),
      totalFiles: status.entries.length,
      hasUntracked: !!status.hasUntracked,
      hasConflict: !!status.hasConflict,
    };
  }
  if (op === 'workingTreeShortstat') {
    const stat = adapter.workingTreeShortstat();
    return { tracked: stat.tracked, untrackedFiles: stat.untrackedFiles, empty: stat.empty };
  }
  if (op === 'workingTreeDiff') {
    const paths = args && Array.isArray(args.paths) && args.paths.length > 0 ? args.paths : null;
    const staged = Boolean(args && args.staged);
    if (!paths) {
      const repoStatus = adapter.repositoryStatus({ untracked: 'all' });
      const changedPaths = repoStatus.entries.map((e) => e.path);
      if (changedPaths.length === 0) {
        return { empty: true, patch: '' };
      }
      const rawAll = staged
        ? adapter.diff({ paths: changedPaths, staged: true })
        : adapter.diff({ paths: changedPaths, fromRef: 'HEAD' });
      return { empty: false, patch: rawAll.patch || '' };
    }
    const raw = staged
      ? adapter.diff({ paths, staged: true })
      : adapter.diff({ paths, fromRef: 'HEAD' });
    return { empty: false, patch: raw.patch || '' };
  }
  throw new Error(`git_scan_worker_unknown_op:${String(op)}`);
}

if (parentPort) {
  parentPort.on('message', (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'close') {
      parentPort.postMessage({ id: msg.id, ok: true });
      process.exit(0);
    }
    try {
      const result = runScan(msg.op, msg.target, msg.args);
      parentPort.postMessage({ id: msg.id, ok: true, result });
    } catch (err) {
      if (err instanceof GitAdapterError) {
        parentPort.postMessage({
          id: msg.id,
          ok: false,
          isGitAdapterError: true,
          code: err.code || 'git_error',
          message: err.message,
          detail: err.detail || null,
        });
        return;
      }
      parentPort.postMessage({
        id: msg.id,
        ok: false,
        isGitAdapterError: false,
        message: err && err.message ? err.message : String(err),
      });
    }
  });
}
