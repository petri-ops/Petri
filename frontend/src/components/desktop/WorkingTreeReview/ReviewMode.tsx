// ============================================================
// ReviewMode — BLOCK-28 主区一级审阅模式（方案 B）
//
// 取代 BLOCK-20 侧边抽屉形态（WorkingTreeReview.tsx 已删除）。
// 复用 useWorkingTreeReview 状态机 + CodeMirrorDiffView + CodeReviewDrawer，
// IPC 0 新增（git:working-tree-* 全家桶；diffForReview=git diff HEAD 修复保留）。
// 布局：顶部 summary 条 / 左栏文件列表 / 右栏大空间 diff（sticky 文件头）/
//       底部内嵌提交框（VS Code SCM 风格，⌘+Enter，提交成功面板内轻提示）。
// 键盘流与旧抽屉一致：A/Y accept · R reject · ↑↓ navigate · Esc 退出模式。
// ============================================================

import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useWorkingTreeReview, type DiffFile } from './useWorkingTreeReview';
import { getBridge } from '@/lib/desktopBridge';
// BLOCK-92 Wave B-3 — 界面逻辑簇外迁（./useReviewModeState.ts，纯搬运零行为变化）。
import {
  useDockAccordion,
  useGitInitPrompt,
  useGitWriteOps,
  useHoverPreview,
} from './useReviewModeState';
import { CodeReviewDrawer } from './CodeReviewDrawer';
import { groupFilesByDirectory, hunkDecisionKey, isFileReviewed } from './reviewModeHelpers';
// HOST-REFACTOR-F3 — 内聚 JSX 子块外迁（纯行为保持，同目录模块 import 组装）。
import { NotGitEmptyState } from './NotGitEmptyState';
import { CommitSuccessToast } from './CommitSuccessToast';
import { ReviewHeader } from './ReviewHeader';
import { HistorySection } from './HistorySection';
import { DockFileList } from './DockFileList';
import { ModeFileList } from './ModeFileList';
import { ModeDiffArea } from './ModeDiffArea';
import { ReviewCommitBox, StagedCommitBox } from './CommitBoxes';
import { HoverPreviewLayer } from './HoverPreviewLayer';
import './WorkingTreeReview.css';
import './ReviewMode.css';

/**
 * BLOCK-29 — 提交内单文件只读 diff：经 commitFileContent 取两版全文，
 * 组装 DiffRevision 交 CodeMirrorDiffView（revisionOverride，无 accept/reject 控件）。
 * BLOCK-29.4 — 两版全文本就持有，增加视图切换：diff / 全文·改动后 / 全文·改动前
 * （新增文件无改动前版本时禁用），全文用 CodeMirrorEditor 只读渲染。
 * BLOCK-29.5 — 对比模式传 fromRef/toRef（sha 区间），hash 为目标提交。
 */
export interface ReviewModeProps {
  /**
   * BLOCK-28.2 — 呈现形态：
   * - 'mode'（默认）：主区一级模式（/review 路由，占满 main 区域）
   * - 'dock'：右侧边栏 review tab（文件条横向、diff 最大化）
   */
  variant?: 'mode' | 'dock';
  /** dock 形态的关闭回调（Esc / 关闭动作触发）。 */
  onClose?: () => void;
}

export function ReviewMode({ variant = 'mode', onClose }: ReviewModeProps) {
  const navigate = useNavigate();
  const isDock = variant === 'dock';
  const review = useWorkingTreeReview({ isOpen: true });
  // BLOCK-53 P2 — 非 git 工作区一次性引导需要 projectId 定位工作区与记忆 dismiss。
  const { projectId } = useParams<{ projectId?: string }>();

  const [commitMsg, setCommitMsg] = useState('');
  const [commitSuccess, setCommitSuccess] = useState<CommitSuccess | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);
  // BLOCK-176 CP-17 — 工作树 checkpoint 安全网（审阅/还原前的无副作用快照）
  const [checkpointBusy, setCheckpointBusy] = useState(false);
  const [checkpointNotice, setCheckpointNotice] = useState<string | null>(null);
  const [hasCheckpoint, setHasCheckpoint] = useState(false);
  const [isEditDrawerOpen, setIsEditDrawerOpen] = useState(false);
  const [focusedHunk, setFocusedHunk] = useState(0);
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});
  // UI-260 — 右侧文件树改为按钮切换：默认收起（不再常驻占据右侧栏），点击展开/再点收缩
  const [dockTreeOpen, setDockTreeOpen] = useState(false);
  // UI-231 — 历史行内展开（点行 = 行下展开详情，列表不动，可同开多条）
  const [expandedCommits, setExpandedCommits] = useState<Set<string>>(new Set());
  // UI-233 — 汇总统计上移到行（首次展开后加载并保留）
  const [commitSummaries, setCommitSummaries] = useState<Record<string, { files: number; added: number; removed: number }>>({});
  // BLOCK-29.6 UI-243 — 历史行 ⋯ 溢出菜单（收纳破坏性「撤销上次提交」）
  const [historyMenuOpen, setHistoryMenuOpen] = useState(false);
  const textareaRef = useRef<HTMLInputElement>(null);

  // ============================================================
  // BLOCK-41 — git 写操作 UI 簇（staged 提交框 / 真实分支切换 / push-pull）
  // 已外迁 ./useReviewModeState.ts useGitWriteOps（调用点在 stagedFiles 就位后）。
  // ============================================================

  // ============================================================
  // BLOCK-53 P2 — 非 git 工作区一次性引导（UI-283）状态簇已外迁
  // ./useReviewModeState.ts useGitInitPrompt（dismiss 一次性记忆 + init 链）。
  // ============================================================
  const {
    gitInitBusy,
    gitInitConfirmOpen,
    setGitInitConfirmOpen,
    gitInitMessage,
    gitInitDismissed,
    dismissGitInitPrompt,
    handleGitInit,
  } = useGitInitPrompt({ projectId, refresh: review.refresh });

  const currentBranchName = review.branches?.find((b) => b.current)?.name ?? null;

  // BLOCK-29.1 — dock 手风琴簇已外迁 ./useReviewModeState.ts useDockAccordion。
  const { expandedPaths, toggleAccordionRow, anyFileExpanded, toggleExpandAllFiles } = useDockAccordion({
    review,
    setCollapsedDirs,
  });

  // UI-254 — 右侧文件树点击：展开/收起左侧行内 diff，并把该行滚入视野
  const openFileFromTree = (path: string) => {
    toggleAccordionRow(path);
    window.setTimeout(() => {
      document
        .querySelector(`[data-acc-path="${CSS.escape(path)}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 60);
  };

  // UI-250/UI-255 — 文件行悬停浮动预览簇已外迁 ./useReviewModeState.ts useHoverPreview
  //（与审阅详情同源同渲染；UI-255 起位置/尺寸由 HoverPreviewPopover 实测自适应）。
  const { hoverPreview, cancelHoverTimers, scheduleHoverClose, scheduleHoverPreview } = useHoverPreview();

  const exitReviewMode = () => {
    if (window.history.length > 1) void navigate(-1);
    else void navigate('/');
  };

  // Esc 语义：先关行内编辑抽屉 → dock 形态关闭面板 → 输入框失焦 → mode 形态退出
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isEditDrawerOpen) {
        setIsEditDrawerOpen(false);
        return;
      }
      if (isDock && onClose) {
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) {
        target.blur();
        return;
      }
      exitReviewMode();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isEditDrawerOpen, isDock, onClose, navigate]);

  // 切换文件重置 hunk 焦点
  useEffect(() => { setFocusedHunk(0); }, [review.selectedFilePath]);

  // P2 — diff 文件索引 + 目录分组 + 已审进度
  const diffByPath = useMemo(() => {
    const map = new Map<string, DiffFile>();
    for (const f of review.diff?.files ?? []) map.set(f.path, f);
    return map;
  }, [review.diff]);

  // BLOCK-41 — staged diff 索引（HEAD→index）+ 暂存两栏分组（porcelain X：index 状态非空 → staged）
  const stagedDiffByPath = useMemo(() => {
    const map = new Map<string, DiffFile>();
    for (const f of review.stagedDiff?.files ?? []) map.set(f.path, f);
    return map;
  }, [review.stagedDiff]);

  // 键盘流：A/Y accept · R reject · ↑↓(j/k) navigate（与旧抽屉一致）
  useEffect(() => {
    const path = review.selectedFilePath;
    if (!path) return;
    // BLOCK-41 — staged 文件选中时 hunk 来自 stagedDiff（HEAD→index）
    const isStaged = review.status?.files.some((f) => f.path === path && f.staged);
    const file = (isStaged
      ? stagedDiffByPath.get(path) ?? review.diff?.files.find((f) => f.path === path)
      : review.diff?.files.find((f) => f.path === path)) || null;
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      // BLOCK-29 — 历史分区为只读，A/R/↑↓ 只作用于「改动」分区
      if (review.historyView !== 'changes') return;
      const target = e.target as HTMLElement;
      if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') return;
      const hunks = file.hunks;
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        setFocusedHunk((prev) => Math.min(prev + 1, hunks.length - 1));
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        setFocusedHunk((prev) => Math.max(prev - 1, 0));
      } else if (e.key === 'a' || e.key === 'A' || e.key === 'y' || e.key === 'Y') {
        e.preventDefault();
        // BLOCK-147 #1 — 去重检查按 hunk 内容寻址（与 decideHunk 记账同键）
        const focusedH = file.hunks[focusedHunk];
        if (focusedH && review.decisions[hunkDecisionKey(file.path, focusedH)] !== 'accept') {
          void review.decideHunk(file.path, focusedHunk, 'accept');
        }
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        void review.decideHunk(file.path, focusedHunk, 'reject');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [review, focusedHunk]); // eslint-disable-line react-hooks/exhaustive-deps

  const statusFiles = review.status?.files ?? [];
  const stagedFiles = statusFiles.filter((f) => f.staged);
  const unstagedFiles = statusFiles.filter((f) => !f.staged);
  // BLOCK-92 Wave B-3 — git 写操作 UI 簇外迁（./useReviewModeState.ts useGitWriteOps：
  // staged 提交框状态与提交链、真实分支切换错误、push/pull 忙态、分支/远程状态加载）。
  const {
    stagedCommitMsg,
    setStagedCommitMsg,
    stagedCommitError,
    setStagedCommitError,
    stagedCommitting,
    handleStagedCommit,
    checkoutError,
    handleCheckoutBranch,
    syncBusy,
    setSyncBusy,
  } = useGitWriteOps({
    review,
    stagedFilePaths: stagedFiles,
    onCommitSuccess: setCommitSuccess,
  });
  // BLOCK-147 P2-2 — staged 提交框同款未决拦截：暂存文件仍有未决策 hunk 时先确认
  // （commitIndex 提交整个暂存区无 pathspec，未决 hunk 会随暂存区一并提交，不能无声放行）。
  const handleStagedCommitGuarded = async () => {
    const stagedSet = new Set(stagedFiles.map((f) => f.path));
    const stagedPending = review.pendingHunks.filter((p) => stagedSet.has(p.path));
    const stagedPendingCount = stagedPending.reduce((n, p) => n + p.count, 0);
    if (stagedPendingCount > 0) {
      const PENDING_FILE_CAP = 8;
      const lines = stagedPending.slice(0, PENDING_FILE_CAP).map((p) => `${p.path} ×${p.count}`);
      if (stagedPending.length > PENDING_FILE_CAP) lines.push(`…等共 ${stagedPending.length} 个文件`);
      const proceed = window.confirm(
        `暂存文件中仍有 ${stagedPendingCount} 个 hunk 未决：\n${lines.join('\n')}\n\n仍要提交整个暂存区？` +
        '未决改动将随暂存区一并提交；取消则回去继续审阅。'
      );
      if (!proceed) return;
    }
    await handleStagedCommit();
  };
  const stagedGroups = useMemo(() => groupFilesByDirectory(stagedFiles), [review.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const unstagedGroups = useMemo(() => groupFilesByDirectory(unstagedFiles), [review.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const fileGroups = useMemo(() => groupFilesByDirectory(statusFiles), [review.status]); // eslint-disable-line react-hooks/exhaustive-deps
  // 按栏取 diff：staged 行走 HEAD→index（staged diff），unstaged 行走既有组合 diff
  const diffForStatusFile = useCallback((f: { path: string; staged: boolean }) => {
    if (f.staged) return stagedDiffByPath.get(f.path) ?? diffByPath.get(f.path);
    return diffByPath.get(f.path);
  }, [stagedDiffByPath, diffByPath]);

  const selectedFile = (() => {
    const path = review.selectedFilePath;
    if (!path) return null;
    // BLOCK-41 — staged 文件选中时优先展示 staged diff（HEAD→index）
    const isStaged = stagedFiles.some((f) => f.path === path);
    if (isStaged) return stagedDiffByPath.get(path) ?? diffByPath.get(path) ?? null;
    return diffByPath.get(path) ?? null;
  })();

  const reviewedCount = useMemo(
    () => statusFiles.filter((f) => isFileReviewed(diffForStatusFile(f), review.decisions)).length,
    [statusFiles, diffForStatusFile, review.decisions]
  );
  const totalFiles = statusFiles.length;

  // UI-235 — 历史分区汇总：当前 ref + 已加载提交数 + 已加载提交合计 ±
  //（替代误置的工作区 +0 −0/审阅进度；「已加载」措辞保证不冒充全分支总量）
  const historyAggregate = useMemo(() => {
    let added = 0;
    let removed = 0;
    let withStats = false;
    for (const c of review.commits ?? []) {
      if (c.stats) {
        withStats = true;
        added += c.stats.added;
        removed += c.stats.removed;
      }
    }
    return withStats ? { added, removed } : null;
  }, [review.commits]);

  const toggleDir = (dir: string) => {
    setCollapsedDirs((prev) => ({ ...prev, [dir]: !prev[dir] }));
  };

  const fileDecisionSummary = (path: string) => {
    const keys = Object.entries(review.decisions).filter(([k]) => k.startsWith(`${path}#`));
    if (keys.length === 0) return null;
    const accepted = keys.filter(([, v]) => v === 'accept').length;
    const rejected = keys.filter(([, v]) => v === 'reject').length;
    return { accepted, rejected, total: keys.length };
  };

  const hasDecisions = Object.keys(review.decisions).length > 0;
  const decisionCount = Object.keys(review.decisions).length;
  const acceptedCount = review.appliedCount;
  const rejectedCount = review.rejectedCount;

  // BLOCK-176 CP-17 — 创建无副作用快照（plumbing；不动工作树/索引/HEAD）
  const handleCheckpointCreate = useCallback(async () => {
    const bridge = getBridge('workingTreeReview');
    if (!bridge?.checkpointCreate) return;
    setCheckpointBusy(true);
    setCheckpointNotice(null);
    try {
      const res = await bridge.checkpointCreate({ projectId });
      const data = res?.data;
      if (res?.ok && data?.ok) {
        if (data.created) {
          setHasCheckpoint(true);
          setCheckpointNotice(`已建安全网快照 ${(data.ref || '').slice(0, 7)}`);
        } else {
          setCheckpointNotice(data.message || '工作树与 HEAD 一致，无需快照');
        }
      } else {
        setCheckpointNotice(data?.message || res?.message || '快照创建失败');
      }
    } catch (e) {
      setCheckpointNotice('快照创建失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setCheckpointBusy(false);
    }
  }, [projectId]);

  // 回滚到最近快照：恢复跟踪文件 + 清理快照后新增文件（破坏性，二次确认）
  const handleCheckpointRollback = useCallback(async () => {
    const bridge = getBridge('workingTreeReview');
    if (!bridge?.checkpointRollback) return;
    if (!window.confirm('回滚到最近的安全网快照？工作树将恢复到快照状态，快照后新增文件将被删除。')) return;
    setCheckpointBusy(true);
    setCheckpointNotice(null);
    try {
      const res = await bridge.checkpointRollback({ projectId });
      const data = res?.data;
      if (res?.ok && data?.ok) {
        setHasCheckpoint(false);
        setCheckpointNotice(`已回滚到快照 ${(data.ref || '').slice(0, 7)}`);
        await review.refresh();
      } else {
        setCheckpointNotice(data?.message || res?.message || '回滚失败');
      }
    } catch (e) {
      setCheckpointNotice('回滚失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setCheckpointBusy(false);
    }
  }, [projectId, review]);

  const handleCommitReviewClick = () => {
    if (!hasDecisions) return;
    if (!commitMsg) {
      setCommitMsg(`Review: accept ${acceptedCount} hunk(s), reject ${rejectedCount} hunk(s)`);
    }
    setCommitError(null);
    setCommitSuccess(null);
    // P4 — 内嵌提交框：聚焦 message 输入而非弹对话框
    textareaRef.current?.focus();
  };

  const handleCommitConfirm = async () => {
    if (!commitMsg.trim()) {
      setCommitError('Commit message is required.');
      textareaRef.current?.focus();
      return;
    }
    // BLOCK-147 #2 — 未决拦截：当前 diff 仍有未决策 hunk 时先确认（列文件与条数），
    // 用户可显式继续或取消回去审；⌘+Enter 与提交按钮同走本路径，不绕过拦截。
    if (review.pendingCount > 0) {
      const PENDING_FILE_CAP = 8;
      const lines = review.pendingHunks
        .slice(0, PENDING_FILE_CAP)
        .map((p) => `${p.path} ×${p.count}`);
      if (review.pendingHunks.length > PENDING_FILE_CAP) {
        lines.push(`…等共 ${review.pendingHunks.length} 个文件`);
      }
      const proceed = window.confirm(
        `仍有 ${review.pendingCount} 个 hunk 未决：\n${lines.join('\n')}\n\n仍要提交？` +
          '未决改动可能随所属文件一并提交；取消则回去继续审阅。'
      );
      if (!proceed) return;
    }
    setCommitError(null);
    try {
      const result = await review.commitReview(commitMsg.trim());
      setCommitSuccess({
        commit: result.commit,
        files: result.files,
        message: commitMsg.trim(),
      });
      setCommitMsg('');
    } catch (e) {
      setCommitError(e instanceof Error ? e.message : String(e));
    }
  };

  // BLOCK-32 — 非 git 工作区诚实空态：不显示任何仓库数据，只说明原因。
  // BLOCK-53 P2 — 空态内嵌一次性「初始化 git 仓库」引导（dismiss 后不再出现）。
  if (review.workspaceNotGit) {
    return (
      <NotGitEmptyState
        isDock={isDock}
        gitInitDismissed={gitInitDismissed}
        gitInitConfirmOpen={gitInitConfirmOpen}
        gitInitBusy={gitInitBusy}
        gitInitMessage={gitInitMessage}
        setGitInitConfirmOpen={setGitInitConfirmOpen}
        dismissGitInitPrompt={dismissGitInitPrompt}
        handleGitInit={handleGitInit}
      />
    );
  }

  return (
    <div className={`rvw-container${isDock ? ' rvw-container--dock' : ''}`} role="region" aria-label="审阅面板">
      {/* Commit success toast */}
      {commitSuccess && (
        <CommitSuccessToast
          commitSuccess={commitSuccess}
          onDismiss={() => setCommitSuccess(null)}
        />
      )}

      {/* 顶部 summary 条 + 审阅进度细条 */}
      <ReviewHeader
        review={review}
        isDock={isDock}
        onClose={onClose}
        currentBranchName={currentBranchName}
        reviewedCount={reviewedCount}
        totalFiles={totalFiles}
        hasDecisions={hasDecisions}
        decisionCount={decisionCount}
        acceptedCount={acceptedCount}
        rejectedCount={rejectedCount}
        historyAggregate={historyAggregate}
        anyFileExpanded={anyFileExpanded}
        toggleExpandAllFiles={toggleExpandAllFiles}
        handleCheckoutBranch={handleCheckoutBranch}
        syncBusy={syncBusy}
        setSyncBusy={setSyncBusy}
        handleCheckpointCreate={handleCheckpointCreate}
        handleCheckpointRollback={handleCheckpointRollback}
        checkpointBusy={checkpointBusy}
        hasCheckpoint={hasCheckpoint}
        checkpointNotice={checkpointNotice}
        handleCommitReviewClick={handleCommitReviewClick}
        historyMenuOpen={historyMenuOpen}
        setHistoryMenuOpen={setHistoryMenuOpen}
        dockTreeOpen={dockTreeOpen}
        setDockTreeOpen={setDockTreeOpen}
        exitReviewMode={exitReviewMode}
      />
      {totalFiles > 0 && (
        <div className="rvw-progress-track" aria-hidden="true">
          <div
            className="rvw-progress-fill"
            style={{ width: `${totalFiles ? (reviewedCount / totalFiles) * 100 : 0}%` }}
          />
        </div>
      )}

      {review.error && (
        <div className="wt-error" role="alert">{review.error}</div>
      )}
      {/* BLOCK-41 — 分支切换失败（脏树拒绝等）：错误信息 + 冲突文件清单 */}
      {checkoutError && (
        <div className="wt-error rvw-checkout-error" role="alert" data-testid="rvw-checkout-error">
          <div>{checkoutError.message}</div>
          {checkoutError.conflicts.length > 0 && (
            <ul className="rvw-checkout-conflicts">
              {checkoutError.conflicts.map((p) => (
                <li key={p} className="rvw-checkout-conflict-path">{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className={`rvw-body${isDock ? ' rvw-body--dock' : ''}`}>
        {review.historyView === 'history' && (
          <HistorySection
            review={review}
            commitSummaries={commitSummaries}
            setCommitSummaries={setCommitSummaries}
            expandedCommits={expandedCommits}
            setExpandedCommits={setExpandedCommits}
          />
        )}
        {review.historyView === 'changes' && (<>
        {isDock ? (
          <DockFileList
            review={review}
            stagedGroups={stagedGroups}
            unstagedGroups={unstagedGroups}
            fileGroups={fileGroups}
            collapsedDirs={collapsedDirs}
            toggleDir={toggleDir}
            diffForStatusFile={diffForStatusFile}
            diffByPath={diffByPath}
            expandedPaths={expandedPaths}
            toggleAccordionRow={toggleAccordionRow}
            focusedHunk={focusedHunk}
            scheduleHoverPreview={scheduleHoverPreview}
            scheduleHoverClose={scheduleHoverClose}
            setIsEditDrawerOpen={setIsEditDrawerOpen}
            dockTreeOpen={dockTreeOpen}
            openFileFromTree={openFileFromTree}
          />
        ) : (
          <ModeFileList
            review={review}
            stagedGroups={stagedGroups}
            unstagedGroups={unstagedGroups}
            collapsedDirs={collapsedDirs}
            toggleDir={toggleDir}
            diffForStatusFile={diffForStatusFile}
            scheduleHoverPreview={scheduleHoverPreview}
            scheduleHoverClose={scheduleHoverClose}
            fileDecisionSummary={fileDecisionSummary}
          />
        )}

        {/* 右栏大空间 diff（仅 mode 变体；dock 为手风琴行内 diff） */}
        {!isDock && (
          <ModeDiffArea
            review={review}
            selectedFile={selectedFile}
            focusedHunk={focusedHunk}
            setIsEditDrawerOpen={setIsEditDrawerOpen}
          />
        )}
        </>)}
      </div>

      {/* BLOCK-28.9 — 底部提交条按需出现：有审阅决策才显示（单行紧凑条），
          无决策时隐藏底部输入框（用户反馈：不需要常驻输入框） */}
      {hasDecisions && (
        <ReviewCommitBox
          review={review}
          acceptedCount={acceptedCount}
          rejectedCount={rejectedCount}
          decisionCount={decisionCount}
          commitMsg={commitMsg}
          setCommitMsg={setCommitMsg}
          commitError={commitError}
          setCommitError={setCommitError}
          textareaRef={textareaRef}
          handleCommitConfirm={handleCommitConfirm}
        />
      )}

      {/* BLOCK-41 — staged 栏提交框：有暂存文件才出现（按需，单行 + ⌘Enter，空信息禁用） */}
      {review.historyView === 'changes' && stagedFiles.length > 0 && (
        <StagedCommitBox
          stagedFileCount={stagedFiles.length}
          stagedCommitMsg={stagedCommitMsg}
          setStagedCommitMsg={setStagedCommitMsg}
          stagedCommitError={stagedCommitError}
          setStagedCommitError={setStagedCommitError}
          handleStagedCommitGuarded={handleStagedCommitGuarded}
          stagedCommitting={stagedCommitting}
        />
      )}

      {/* 行内编辑抽屉（复用，非旧侧边抽屉） */}
      <CodeReviewDrawer
        isOpen={isEditDrawerOpen}
        onClose={() => {
          setIsEditDrawerOpen(false);
          // Refresh working tree so the diff reflects the saved content
          void review.refresh();
        }}
        filePath={review.selectedFilePath}
        workspacePath={null}
      />

      {/* UI-250/UI-255 — 文件行悬停浮动预览：只读 diff/内容 + 状态统计头（定位/尺寸自适应） */}
      {hoverPreview && (
        <HoverPreviewLayer
          hoverPreview={hoverPreview}
          diffForStatusFile={diffForStatusFile}
          review={review}
          cancelHoverTimers={cancelHoverTimers}
          scheduleHoverClose={scheduleHoverClose}
        />
      )}
    </div>
  );
}

import type { CommitSuccess } from './reviewModeHelpers';
