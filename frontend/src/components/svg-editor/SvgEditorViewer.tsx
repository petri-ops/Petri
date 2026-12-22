/**
 * SvgEditorViewer.tsx — BLOCK-342 W1 受治理 SVG 编辑器宿主。
 *
 * 语义边界（plan §2/§3）：
 *  - 人改的就是真值文件：每个手势折算成白名单 op，保存时一次性提交后端 span 引擎写盘
 *    （before-hash 冲突检测：期间外部改过 ⇒ svg_hash_mismatch，绝不覆盖）。
 *  - 撤销/重做是**未保存修改**的视图回退（已保存历史的回滚走结果面版本链，不在 W1）。
 *  - 载入前脱敏只作用于视图（script / foreignObject / on 事件属性 / javascript: 链接）；真值不被编辑器删除。
 */

import * as React from 'react';
import { workspaceFileUrlFor } from '@/lib/previewFileUtils';
import { inkscapeAction, inkscapeStatus, type InkscapeStatus } from '@/lib/svgEditClient';
import button from '../ui/controls/button.module.css';
import { SvgEditorCanvas } from './SvgEditorCanvas';
import {
  extractPaletteFromMarkup,
  readAttrs,
  parseStyleAttr,
  type DrawTool,
  type StyleSnapshot,
} from './svgEditorInspector';
import { petriEvents, subscribePetriEvent } from '@/lib/events';
import {
  findByPath,
  keyToCommand,
  pathKey,
  zoomAtPoint,
  clampScale,
  type SvgOp,
} from './svgEditorModel';
import styles from './SvgEditorViewer.module.css';
import layout from './SvgEditorLayout.module.css';
import {
  fitImageBox,
  imageInsertOp,
  isSafeImageDataUrl,
  validateAssetRefPath,
  validateEmbedFile,
  assetRefInsertOp,
} from './svgEditorImage';
import {
  COMMANDS,
  decodePath,
  type SvgEditorViewerProps,
  type SvgLayerRow,
  type SvgProposalState,
  type SvgTextEditState,
} from './svgEditorViewerHelpers';
import { useSvgEditorDocument } from './useSvgEditorDocument';
import { useSvgEditorRevisions } from './useSvgEditorRevisions';
import { useSvgEditorGradient } from './useSvgEditorGradient';
import { useSvgEditorExport } from './useSvgEditorExport';
import { useSvgEditorSelectionActions } from './useSvgEditorSelectionActions';
import { SvgEditorStageBars } from './SvgEditorStageBars';
import { SvgEditorToolbar, SvgEditorTextEdit } from './SvgEditorToolbar';
import { SvgEditorLayersPanel } from './SvgEditorLayersPanel';
import { SvgEditorInspectorPanel } from './SvgEditorInspectorPanel';
import { usePanelVisibility } from './usePanelVisibility'; // W9-08

export type { SvgEditorViewerProps } from './svgEditorViewerHelpers';

export function SvgEditorViewer({
  defaultExpanded = false,
  onExitExpanded, projectId, filePath, name, active = true }: SvgEditorViewerProps) {
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  // 切片3 图片嵌入：隐藏 file input（工具栏「图片」按钮触发）
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  // BLOCK-344 资产路径引用：输入项目内相对路径 → 校验在档 → 引用模式 insert（真值存相对路径）
  const [assetPathInput, setAssetPathInput] = React.useState<string | null>(null);
  // 文档状态机（载入/提交/撤销重做/保存/改动分组/重建回放）
  const {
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
    revertGroups: revertDocumentGroups,
    undo,
    redo,
    save,
  } = useSvgEditorDocument({ projectId, filePath, hostRef });
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [scale, setScale] = React.useState(1);
  // W9-08 — 面板可见性状态簇下沉为 hook（4 个 useState 减为 1 个 hook 调用）
  const panel = usePanelVisibility(defaultExpanded === true);
  const {
    paletteOpen, setPaletteOpen,
    inspectorOpen, setInspectorOpen,
    layersOpen, setLayersOpen,
    expanded, setExpanded,
  } = panel;
  // W2/W3/W4 — 绘制工具 / 选中属性 / 文档色板 / 样式剪贴板 / 行内文字编辑
  const [tool, setTool] = React.useState<DrawTool>('select');
  const [selectedProps, setSelectedProps] = React.useState<Record<string, string>>({});
  const [styleClip, setStyleClip] = React.useState<StyleSnapshot | null>(null);
  // W4 逐元素取舍：磁盘真值基线 + 当前差异清单
  // 交互：右栏空间有限 —— 分区折叠（默认只开「图形属性」），整栏可收，工具栏可收
  // 默认全收起：先给画布空间，用户点开才占用（用户裁决：默认收起而非占位）
  // 宿主为全屏 modal 时初始即全宽（否则在窄预览区里三卡+右栏放不下）
  const [textEdit, setTextEdit] = React.useState<SvgTextEditState | null>(null);
  // P1.4 内联样式行（单选时采集；编辑走 set_style op）
  const [styleRows, setStyleRows] = React.useState<Array<{ name: string; value: string }>>([]);
  // UI-682 — 底排（图层|修订历史）高度：把手拖拽驱动（clamp 140–420，会话内生效不落盘）
  const [row2Height, setRow2Height] = React.useState(196);
  // UI-685 — 图形属性栏宽度：左缘把手拖拽驱动（clamp 220–420，会话内生效不落盘）
  const [inspectorWidth, setInspectorWidth] = React.useState(272);
  // 切片5 Inkscape 协处理探针（挂载即查，缺席诚实灰化）
  const [inkscape, setInkscape] = React.useState<InkscapeStatus | null>(null);
  // 切片6 提案幽灵：agent svg_edit propose 结果（previewMarkup + ops），路径匹配当前文件才收
  const [proposal, setProposal] = React.useState<SvgProposalState | null>(null);

  // 历史预览 / 修订历史 / 版本对比（只读，不改真值、不进 pendingOps）
  const {
    preview,
    setPreview,
    revisions,
    compare,
    setCompare,
    openRevision,
    openCompare,
    refreshRevisions,
  } = useSvgEditorRevisions({ projectId, filePath, setNotice });

  React.useEffect(() => {
    let cancelled = false;
    inkscapeStatus(projectId)
      .then((st) => { if (!cancelled) setInkscape(st); })
      .catch(() => { if (!cancelled) setInkscape({ available: false, bin: null, source: null, hint: '探针不可达（后端未就绪？）' }); });
    return () => { cancelled = true; };
  }, [projectId]);

  // 切片6 提案订阅：path 匹配当前文件才收（校验 markup/ops 形态，不猜）
  React.useEffect(() => {
    const off = subscribePetriEvent(petriEvents.svgProposal, (detail) => {
      if (!detail || detail.path !== filePath) return;
      if (typeof detail.previewMarkup !== 'string' || detail.previewMarkup === '') return;
      if (!Array.isArray(detail.ops) || detail.ops.length === 0) return;
      setProposal({ markup: detail.previewMarkup, ops: detail.ops as SvgOp[] });
      setNotice('收到 agent 提案：已在画布上叠加 ghost，可逐项接受');
    });
    return off;
  }, [filePath, setNotice]);

  const handleOpsCommitted = React.useCallback((ops: SvgOp[], opts?: { keepSelection?: boolean }) => {
    commit(ops, currentMarkup());
    if (!opts?.keepSelection) setSelected(new Set());
  }, [commit, currentMarkup]);

  /** 切片2 基础钢笔：insert op 落定 → commit + 回选择工具。 */
  const handlePenCommit = React.useCallback((op: SvgOp) => {
    commit([op], currentMarkup());
    setTool('select');
    setNotice('已插入 <path>；⌘S 保存到文件');
  }, [commit, currentMarkup, setNotice]);

  /**
   * 切片3 图片嵌入：本地文件 → 安全校验 → data URL → 自然尺寸适配 → 白名单 insert op。
   * 边界（裁决留档见 svgEditorImage.ts）：只收 PNG/JPEG/GIF/WebP ≤2MB；拒 SVG 与外链。
   */
  const embedImageFile = React.useCallback((file: File) => {
    const check = validateEmbedFile(file);
    if (!check.ok) { setNotice(`图片未嵌入：${check.reason}`); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!isSafeImageDataUrl(dataUrl)) { setNotice('图片未嵌入：读取结果不是安全形态'); return; }
      const probe = new Image();
      probe.onload = () => {
        const box = fitImageBox(probe.naturalWidth, probe.naturalHeight);
        const op = imageInsertOp(dataUrl, box);
        if (!op) { setNotice('图片未嵌入：data URL 校验失败'); return; }
        commit([op], currentMarkup());
        setNotice(`已嵌入图片（${box.width}×${box.height}）；⌘S 保存到文件`);
      };
      probe.onerror = () => setNotice('图片未嵌入：文件无法解码为位图');
      probe.src = dataUrl;
    };
    reader.onerror = () => setNotice('图片未嵌入：文件读取失败');
    reader.readAsDataURL(file);
  }, [commit, currentMarkup, setNotice]);

  /** BLOCK-344 引用模式：校验在档（探 workspaceFileUrlFor）→ assetRefInsertOp（真值存相对路径）。 */
  const insertAssetRef = React.useCallback(async (relPath: string) => {
    const check = validateAssetRefPath(relPath);
    if (!check.ok) { setNotice(`引用未创建：${check.reason}`); return; }
    const url = workspaceFileUrlFor(projectId, relPath);
    try {
      const probe = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10_000) });
      const type = probe.headers.get('content-type') || '';
      if (!probe.ok) { setNotice(`引用未创建：文件不存在（${relPath}）`); return; }
      if (!/^image\//.test(type)) { setNotice(`引用未创建：目标不是图片（${type}）`); return; }
      const op = assetRefInsertOp(relPath, { x: 20, y: 20, width: 160, height: 120 });
      if (!op) { setNotice('引用未创建：路径校验失败'); return; }
      commit([op], currentMarkup());
      setNotice(`已创建图片引用（${relPath}）；⌘S 保存到文件`);
    } catch (caught) {
      setNotice(`引用未创建：${caught instanceof Error ? caught.message : String(caught)}`);
    }
  }, [commit, currentMarkup, projectId, setNotice]);

  /** 切片5 Inkscape 协处理动作：before-sha 守卫（协处理器不绕过治理），成功后重载视图。 */
  const runInkscape = React.useCallback((action: string) => {
    if (state.status !== 'ready' || saving) return;
    setSaving(true);
    inkscapeAction({ projectId, path: filePath, action, beforeSha256: state.baseSha })
      .then((result) => {
        setNotice(result.description || `Inkscape ${action} 完成`);
        return load();
      })
      .catch((runError: unknown) => {
        setError(runError instanceof Error ? runError.message : String(runError));
      })
      .finally(() => setSaving(false));
  }, [filePath, load, projectId, saving, setError, setNotice, setSaving, state]);

  /** 切片6 提案接受：接受全部剩余 op（一次 commit）或逐项接受单个 op；拒绝=整单清除。 */
  const acceptProposal = React.useCallback((only?: number) => {
    if (!proposal) return;
    const ops = only === undefined ? proposal.ops : [proposal.ops[only]];
    const rest = only === undefined ? [] : proposal.ops.filter((_, i) => i !== only);
    commit(ops, currentMarkup());
    setProposal(rest.length > 0 ? { ...proposal, ops: rest } : null);
    setNotice(`已接受提案改动（${ops.length} 项）；⌘S 保存到文件`);
  }, [commit, currentMarkup, proposal, setNotice]);
  const rejectProposal = React.useCallback(() => {
    setProposal(null);
    setNotice('已拒绝该提案（未应用任何 op）');
  }, [setNotice]);

  const {
    renderCheck,
    setRenderCheck,
    runRenderCheck,
    downloadSvg,
    downloadPng,
    askRenderCheck,
  } = useSvgEditorExport({ filePath, currentMarkup, pendingOps, setNotice });

  const {
    newStyleName,
    setNewStyleName,
    applyAttr,
    handleDrawBox,
    openTextEditor,
    askAgent,
    copyStyle,
    pasteStyle,
    applyAlign,
    deleteSelected,
    duplicateSelected,
    reorder,
    toggleLayerVisibility,
    handleSelectionAction,
    commitStyleProp,
    addStyleProp,
    nudge,
  } = useSvgEditorSelectionActions({
    filePath,
    rootEl,
    selected,
    setSelected,
    tool,
    setTool,
    selectedProps,
    setSelectedProps,
    styleClip,
    setStyleClip,
    styleRows,
    setStyleRows,
    setTextEdit,
    commit,
    currentMarkup,
    setNotice,
  });

  /** 选中变化：同时刷新属性面板与文档色板（都在事件里读活视图，渲染期不读 ref/DOM）。 */
  const syncSelection = React.useCallback((next: Set<string>) => {
    setSelected(next);
    // 点图片内容（选中元素）= 用户进入编辑：图层与属性一起展开（用户裁决）
    if (next.size > 0) {
      setInspectorOpen(true);
      setLayersOpen(true);
    }
    const root = rootEl();
    const first = next.size > 0 ? Array.from(next)[0] : null;
    const el = root && first !== null ? findByPath(root, decodePath(first)) : null;
    setSelectedProps(readAttrs(el));
    setStyleRows(selected.size === 1 || (next.size === 1 && el !== null) ? parseStyleAttr(el?.getAttribute('style')) : []);
    setTextEdit(null);
    refreshRevisions();
  }, [refreshRevisions, rootEl, selected, setInspectorOpen, setLayersOpen, setSelected, setSelectedProps, setStyleRows, setTextEdit]);

  const revertGroups = React.useCallback((removeIndexes: ReadonlySet<number>) => (
    revertDocumentGroups(removeIndexes, preview !== null)
  ), [preview, revertDocumentGroups]);

  /** 适应窗口：重置为 contain 全览基准（UI-681 起画布填满、svg 自动 contain，scale=1 即适应；不改文档）。 */
  const fitToView = React.useCallback(() => {
    setScale(1);
  }, []);

  React.useEffect(() => {
    if (!active) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      const command = keyToCommand(event);
      if (!command) return;
      if (command.type === 'escape') { setSelected(new Set()); setPaletteOpen(false); return; }
      if (command.type === 'palette') { event.preventDefault(); setPaletteOpen((open) => !open); return; }
      if (command.type === 'undo') { event.preventDefault(); undo(); return; }
      if (command.type === 'redo') { event.preventDefault(); redo(); return; }
      if (command.type === 'save') { event.preventDefault(); void save(); return; }
      if (command.type === 'delete') { event.preventDefault(); deleteSelected(); return; }
      if (command.type === 'duplicate') { event.preventDefault(); duplicateSelected(); return; }
      if (command.type === 'nudge') { event.preventDefault(); nudge(command.dx, command.dy); return; }
      if (command.type === 'order') { event.preventDefault(); reorder(command.direction); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, deleteSelected, duplicateSelected, nudge, redo, reorder, save, setPaletteOpen, undo]);

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    setScale((current) => zoomAtPoint(current, event.deltaY));
  };

  // 文档色板：随 markup 纯计算（渲染期零 DOM/ref 访问）
  const docPalette = React.useMemo(() => extractPaletteFromMarkup(markup), [markup]);

  const {
    docGradients,
    selectedGradient,
    gradKind,
    setGradKind,
    gradDir,
    setGradDir,
    gradFrom,
    setGradFrom,
    gradTo,
    setGradTo,
    createGradient,
    applyGradient,
    editGradientStop,
  } = useSvgEditorGradient({
    markup,
    selected,
    selectedProps,
    rootEl,
    commit,
    currentMarkup,
    setSelectedProps,
    setNotice,
  });

  const layerRows: SvgLayerRow[] = preview
    ? preview.elements.filter((el) => el.path.length <= 3).slice(0, 300)
    : state.status === 'ready'
      ? state.inspect.elements.filter((el) => el.path.length <= 3).slice(0, 300)
      : [];

  // P3 图层可见性：从活文档纯派生隐藏集合（不读 DOM ref，渲染期零副作用）。
  const hiddenLayerKeys = React.useMemo(() => {
    const keys = new Set<string>();
    const parsed = new DOMParser().parseFromString(markup || '<svg xmlns="http://www.w3.org/2000/svg" />', 'image/svg+xml').documentElement;
    const walk = (el: Element, path: number[]) => {
      const styleHidden = parseStyleAttr(el.getAttribute('style')).some((s) => s.name === 'display' && s.value.trim() === 'none');
      if (styleHidden || el.getAttribute('display') === 'none') keys.add(pathKey(path));
      Array.from(el.children).forEach((child, i) => walk(child, [...path, i]));
    };
    walk(parsed, []);
    return keys;
  }, [markup]);

  // 属性面板数据源=后端 inspect（渲染期不读 DOM ref；删除/移动后以保存后的重新 inspect 为准）
  const selectedRows = state.status === 'ready'
    ? state.inspect.elements
      .filter((el) => selected.has(pathKey(el.path)))
      .slice(0, 20)
      .map((el) => ({
        key: pathKey(el.path),
        label: el.id ? `#${el.id}` : `<${el.tag}>`,
        tag: el.tag,
        attrCount: el.attrCount,
        pathLabel: `[${el.path.join(',')}]`,
      }))
    : [];

  // 命令面板只存 id/label（渲染期不持有含 ref 访问的闭包），分发在事件里做
  const runCommand = React.useCallback((id: string) => {
    switch (id) {
      case 'save': void save(); break;
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'delete': deleteSelected(); break;
      case 'duplicate': duplicateSelected(); break;
      case 'up': reorder('up'); break;
      case 'down': reorder('down'); break;
      case 'reload': void load(); break;
      default: break;
    }
  }, [deleteSelected, duplicateSelected, load, redo, reorder, save, undo]);

  const toggleExpanded = React.useCallback(() => {
    setExpanded((prev) => !prev);
    if (expanded && onExitExpanded) onExitExpanded();
  }, [expanded, onExitExpanded, setExpanded]);

  const handleInsertAssetRef = React.useCallback((relPath: string) => {
    void insertAssetRef(relPath);
  }, [insertAssetRef]);

  return (
    <div
      className={expanded ? `${layout.expanded} ${styles.viewer}` : styles.viewer}
      data-testid="svg-editor-viewer"
      data-file={filePath}
      data-expanded={expanded ? '1' : '0'}
    >
      <header className={styles.header}>
        <div className={styles.title}>
          <strong className={styles.name}>{name || filePath}</strong>
          <span className={styles.path}>{filePath}</span>
        </div>
        <div className={styles.actions}>
          <button type="button" className={button.ghost} onClick={() => setScale((s) => clampScale(s / 1.2))} title="缩小">−</button>
          <span className={styles.zoom} data-testid="svg-editor-zoom">{Math.round(scale * 100)}%</span>
          <button type="button" className={button.ghost} onClick={() => setScale((s) => clampScale(s * 1.2))} title="放大">+</button>
          <button type="button" className={button.ghost} onClick={undo} disabled={history.length === 0} title="撤销">撤销</button>
          <button type="button" className={button.ghost} onClick={redo} disabled={future.length === 0} title="重做">重做</button>
          <button type="button" className={button.ghost} onClick={deleteSelected} disabled={selected.size === 0} title="删除">删除</button>
          <button type="button" className={button.ghost} onClick={duplicateSelected} disabled={selected.size === 0} title="复制">复制</button>
          <button
            type="button"
            className={button.primary}
            onClick={() => { void save(); }}
            disabled={saving || pendingOps.length === 0}
            data-testid="svg-editor-save"
          >
            {saving ? '保存中…' : `保存${pendingOps.length > 0 ? `（${pendingOps.length}）` : ''}`}
          </button>
          <span
            className={styles.status}
            data-testid="svg-editor-status"
            data-state={saving ? 'saving' : pendingOps.length > 0 ? 'dirty' : 'saved'}
            title="实时预览只改视图；点「保存」（⌘S）才提交到文件"
          >
            {saving
              ? '保存中…'
              : pendingOps.length > 0
                ? `● 未保存 ${pendingOps.length} 项改动 · 实时预览中，⌘S 确认写盘`
                : `✓ 已保存${state.status === 'ready' ? ` · ${state.baseSha.slice(0, 8)}` : ''}`}
          </span>
        </div>
      </header>

      {state.status === 'loading' ? <div className={styles.note} data-testid="svg-editor-state">载入 SVG 中…</div> : null}
      {state.status === 'failed' ? (
        <div className={styles.fallback} data-testid="svg-editor-state">
          <strong>SVG 编辑器不可用</strong>
          <span>{state.reason}</span>
          <button type="button" className={button.ghost} onClick={() => { void load(); }}>重试</button>
        </div>
      ) : null}

      {state.status === 'ready' ? (
        <div
          className={layout.body}
          data-layers={layersOpen ? '1' : '0'}
          data-inspector={inspectorOpen ? '1' : '0'}
          style={{ '--svg-inspector-w': `${inspectorWidth}px` } as React.CSSProperties}
        >
          <div className={layout.leftCol} style={{ '--svg-row2': `${row2Height}px` } as React.CSSProperties}>
          {!layersOpen ? (
            <button type="button" className={styles.railToggle} data-action="expand-layers" style={{ left: 10 }} title="展开图层">
              图层
            </button>
          ) : null}
          {!inspectorOpen ? (
            <button type="button" className={styles.railToggle} data-action="expand-inspector" style={{ right: 10 }} title="展开图形属性">
              属性
            </button>
          ) : null}

          <div className={layout.stage} onWheel={handleWheel}>
            <SvgEditorStageBars
              compare={compare}
              onCompareOpacityChange={(opacity) => setCompare((prev) => (prev ? { ...prev, opacity } : prev))}
              onCloseCompare={() => setCompare(null)}
              renderCheck={renderCheck}
              onAskRenderCheck={askRenderCheck}
              onCloseRenderCheck={() => setRenderCheck(null)}
              proposal={proposal}
              onAcceptProposal={acceptProposal}
              onRejectProposal={rejectProposal}
              removed={state.removed}
            />
            <SvgEditorToolbar
              expanded={expanded}
              onToggleExpanded={toggleExpanded}
              onFitToView={fitToView}
              onDownloadSvg={downloadSvg}
              onDownloadPng={downloadPng}
              tool={tool}
              onToolChange={setTool}
              fileInputRef={fileInputRef}
              onEmbedImage={embedImageFile}
              assetPathInput={assetPathInput}
              onAssetPathInputChange={setAssetPathInput}
              onInsertAssetRef={handleInsertAssetRef}
              onRenderCheck={runRenderCheck}
            />
            {textEdit ? (
              <SvgEditorTextEdit
                textEdit={textEdit}
                onChange={setTextEdit}
                onApply={(path, value) => {
                  commit([{ op: 'set_text', target: { path }, text: value }], currentMarkup());
                  setTextEdit(null);
                }}
                onCancel={() => setTextEdit(null)}
              />
            ) : null}
            <SvgEditorCanvas
              markup={preview ? preview.markup : markup}
              scale={scale}
              selected={selected}
              hostRef={hostRef}
              onSelectionChange={syncSelection}
              onOpsCommitted={preview ? () => {} : handleOpsCommitted}
              tool={tool}
              onDrawBox={handleDrawBox}
              onPenCommit={handlePenCommit}
              onNotice={setNotice}
              onEmbedImage={embedImageFile}
              proposalMarkup={proposal?.markup || null}
              onSelectionAction={preview ? undefined : handleSelectionAction}
              compareMarkup={compare?.markup || null}
              compareOpacity={compare?.opacity}
            />

          </div>

            <SvgEditorLayersPanel
              layersOpen={layersOpen}
              onCollapseLayers={() => setLayersOpen(false)}
              inspectTotal={state.inspect.total}
              layerRows={layerRows}
              selected={selected}
              syncSelection={syncSelection}
              onClearTextEdit={() => setTextEdit(null)}
              rootEl={rootEl}
              hiddenLayerKeys={hiddenLayerKeys}
              toggleLayerVisibility={toggleLayerVisibility}
              revisions={revisions}
              onOpenRevision={openRevision}
              onOpenCompare={openCompare}
              row2Height={row2Height}
              onRow2HeightChange={setRow2Height}
            />
          </div>

          <SvgEditorInspectorPanel
            inspectorOpen={inspectorOpen}
            onCollapseInspector={() => setInspectorOpen(false)}
            inspectorWidth={inspectorWidth}
            onInspectorWidthChange={setInspectorWidth}
            selected={selected}
            selectedRows={selectedRows}
            selectedProps={selectedProps}
            applyAttr={applyAttr}
            applyAlign={applyAlign}
            openTextEditor={openTextEditor}
            copyStyle={copyStyle}
            pasteStyle={pasteStyle}
            styleClip={styleClip}
            askAgent={askAgent}
            styleRows={styleRows}
            commitStyleProp={commitStyleProp}
            newStyleName={newStyleName}
            onNewStyleNameChange={setNewStyleName}
            addStyleProp={addStyleProp}
            docGradients={docGradients}
            gradKind={gradKind}
            onGradKindChange={setGradKind}
            gradDir={gradDir}
            onGradDirChange={setGradDir}
            gradFrom={gradFrom}
            onGradFromChange={setGradFrom}
            gradTo={gradTo}
            onGradToChange={setGradTo}
            createGradient={createGradient}
            applyGradient={applyGradient}
            editGradientStop={editGradientStop}
            selectedGradient={selectedGradient}
            inkscape={inkscape}
            saving={saving}
            runInkscape={runInkscape}
            changeGroups={changeGroups}
            revertGroups={revertGroups}
            preview={preview}
            onExitPreview={() => setPreview(null)}
            docPalette={docPalette}
          />
        </div>
      ) : null}

      {notice ? <div className={styles.notice} role="status" data-testid="svg-editor-notice">{notice}</div> : null}
      {error ? <div className={styles.error} role="alert" data-testid="svg-editor-error">{error}</div> : null}

      {paletteOpen ? (
        <div className={styles.palette} data-testid="svg-editor-palette">
          <div className={styles.paletteTitle}>命令（Esc 关闭）</div>
          <ul className={styles.paletteList}>
            {COMMANDS.map((command) => (
              <li key={command.id}>
                <button
                  type="button"
                  className={styles.paletteItem}
                  onClick={() => { setPaletteOpen(false); runCommand(command.id); }}
                >
                  {command.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
