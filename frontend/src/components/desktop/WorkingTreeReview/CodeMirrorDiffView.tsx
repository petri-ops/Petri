import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';

import { CodeMirrorEditor } from '@/components/editor/CodeMirror/CodeMirrorEditor';
import type { DiffRevision, EditorApi } from '@/components/editor/CodeMirror/types';
import { getBridge } from '@/lib/desktopBridge';
import { createHunkControlsExtension, type HunkControlInfo } from './hunkControls';
import type { Hunk, HunkDecision } from './useWorkingTreeReview';

export interface CodeMirrorDiffViewProps {
  filePath: string;
  isBinary: boolean;
  /**
   * BLOCK-28 — git hunk 列表（与 useWorkingTreeReview.diff.files[].hunks 同源）。
   * 传入后渲染 hunk 悬浮 accept/reject 控件与滚动标记条。
   */
  hunks?: Hunk[];
  /**
   * BLOCK-28 — 与 hunks 等长的决策数组（null = pending）。
   * BLOCK-147 #1 — 决策键内容寻址后由 reviewModeHelpers.hunkDecisionList 生成。
   */
  hunkDecisions?: Array<HunkDecision | null>;
  /** BLOCK-28 — 悬浮控件 Accept 回调（hunkIndex 语义）。 */
  onAcceptHunk?: (hunkIndex: number) => void;
  /** BLOCK-28 — 悬浮控件 Reject 回调（hunkIndex 语义）。 */
  onRejectHunk?: (hunkIndex: number) => void;
  /**
   * BLOCK-147 #3 — 键盘流（↑↓/j/k）当前聚焦的 hunk 序号。
   * 变化时联动 scrollToLine（滚动 + pulse 高亮）并给焦点 hunk 控件/标记条
   * 持续高亮；缺省或 -1 表示无焦点（只读预览等场景）。
   */
  focusedHunkIndex?: number;
  /**
   * BLOCK-29 — 外部直接提供的 diff revision（提交历史只读查看）。
   * 提供时跳过 HEAD/WORKTREE 桥加载；hunk 控件仍由 onAccept/onReject 是否传入决定。
   */
  revisionOverride?: DiffRevision | null;
}

interface FileContentResult {
  ok: boolean;
  data?: { content: string; truncated?: boolean; deleted?: boolean; missing?: boolean };
  error?: string;
  message?: string;
}

export function CodeMirrorDiffView({
  filePath,
  isBinary,
  hunks,
  hunkDecisions,
  onAcceptHunk,
  onRejectHunk,
  revisionOverride,
  focusedHunkIndex = -1,
}: CodeMirrorDiffViewProps) {
  const [revision, setRevision] = useState<DiffRevision | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // BLOCK-50 — 工作区文件缺失的结构化兜底：deleted=HEAD 有（呈现删除 diff）；missing=彻底消失（占位）
  const [worktreeDeleted, setWorktreeDeleted] = useState(false);
  const [worktreeMissing, setWorktreeMissing] = useState(false);
  const apiRef = useRef<EditorApi | null>(null);
  // BLOCK-32 — 项目级审阅隔离：fileContent 消费当前项目工作区仓库
  const routeParams = useParams<{ projectId?: string }>();
  const projectId = routeParams.projectId;

  const diffKey = revisionOverride ? 'override' : (!filePath || isBinary ? 'none' : `${projectId ?? ''}::${filePath}`);
  const [prevDiffKey, setPrevDiffKey] = useState<string | null>(null);
  const [prevOverride, setPrevOverride] = useState(revisionOverride);
  if (prevDiffKey !== diffKey || prevOverride !== revisionOverride) {
    setPrevDiffKey(diffKey);
    setPrevOverride(revisionOverride);
    if (revisionOverride) {
      setRevision(revisionOverride);
      setError(null);
      setLoading(false);
    } else if (!filePath || isBinary) {
      setRevision(null);
      setError(null);
    } else {
      setLoading(Boolean(getBridge('workingTreeReview')));
      setError(null);
      setWorktreeDeleted(false);
      setWorktreeMissing(false);
      setRevision(null);
    }
  }

  useEffect(() => {
    if (revisionOverride || !filePath || isBinary) return;

    const bridge = getBridge('workingTreeReview');
    if (!bridge) return;

    let cancelled = false;

    const load = async (): Promise<void> => {
      const headResult = (await bridge.fileContent({
        path: filePath,
        ref: 'HEAD',
        projectId,
      })) as FileContentResult;

      const worktreeResult = (await bridge.fileContent({
        path: filePath,
        ref: 'WORKTREE',
        projectId,
      })) as FileContentResult;

      if (cancelled) return;

      if (!worktreeResult.ok) {
        setError(worktreeResult.message || worktreeResult.error || 'Failed to load working tree content.');
        return;
      }

      if (worktreeResult.data?.missing) {
        // BLOCK-50 — 工作区与 HEAD 均无此文件（历史残留）：占位而非报错
        setWorktreeMissing(true);
        return;
      }
      if (worktreeResult.data?.deleted) {
        // BLOCK-50 — 工作区已删除：modified 侧为空，diff 呈现全文删除
        setWorktreeDeleted(true);
      }

      setRevision({
        filePath,
        originalText: headResult.ok ? (headResult.data?.content ?? '') : '',
        modifiedText: worktreeResult.data?.content ?? '',
      });
    };

    load().catch((e: unknown) => {
      if (!cancelled) setError(e instanceof Error ? e.message : String(e));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => { cancelled = true; };
  }, [filePath, isBinary, revisionOverride, projectId]);

  // BLOCK-28 — hunk 控件信息（git hunk newStart 对齐 modified doc 行号）
  const totalLines = useMemo(
    () => (revision ? revision.modifiedText.split('\n').length : 0),
    [revision],
  );
  const hunkInfos = useMemo<HunkControlInfo[]>(
    () => (hunks ?? []).map((h, i) => ({
      hunkIndex: i,
      line: Math.max(1, Math.min(h.newStart || 1, Math.max(totalLines, 1))),
      decided: hunkDecisions?.[i] === 'accept' || hunkDecisions?.[i] === 'reject'
        ? hunkDecisions[i]
        : null,
      // BLOCK-147 #3 — 键盘流焦点态（持续高亮 + 滚动联动的落点）
      focused: i === focusedHunkIndex,
    })),
    [hunks, hunkDecisions, totalLines, focusedHunkIndex],
  );

  // BLOCK-147 #3 — focusedHunkIndex 变化 → scrollToLine 联动（滚动到焦点 hunk + pulse）。
  // revision 就绪前编辑器未挂载，进依赖等加载完成后补触发。
  useEffect(() => {
    if (focusedHunkIndex < 0 || !revision) return;
    const hunk = hunks?.[focusedHunkIndex];
    if (!hunk) return;
    const line = Math.max(1, Math.min(hunk.newStart || 1, Math.max(totalLines, 1)));
    try {
      // P2-1：nearest——焦点 hunk 已在可视区内时不重定心视口（防每次按键抖动）。
      apiRef.current?.scrollToLine({ line, highlight: true, y: 'nearest' });
    } catch { /* view 可能已销毁 */ }
  }, [focusedHunkIndex, hunks, revision, totalLines]);

  // BLOCK-28 — extraExtensions：hunk 悬浮控件（签名变化时插件内部刷新）
  const extraExtensions = useMemo(() => {
    if (!hunks || hunks.length === 0 || !onAcceptHunk || !onRejectHunk) return [];
    return [createHunkControlsExtension(
      () => hunkInfos,
      { onAccept: onAcceptHunk, onReject: onRejectHunk },
    )];
  }, [hunkInfos, onAcceptHunk, onRejectHunk]); // hunks 信息已由 hunkInfos 覆盖

  const jumpToHunk = (hunk: Hunk) => {
    const line = Math.max(1, Math.min(hunk.newStart || 1, Math.max(totalLines, 1)));
    try {
      apiRef.current?.scrollToLine({ line, highlight: true });
    } catch { /* view 可能已销毁 */ }
  };

  if (isBinary) {
    return <div className="wt-file-binary">二进制文件变更</div>;
  }

  if (loading) {
    return <div className="wt-diff-loading">差异加载中…</div>;
  }

  if (error) {
    return <div className="wt-diff-error" role="alert">{error}</div>;
  }

  // BLOCK-50 — 文件在 HEAD 与工作区均已不存在（历史残留条目）：占位而非报错
  if (worktreeMissing) {
    return <div className="wt-diff-missing">文件已不在工作区与 HEAD 中，无内容可展示。</div>;
  }

  if (!revision) return null;

  return (
    <div className="wt-diff-wrap">
      {worktreeDeleted && (
        <div className="wt-diff-deleted-note" role="note">工作区已删除此文件，以下为相对 HEAD 的删除 diff。</div>
      )}
      {hunks && hunks.length > 0 && (
        <div className="wt-diff-markers" role="navigation" aria-label="hunk positions">
          {hunks.map((h, i) => {
            const ratio = Math.max(0, Math.min(1, ((h.newStart || 1) - 0.5) / Math.max(totalLines, 1)));
            const decided = hunkDecisions?.[i];
            return (
              <button
                key={i}
                type="button"
                className={`wt-diff-marker${decided === 'accept' ? ' is-accepted' : decided === 'reject' ? ' is-rejected' : ''}${i === focusedHunkIndex ? ' is-focused' : ''}`}
                style={{ top: `${ratio * 100}%` }}
                title={`Hunk ${i + 1}（第 ${h.newStart} 行）`}
                aria-label={`跳转到 hunk ${i + 1}`}
                onClick={() => jumpToHunk(h)}
              />
            );
          })}
        </div>
      )}
      <CodeMirrorEditor
        ref={apiRef}
        value={revision.modifiedText}
        mode="inline-diff"
        diffRevision={revision}
        readonly={true}
        language={filePath}
        className="wt-cm-diff"
        extraExtensions={extraExtensions}
        diffOptions={{ collapseUnchanged: { margin: 3, minSize: 12 } }}
      />
    </div>
  );
}
