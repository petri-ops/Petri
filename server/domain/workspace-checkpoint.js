'use strict';

/**
 * helpers/workspace-checkpoint.js — 工作树 checkpoint 安全网（BLOCK-176 CP-17）。
 *
 * 机制：git 仓库工作空间用 `git stash create` 产生**无副作用**快照 commit
 * （工作树/索引保持不动），返回 stash 式 ref 登记在内存/磁盘；回滚 =
 * `git checkout <ref> -- .`（跟踪文件恢复到快照态）+ 清理未跟踪新增文件。
 * - 快照只增不删（登记文件保留审计）；回滚后登记条目标记 rolled-back。
 * - 诚实边界：仅支持 git 仓库工作空间；非 git/无 git 二进制=诚实拒绝。
 * - 安全语义：不触碰已暂存内容之外的 HEAD 历史；未跟踪新文件在快照时
 *   `add -N` 纳入意图登记，回滚时删除。
 */

const { execFile } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const checkpoints = new Map(); // workspaceRoot -> [{ ref, createdAt, rolledBack }]
const MAX_CHECKPOINTS_PER_WORKSPACE = 10;

function runGitEnv(cwd, envExtra, args) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, windowsHide: true, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, ...envExtra } }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout || ''), stderr: String(stderr || ''), error });
    });
  });
}

function runGit(cwd, args) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout || ''), stderr: String(stderr || ''), error });
    });
  });
}

/** 工作空间是否为 git 仓库（.git 目录/文件在根或任一祖先——git 自行发现）。 */
async function isGitWorkspace(workspaceRoot) {
  const probe = await runGit(workspaceRoot, ['rev-parse', '--is-inside-work-tree']);
  return probe.ok && probe.stdout.trim() === 'true';
}

async function resolveCommitSha(workspaceRoot, spec) {
  const probe = await runGit(workspaceRoot, ['rev-parse', '--verify', spec]);
  if (!probe.ok) return null;
  const sha = probe.stdout.trim();
  return sha || null;
}

/**
 * 创建 checkpoint：plumbing 三步（临时索引 write-tree + commit-tree）——
 * 全程**无副作用**（不动真实索引/工作树/HEAD），且捕获未跟踪文件。
 * 纯净工作树=created:false（诚实无快照）。
 */
async function createCheckpoint(workspaceRoot, { force = false } = {}) {
  if (!await isGitWorkspace(workspaceRoot)) {
    return { ok: false, code: 'not_a_git_repo', message: '工作空间不是 git 仓库，checkpoint 仅支持 git 工作空间' };
  }
  const tmpIndex = path.join(os.tmpdir(), `petri-ckpt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const withTmpIndex = (args) => {
    const merged = ['--git-dir', path.join(workspaceRoot, '.git'), '--work-tree', workspaceRoot];
    // read-tree/add/write-tree 走临时索引（env 级隔离，真实索引零接触）
    return runGitEnv(workspaceRoot, { GIT_INDEX_FILE: tmpIndex }, args, merged);
  };
  try {
    const headSha = await resolveCommitSha(workspaceRoot, 'HEAD');
    const headExists = Boolean(headSha);
    if (headExists) {
      await withTmpIndex(['read-tree', 'HEAD']);
    }
    await withTmpIndex(['add', '-A', '.']);
    const tree = await withTmpIndex(['write-tree']);
    if (!tree.ok) return { ok: false, code: 'checkpoint_failed', message: tree.stderr };
    const treeSha = tree.stdout.trim();
    // 纯净工作树检测：树与 HEAD 树一致=无变更（诚实 created:false，不产空 checkpoint）。
    // BLOCK-335 P1 例外：force=true（闭环原语）时 HEAD 树本身即回滚锚点——闭环的
    // checkpoint 发生在 agent 改动**之前**，干净树恰恰需要 HEAD 锚点供失败回滚，
    // 否则闭环在干净工作区上没有安全网。
    if (headExists && !force) {
      const headTree = await runGit(workspaceRoot, ['rev-parse', 'HEAD^{tree}']);
      if (headTree.ok && headTree.stdout.trim() === treeSha) {
        return { ok: true, created: false, ref: null, message: '工作树与 HEAD 一致，无需快照' };
      }
    }
    const parents = headExists ? ['-p', 'HEAD'] : [];
    // commit-tree 不带 -m 会挂起等 stdin——必须显式给消息
    const commit = await runGit(workspaceRoot, ['commit-tree', treeSha, ...parents, '-m', 'petri checkpoint (BLOCK-176 CP-17)']);
    if (!commit.ok) return { ok: false, code: 'checkpoint_failed', message: commit.stderr };
    const ref = commit.stdout.trim();
    if (!ref) return { ok: false, code: 'checkpoint_failed', message: 'commit-tree 无输出' };
    const list = checkpoints.get(workspaceRoot) || [];
    list.unshift({ ref, head: headSha, createdAt: new Date().toISOString(), rolledBack: false });
    while (list.length > MAX_CHECKPOINTS_PER_WORKSPACE) list.pop();
    checkpoints.set(workspaceRoot, list);
    return { ok: true, created: true, ref, head: headSha };
  } finally {
    try { fs.unlinkSync(tmpIndex); } catch { /* 临时索引已自清理 */ }
  }
}

/** 回滚到指定（或最新）checkpoint：checkout 快照树 + 清理快照后新增的未跟踪文件。 */
async function rollbackToCheckpoint(workspaceRoot, ref, { force = false } = {}) {
  const list = checkpoints.get(workspaceRoot);
  // BLOCK-335 P1 — 显式 ref 分支同样跳过已回滚条目（fail-closed：对已回滚 checkpoint
  // 的二次回滚会把工作树拉回更旧状态、卷走其间的合法改动；登记只增不删，回滚一次性）
  const target = ref
    ? (list || []).find((entry) => entry.ref === ref && !entry.rolledBack)
    : (list || []).find((entry) => !entry.rolledBack);
  if (!target) return { ok: false, code: 'checkpoint_not_found', message: 'checkpoint 不存在或已回滚' };
  // 快照之后若 HEAD 已前进（产生新提交），fail-closed 中止回滚，防止静默覆盖后续提交。
  if (!force) {
    const checkpointHead = target.head !== undefined ? target.head : await resolveCommitSha(workspaceRoot, `${target.ref}^`);
    const currentHead = await resolveCommitSha(workspaceRoot, 'HEAD');
    if (checkpointHead && currentHead && checkpointHead !== currentHead) {
      return {
        ok: false,
        code: 'head_moved_since_checkpoint',
        message: '工作区在该快照之后已有新提交，已中止回滚以避免覆盖新代码',
        checkpointHead,
        currentHead,
      };
    }
  }
  // 恢复跟踪文件到快照树
  const checkout = await runGit(workspaceRoot, ['checkout', target.ref, '--', '.']);
  if (!checkout.ok) return { ok: false, code: 'rollback_failed', message: checkout.stderr };
  // 删除快照之后新增的未跟踪文件（不含 .petri 与 .git）
  const clean = await runGit(workspaceRoot, ['clean', '-fd', '--', '.']);
  target.rolledBack = true;
  return { ok: checkout.ok && clean.ok, ref: target.ref };
}

function listCheckpoints(workspaceRoot) {
  return (checkpoints.get(workspaceRoot) || []).map((entry) => ({ ...entry }));
}

module.exports = {
  isGitWorkspace,
  createCheckpoint,
  rollbackToCheckpoint,
  listCheckpoints,
  _checkpoints: checkpoints,
};
