/**
 * useSvgEditorDocument.ts — SVG 编辑器文档状态机（载入/提交/撤销重做/保存/改动分组/重建回放）。
 * 自 SvgEditorViewer.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取行为不变）。
 */

import * as React from 'react';
import { editSvgFile, SvgEditError } from '@/lib/svgEditClient';
import type { SvgOp } from './svgEditorModel';
import { splitOpGroups } from './svgChangeList';
import {
  applyOpsToDom,
  fetchSvgDocument,
  type HistoryEntry,
  type LoadedDocument,
  type LoadState,
} from './svgEditorViewerHelpers';

export function useSvgEditorDocument({
  projectId,
  filePath,
  hostRef,
}: {
  projectId: string;
  filePath: string;
  hostRef: React.MutableRefObject<HTMLDivElement | null>;
}) {
  const markupRef = React.useRef('');
  const opsRef = React.useRef<SvgOp[]>([]);
  // UI-663 撤销重建：磁盘重建后待按序回放的剩余 op（effect 里消费一次即清）
  const rebuildOpsRef = React.useRef<SvgOp[] | null>(null);

  const [state, setState] = React.useState<LoadState>({ status: 'loading' });
  const [markup, setMarkup] = React.useState('');
  const [pendingOps, setPendingOps] = React.useState<SvgOp[]>([]);
  const [history, setHistory] = React.useState<HistoryEntry[]>([]);
  const [future, setFuture] = React.useState<HistoryEntry[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const rootEl = React.useCallback((): SVGSVGElement | null => {
    const host = hostRef.current;
    return host ? (host.querySelector('svg')) : null;
  }, [hostRef]);

  // 事件回调需要「最新值」而闭包可能陈旧，故用镜像 ref；同步在 effect 里做（不在渲染期写 ref）。
  React.useEffect(() => {
    markupRef.current = markup;
    opsRef.current = pendingOps;
  }, [markup, pendingOps]);

  // UI-663：磁盘重建后的剩余 op 回放（markup 落 DOM 后消费一次；空清单=纯回磁盘，零回放）
  React.useEffect(() => {
    const replay = rebuildOpsRef.current;
    if (!replay || state.status !== 'ready') return;
    rebuildOpsRef.current = null;
    if (replay.length === 0) return;
    const root = rootEl();
    if (!root) return;
    applyOpsToDom(root, replay);
    const next = root.outerHTML;
    markupRef.current = next;
    setMarkup(next);
  }, [markup, rootEl, state.status]);

  /** 把一次成功的载入结果落到组件状态（只在异步回调/事件里调用，不在 effect 同步段调用）。 */
  const applyLoaded = React.useCallback((doc: LoadedDocument) => {
    setMarkup(doc.markup);
    markupRef.current = doc.markup;
    setState({ status: 'ready', inspect: doc.inspect, baseSha: doc.inspect.sha256, removed: doc.removed });
    setPendingOps([]);
    setHistory([]);
    setFuture([]);
    setSaving(false);
    setError(null);
    setNotice(null);
  }, []);

  const applyFailed = React.useCallback((loadError: unknown) => {
    setState({ status: 'failed', reason: loadError instanceof Error ? loadError.message : String(loadError) });
  }, []);

  const load = React.useCallback(() => {
    setState({ status: 'loading' });
    setError(null);
    setNotice(null);
    return fetchSvgDocument(projectId, filePath).then(applyLoaded).catch(applyFailed);
  }, [applyFailed, applyLoaded, filePath, projectId]);

  React.useEffect(() => {
    let cancelled = false;
    fetchSvgDocument(projectId, filePath)
      .then((doc) => { if (!cancelled) applyLoaded(doc); })
      .catch((error: unknown) => { if (!cancelled) applyFailed(error); });
    return () => { cancelled = true; };
  }, [applyFailed, applyLoaded, filePath, projectId]);

  const commit = React.useCallback((ops: SvgOp[], nextMarkup: string) => {
    if (ops.length === 0) return;
    // 先落到活视图（即时渲染），再从 DOM 序列化真值——只 setMarkup 不动 DOM 会导致「保存了才生效」
    const root = rootEl();
    if (root) applyOpsToDom(root, ops);
    const resolvedMarkup = root ? root.outerHTML : nextMarkup;
    setHistory((prev) => [...prev, { markup: markupRef.current, opsLen: opsRef.current.length }]);
    setFuture([]);
    setPendingOps((prev) => [...prev, ...ops]);
    markupRef.current = resolvedMarkup;
    setMarkup(resolvedMarkup);
    setNotice(null);
    setError(null);
  }, [rootEl]);

  const currentMarkup = React.useCallback((): string => rootEl()?.outerHTML || markupRef.current, [rootEl]);

  // UI-663 改动清单：由 pendingOps + history 的 opsLen 快照直接切组（语义 diff = op 列表本身，
  // 不做「磁盘文本 vs 视图序列化」的反序列化比对——两轮实机空清单的根因，见 plan §9）。
  const changeGroups = React.useMemo(
    () => splitOpGroups(pendingOps, history.map((entry) => entry.opsLen)),
    [pendingOps, history],
  );

  /**
   * UI-663 撤销：移除指定组 → 磁盘真值重建视图 → 按序回放剩余 op。
   * 快照栈（history/future）跨重建不可延续，如实清空；预览态先退出再撤销。
   */
  const revertGroups = React.useCallback(async (removeIndexes: ReadonlySet<number>, isPreviewing: boolean) => {
    if (state.status !== 'ready' || saving) return;
    if (isPreviewing) { setNotice('正在预览历史版本——退出预览后再撤销改动'); return; }
    const remainingOps = changeGroups
      .filter((group) => !removeIndexes.has(group.index))
      .flatMap((group) => group.ops);
    try {
      const doc = await fetchSvgDocument(projectId, filePath);
      rebuildOpsRef.current = remainingOps;
      applyLoaded(doc);
      setPendingOps(remainingOps);
      setNotice(remainingOps.length > 0 ? `已撤销，回放剩余 ${remainingOps.length} 项改动（未保存）` : '已撤销，视图回到磁盘真值');
    } catch (revertError: unknown) {
      rebuildOpsRef.current = null;
      setNotice(`撤销失败：${revertError instanceof Error ? revertError.message : String(revertError)}`);
    }
  }, [applyLoaded, changeGroups, filePath, projectId, saving, state]);

  const undo = React.useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const entry = prev[prev.length - 1];
      setFuture((f) => [...f, { markup: markupRef.current, opsLen: opsRef.current.length }]);
      setPendingOps((ops) => ops.slice(0, entry.opsLen));
      markupRef.current = entry.markup;
      setMarkup(entry.markup);
      return prev.slice(0, -1);
    });
  }, []);

  const redo = React.useCallback(() => {
    setFuture((prev) => {
      if (prev.length === 0) return prev;
      const entry = prev[prev.length - 1];
      setHistory((h) => [...h, { markup: markupRef.current, opsLen: opsRef.current.length }]);
      setPendingOps((ops) => ops.slice(0, entry.opsLen));
      markupRef.current = entry.markup;
      setMarkup(entry.markup);
      return prev.slice(0, -1);
    });
  }, []);

  const save = React.useCallback(async () => {
    if (state.status !== 'ready' || saving) return;
    if (opsRef.current.length === 0) {
      setNotice('没有待保存的修改（零操作零 diff）。');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await editSvgFile({
        projectId,
        path: filePath,
        ops: opsRef.current,
        apply: true,
        beforeSha256: state.baseSha,
      });
      setNotice(result.changed ? `已保存：${result.semanticDiff.length} 个操作（after ${result.afterSha256.slice(0, 8)}）` : '本次修改未产生字节变化，文件未被写入。');
      await load();
    } catch (saveError) {
      if (saveError instanceof SvgEditError && saveError.code === 'svg_hash_mismatch') {
        setError('文件在编辑期间被外部修改，已阻止覆盖。请重新载入后再改（人的修改优先）。');
      } else {
        setError(saveError instanceof Error ? saveError.message : String(saveError));
      }
    } finally {
      setSaving(false);
    }
  }, [filePath, load, projectId, saving, state]);

  // 宿主共享画布容器引用（由组件传入）；文档 hook 的 DOM 读取都经它。
  return {
    state,
    markup,
    pendingOps,
    history,
    future,
    saving,
    notice,
    setNotice,
    error,
    setError,
    setSaving,
    rootEl,
    load,
    commit,
    currentMarkup,
    changeGroups,
    revertGroups,
    undo,
    redo,
    save,
  };
}
