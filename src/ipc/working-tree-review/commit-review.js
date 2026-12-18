'use strict';

const { resolveCore } = require('../../main/core-utils');
const { GitAdapterError } = require(resolveCore('shared-backend/domain/git-adapter'));
const { diffForReview } = require('./diff-parse');
const { classifyReviewStageSurface } = require('./review-stage');

// HOST-REFACTOR-F3 — 自 src/ipc/working-tree-review.js 纯搬运（零行为变化）：
// BLOCK-20 Commit Review 操作实现（BLOCK-147 内容寻址键 / BLOCK-152 hunk 级 stage 面 /
// BLOCK-169 对账基线、staged 删除、rename 配对与真实 index 对齐）。
// 校验/错误语义与搬运前逐字一致；IPC 通道装配仍留在主文件。

/**
 * 执行 Commit Review：按 decisions 将 accepted hunks stage 并提交。
 * @param {any} adapter 已解析的 GitAdapter
 * @param {any} args IPC args（decisions/message）
 */
function commitReview(adapter, args) {
  if (!args || !args.decisions || typeof args.decisions !== 'object') {
    throw new GitAdapterError('decisions_required', 'decisions map is required.');
  }
  if (typeof args.message !== 'string' || args.message.trim() === '') {
    throw new GitAdapterError('commit_message_required', 'Commit message is required.');
  }

  // BLOCK-147：键形态已改内容寻址 `${path}#${hunkSignature}`（oldStart+内容指纹）；
  // 本端以 lastIndexOf('#') 取路径，索引段不被解析，与旧 file#index 形态行为兼容。
  const decisions = args.decisions; // Record<`${path}#${hunkSignature}`, 'accept'|'reject'|'pending'>
  const message = args.message.trim();

  // 收集 accepted / rejected 文件列表（去重；rejected 仅用于回执留痕）
  const acceptedFiles = new Set();
  const rejectedFiles = new Set();
  for (const [key, decision] of Object.entries(decisions)) {
    if (decision !== 'accept' && decision !== 'reject') continue;
    const hashIdx = key.lastIndexOf('#');
    if (hashIdx < 0) continue;
    const file = key.slice(0, hashIdx);
    if (decision === 'accept') acceptedFiles.add(file);
    else rejectedFiles.add(file);
  }

  if (acceptedFiles.size === 0) {
    throw new GitAdapterError('no_files_to_commit', 'No accepted files to commit.');
  }

  // BLOCK-169 H-1 — 对账基线与面板同源：staged 文件（indexStatus 非空）的面板键
  // 来自 HEAD→index 面；统一用工作树面对账会把「staged 后再编辑」误判 stale。
  const statusEntriesForBaseline = adapter.repositoryStatus({ untracked: 'all' }).entries;
  const stagedIndex = new Set(statusEntriesForBaseline
    .filter((entry) => entry.indexStatus && entry.indexStatus !== ' '
      && acceptedFiles.has(entry.path))
    .map((entry) => entry.path));
  const worktreeAccepted = [...acceptedFiles].filter((p) => !stagedIndex.has(p));
  const stagedAccepted = [...acceptedFiles].filter((p) => stagedIndex.has(p));
  const diffText = [
    stagedAccepted.length > 0
      ? diffForReview(adapter, stagedAccepted, true).patch || ''
      : '',
    worktreeAccepted.length > 0
      ? diffForReview(adapter, worktreeAccepted, false).patch || ''
      : '',
  ].filter(Boolean).join('\n');
  const surface = classifyReviewStageSurface({ decisions, diffText });
  const committedFiles = [...surface.wholeFiles, ...surface.patches.map((p) => p.path)];

  if (committedFiles.length === 0) {
    // 治本语义：accept 键全部 stale（hunk 已回退/变更）时不得整文件降级入提交。
    throw new GitAdapterError('no_files_to_commit', 'No accepted hunks matched the current diff.');
  }

  // BLOCK-152 P1 — staged rename 配对修复：R 条目（porcelain `R old -> new`）在
  // 面板上只有 new 侧（parsePorcelainZ 单条目 + pathspec diff 破坏 rename 配对），
  // 用户审的只有 new 侧一个面；隔离 index 自 read-tree HEAD 出发仍持有 old 侧，
  // 只 add new 侧会把 old 以旧内容带进提交（rename 半套提交）。凡提交面覆盖
  // R 条目 new 侧的，其 originalPath 必须从隔离树移除。C（copy）条目不同：
  // copy 源本就应留在树里（read-tree HEAD 已含、未动即正确），不移除。
  // 真实 index 侧无需处理：indexStatus=R 的定义即真实 index 已删 originalPath
  // （git mv/index rm 后 add），提交后天然与新 HEAD 一致（场景 8/9 status 干净断言兜底）。
  const committedPathSet = new Set(committedFiles);
  const renameOriginalPaths = statusEntriesForBaseline
    .filter((entry) => entry.indexStatus === 'R' && entry.originalPath && committedPathSet.has(entry.path))
    .map((entry) => entry.originalPath);

  // BLOCK-169 H-2 — staged 删除条目分流：index 已删且工作树无文件的 pathspec
  // 走 git add 会 fatal；删除语义经 removePaths 进隔离 index（对照 unstage 的
  // git rm --cached 先例）。真实 index 对这类条目无需动作（indexStatus=D 的
  // 定义即 index 已删，提交后与新 HEAD 天然一致）。
  // BLOCK-169 H-1 内容面 — staged 文件（M/A/D）整文件面不走 git add（工作树
  // 内容可能含未审阅再编辑），改用其 staged 基线 patch 进 apply --cached 管线：
  // 提交内容恰为面板审阅的 staged 快照，再编辑以未暂存形态保留。R/C 条目保留
  // add 语义（BLOCK-152 rename 配对修复的行为面）。
  const stagedWholePatches = [];
  const stageWhole = [];
  for (const p of surface.wholeFiles) {
    const entry = statusEntriesForBaseline.find((e) => e.path === p);
    const indexStatus = (entry && entry.indexStatus) || '';
    if (indexStatus === 'M' || indexStatus === 'A' || indexStatus === 'D') {
      const stagedPatch = diffForReview(adapter, [p], true).patch || '';
      if (stagedPatch) {
        stagedWholePatches.push({ path: p, patch: stagedPatch });
        continue;
      }
    }
    stageWhole.push(p);
  }
  const patches = [...surface.patches, ...stagedWholePatches];
  const removePaths = renameOriginalPaths;

  // 隔离 index 提交：临时 index 自 HEAD 出发，rename original 侧 force-remove +
  // 整文件 add + per-hunk patch apply --cached，write-tree/commit-tree/
  // update-ref(CAS) 落提交。不走 commit --only——它取工作树内容，
  // 会把未决 hunk 一起带进提交。
  const commitResult = adapter.commitFromIsolatedIndex({
    message,
    stagePaths: stageWhole,
    patches,
    removePaths,
  });

  // BLOCK-169 H-3 — 真实 index 对齐后移到成功路径：apply 失败 fail-closed 时
  // 真实 index 不残留先行 stage（提交意图一致性；原实现 wholeFiles 先行 stage
  // 失败后遗留用户可见）。staged 文件经 patch 管线后真实 index 需重 stage 对齐
  // 新 HEAD（git add 取工作树内容；staged-only 文件工作树==staged 内容时零差异）。
  // 对齐步骤排除 staged 删除条目（git add 对工作树已无文件的 pathspec fatal；
  // 其真实 index 本就不含该文件，提交后天然对齐）。
  const alignPaths = surface.wholeFiles.filter((p) => {
    const entry = statusEntriesForBaseline.find((e) => e.path === p);
    return !entry || entry.indexStatus !== 'D';
  });
  if (alignPaths.length > 0) {
    adapter.stage({ paths: alignPaths });
  }

  // 混合文件对账：真实 index 对齐新 HEAD，未决改动以未暂存形态留在工作树
  if (surface.patches.length > 0) {
    adapter.unstage({ paths: surface.patches.map((p) => p.path) });
  }

  // 刷新工作区状态
  const newStatus = adapter.repositoryStatus({ untracked: 'all' });

  return {
    ok: true,
    commit: commitResult.commit,
    files: committedFiles,
    message,
    rejectedFiles: [...rejectedFiles],
    // BLOCK-152 — 内容寻址对不上当前 diff 的 accept 键（stale），未入提交（additive）
    staleDecisionKeys: surface.staleKeys,
    stats: {
      acceptedFiles: committedFiles.length,
      rejectedFiles: rejectedFiles.size,
      totalWorkingTree: newStatus.entries.length,
    },
  };
}

module.exports = { commitReview };
