/**
 * useSvgEditorRevisions.ts — 修订历史读取 / 只读预览 / 洋葱皮对比状态。
 * 自 SvgEditorViewer.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取行为不变）。
 */

import * as React from 'react';
import { listSvgRevisions, readSvgRevision, type SvgRevisionEntry } from '@/lib/svgEditClient';
import { sanitizeSvgForView } from './svgEditorModel';
import type { SvgCompareState, SvgPreviewState } from './svgEditorViewerHelpers';

export function useSvgEditorRevisions({
  projectId,
  filePath,
  setNotice,
}: {
  projectId: string;
  filePath: string;
  setNotice: (message: string | null) => void;
}) {
  const [preview, setPreview] = React.useState<SvgPreviewState | null>(null);
  const [revisions, setRevisions] = React.useState<SvgRevisionEntry[]>([]);
  const [compare, setCompare] = React.useState<SvgCompareState | null>(null);

  /** 点历史条目：只读预览那一版（画布与图层树都切过去，不改真值、不进 pendingOps）。 */
  const openRevision = React.useCallback((item: { file: string; at: string }) => {
    void readSvgRevision({ projectId, path: filePath, revision: item.file })
      .then((content) => {
        const view = sanitizeSvgForView(content.text);
        setPreview({ revision: item.file, at: item.at, markup: view.ok ? (view.markup || '') : '', elements: content.elements });
      })
      .catch((error: unknown) => {
        setNotice(`读取历史快照失败：${error instanceof Error ? error.message : String(error)}`);
      });
  }, [filePath, projectId, setNotice]);

  /** P2.1 版本对比：读取修订版 → 洋葱皮叠加（不改真值、不进 pendingOps）。 */
  const openCompare = React.useCallback((item: { file: string; at: string }) => {
    void readSvgRevision({ projectId, path: filePath, revision: item.file })
      .then((content) => {
        const view = sanitizeSvgForView(content.text);
        if (!view.ok) { setNotice(`对比失败：快照无法解析（${view.error}）`); return; }
        setCompare({ revision: item.file, at: item.at, markup: view.markup || '', opacity: 0.5 });
        setNotice(`版本对比中：${item.file.slice(-24)}（拖滑杆调透明度）`);
      })
      .catch((error: unknown) => {
        setNotice(`读取快照失败：${error instanceof Error ? error.message : String(error)}`);
      });
  }, [filePath, projectId, setNotice]);

  const refreshRevisions = React.useCallback(() => {
    void listSvgRevisions({ projectId, path: filePath, limit: 30 })
      .then((list) => setRevisions(list))
      .catch((revisionError: unknown) => {
        setRevisions([]);
        setNotice(`修订历史读取失败：${revisionError instanceof Error ? revisionError.message : String(revisionError)}`);
      });
  }, [filePath, projectId, setNotice]);

  return {
    preview,
    setPreview,
    revisions,
    compare,
    setCompare,
    openRevision,
    openCompare,
    refreshRevisions,
  };
}
