// ============================================================
// WorkspaceFilePreview — UI-305 P1 从 project-workspace.tsx 尾部整簇平移（原 2414-2874 行），
// 零行为变化；主文件按既有惯例再导出保持 '@/pages/project-workspace' 导入路径兼容。
// ============================================================
import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Icon } from '@/components/icons/Icon';
import { getToken } from '@/lib/authClient';
import { buildPreviewTable } from '@/lib/file-preview/buildPreviewTable';
import { Lightbox } from '@/components/ui/Lightbox';
import { SegmentBoundary } from '@/components/shell/SegmentBoundary';
import { codeLanguageForFile } from '@/components/ui/CodeHighlight';
import type { EditorApi } from '@/components/editor/CodeMirror/types';
import { TextViewer } from '@/components/viewers/TextViewer';
import { useTheme } from '@/themes/ThemeProvider';
import { formatPreviewText, extractProjectIdFromWorkspaceFileUrl } from '@/lib/previewFileUtils';
// BLOCK-334 P2 Slice A — 类型分派唯一源=viewerRegistry；Markdown/表格/HTML 渲染收敛到共享 viewer
import { resolveResultViewer } from '@/components/artifact-core/viewerRegistry';
import { MarkdownViewer } from '@/components/viewers/MarkdownViewer';
import mdStyles from '@/components/viewers/MarkdownViewer.module.css';
import { createMarkdownHostComponents } from '@/components/viewers/markdownComponents';
import { TableViewer } from '@/components/viewers/TableViewer';
import { HtmlViewer } from '@/components/viewers/HtmlViewer';
import { SpreadsheetViewer } from '@/components/viewers/SpreadsheetViewer';
import { meshFormatForPath } from '@/lib/meshAssets';
import { Model3DScene } from '@/components/work-surface/Model3DScene';
import {
  loadOfficePreview,
  revokeOfficePreviewBlobs,
  type OfficePreviewModel,
} from '@/lib/office-file-preview';
import styles from '../project-workspace.module.css';
import type { ActiveWorkspaceFile } from './types';
import { BinaryPreviewCard } from './BinaryPreviewCard';
import { OfficePreviewPane } from './OfficePreviewPane';
import { withReportTheme, detectOfficeKind, parseMdHeadings } from './helpers';
// BLOCK-219 Q6 — 工作区文件批注（PDF/图像）；进对话仍走唯一通道 copilotAsk
import { AnnotatableImagePane } from '@/components/annotations/AnnotatableImagePane';
import { AnnotatablePdfPane } from '@/components/annotations/AnnotatablePdfPane';
// BLOCK-254 P5 — 文本锚点批注：选区产生锚点，落库走同一条 annotation session
import { ConnectedAnnotationBar } from '@/components/annotations/ConnectedAnnotationBar';
import { useAnnotationSession } from '@/components/annotations/useAnnotationSession';
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import type { AnnotationScope, AnnotationTaskTarget } from '@/lib/annotations';
// BLOCK-246 C12 — 划词动作（selectionQuote 的第一个生产者）+ 动作条
import { SelectionActionBar } from '@/components/copilot/SimpleChat/SelectionActionBar';
import { usePreviewSelection } from './usePreviewSelection';
import { useWorkspaceFileSave } from './useWorkspaceFileSave';
import { WorkspaceMarkdownToc } from './WorkspaceMarkdownToc';
// BLOCK-342 W1 — 受治理 SVG 编辑器（viewerRegistry 的 svg-editor 适配器宿主）
import { SvgEditorViewer } from '@/components/svg-editor/SvgEditorViewer';
import { EMPTY_EDITOR_EXTENSIONS, FilePreviewSearchBar, LINE_WRAPPING_EXTENSIONS } from './FilePreviewSearchBar';
import type { PreviewToolbarControls } from './RightFileTreeToolbar';

interface WorkspaceFilePreviewProps {
  file: ActiveWorkspaceFile | null; refreshVersion: number; openError: string; opening: boolean; onOpen: () => void | Promise<void>; onDownload: () => void;
  onOpenFile?: (file: ActiveWorkspaceFile) => void; projectId?: string; onDirtyChange?: (dirty: boolean) => void; wordWrap?: boolean; searchTrigger?: number;
  onTextSnapshot?: (path: string, text: string | null) => void; hostedToolbar?: boolean; mdViewToggleSignal?: number; mdTocToggleSignal?: number; onPreviewControlsChange?: (path: string, controls: PreviewToolbarControls | null) => void;
}
export function WorkspaceFilePreview({ file, refreshVersion, openError, opening, onOpen, onDownload, onOpenFile, projectId, onDirtyChange, wordWrap = true, searchTrigger = 0, onTextSnapshot, hostedToolbar = false, mdViewToggleSignal = 0, mdTocToggleSignal = 0, onPreviewControlsChange }: WorkspaceFilePreviewProps): React.ReactElement {
  const { resolvedTheme } = useTheme();
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'unsupported' | 'error'>('idle');
  const [previewData, setPreviewData] = useState<string[][] | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [officePreview, setOfficePreview] = useState<OfficePreviewModel | null>(null);
  const [officeStatus, setOfficeStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  // BLOCK-20 — tracks the last-saved text so isDirty can compare against it
  const [textSaved, setTextSaved] = useState<string>('');
  // BLOCK-67 — ssh 远程保存的诚实错误面（409 冲突 / 断线 502）
  const [saveError, setSaveError] = useState<string>('');
  // BLOCK-21 — Markdown view toggle: 'edit' | 'preview'; resets on file switch
  const [mdView, setMdView] = useState<'edit' | 'preview'>('preview');
  // UI-400-6 — MD 预览左侧悬浮目录开关（默认展开，点击隐藏/再展开）
  const [tocOverride, setTocOverride] = useState<boolean | null>(null);
  const [narrowPreview, setNarrowPreview] = useState(false);
  const mdTocOpen = tocOverride ?? !narrowPreview;
  // BLOCK-42 — pending-scroll 消费侧挂载（跳转/pulse 联动）
  const editorApiRef = useRef<EditorApi | null>(null);
  const previewBodyRef = useRef<HTMLDivElement | null>(null);
  const { savedMtimeRef, handleSaveCurrent } = useWorkspaceFileSave({
    file,
    projectId,
    text,
    setSaveError,
    setTextSaved,
  });

  // BLOCK-334 P2 — 唯一分派源=viewerRegistry（office docx/pptx/odt/odp 不在其域，detectOfficeKind 先行）。
  // 例外：.scene3d.json 在注册表命中 model3d（SceneSpec 源真相），文件宿主按 json 文本预览（顶部已有「在 3D 模型打开」）。
  const isSceneSpec = /\.scene3d\.json$/i.test(file?.name || '');
  const viewerAdapter = file
    ? resolveResultViewer({ kind: 'file', fileName: file.name, preview: true }).adapter
    : 'binary';
  // BLOCK-342 W1 — .svg 走受治理编辑器（人鼠标键盘修正细节 + agent 走 svg_edit 同一套 op）
  const isSvgEditor = viewerAdapter === 'svg-editor';
  // BLOCK-342 方案 A — .svg 用缩略图（不挤右栏）；「在编辑器打开」才进入整窗编辑器
  const [svgEditorOpen, setSvgEditorOpen] = useState(false);
  const isImage = viewerAdapter === 'image';
  // item83 第5症：.glb/.gltf 点击即内嵌 3D，不再落二进制兜底页。
  const isModel3dFile = /\.(glb|gltf)$/i.test(file?.name || '');
  const isText = viewerAdapter === 'text';
  const isMarkdown = viewerAdapter === 'markdown';
  const isCsv = viewerAdapter === 'table';
  const isPdf = viewerAdapter === 'pdf';
  const isHtml = viewerAdapter === 'report';
  const isJson = viewerAdapter === 'json' || isSceneSpec;
  // Slice D — xlsx/xlsm 走两宿主唯一的 SpreadsheetViewer（多工作表 + 有界截断标注）；ods/numbers 仍走 office 库
  const isSpreadsheet = viewerAdapter === 'spreadsheet';
  const officeKind = isSpreadsheet ? null : detectOfficeKind(file?.name);
  const [spreadsheetReady, setSpreadsheetReady] = useState(false);
  const codeLanguage = codeLanguageForFile(file?.name);
  // 窄栏优先留给正文，用户手动切换后以其选择为准。
  useEffect(() => {
    const body = previewBodyRef.current;
    if (!isMarkdown || !body || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setNarrowPreview(entry.contentRect.width < 520);
    });
    observer.observe(body);
    return () => observer.disconnect();
  }, [isMarkdown]);
  const previewUrl = useMemo(() => {
    if (!file?.url) return '';
    const separator = file.url.includes('?') ? '&' : '?';
    return `${file.url}${separator}workspaceRevision=${refreshVersion}`;
  }, [file?.url, refreshVersion]);

  // BLOCK-219 Q6 — 工作区文件批注身份 = 项目 + 相对路径（无 revision 概念，如实不伪造）。
  const annotationScope: AnnotationScope | null = projectId && file?.path
    ? { projectId, surface: 'workspace-file', filePath: file.path }
    : null;
  const annotationTarget: AnnotationTaskTarget = {
    surface: 'workspace-file',
    filePath: file?.path ?? null,
    artifactName: file?.name ?? null,
  };
  const handleAnnotationAddToContext = useCallback((prompt: string) => {
    if (!prompt) return;
    // UI-612 — 加入上下文 = 只入 composer 草稿，用户按发送才启动任务。
    dispatchPetriEvent(petriEvents.copilotAsk, { prompt, compose: true });
  }, []);

  // BLOCK-52 P2 头部「引用到对话」按钮已随 BLOCK-74 用户裁决退役（图片引用行删除）。

  // 文件/预览键切换时在渲染期重置异步预览态与视图状态（替代 effect 内同步 setState，消级联渲染）。
  const isAsyncOffice = Boolean(file && officeKind);
  const isDirectReady = Boolean(file && (isImage || isPdf || isHtml || isSpreadsheet || isModel3dFile));
  const isTextReadable = Boolean(file && (isSvgEditor || isText || isCsv || isJson || isMarkdown));
  const syncStatus: 'idle' | 'ready' | 'unsupported' | null = !file
    ? 'idle'
    : isDirectReady
      ? 'ready'
      : (!officeKind && !isTextReadable)
        ? 'unsupported'
        : null;
  const loadKey = `${file?.path ?? ''}|${file?.name ?? ''}|${previewUrl}|${officeKind ?? ''}|${syncStatus ?? 'async'}`;
  const [prevLoadKey, setPrevLoadKey] = useState<string | null>(null);
  if (prevLoadKey !== loadKey) {
    setPrevLoadKey(loadKey);
    setText('');
    setPreviewData(null);
    setOfficePreview(null);
    setOfficeStatus(isAsyncOffice ? 'loading' : 'idle');
    setStatus(syncStatus ?? 'loading');
  }
  const [prevFilePath, setPrevFilePath] = useState(file?.path);
  const [searchOpen, setSearchOpen] = useState(false);
  const [prevSearchTrigger, setPrevSearchTrigger] = useState(searchTrigger);
  const [prevMdViewSignal, setPrevMdViewSignal] = useState(mdViewToggleSignal);
  const [prevMdTocSignal, setPrevMdTocSignal] = useState(mdTocToggleSignal);
  if (prevFilePath !== file?.path) { setPrevFilePath(file?.path); setTextSaved(''); setSpreadsheetReady(false); setMdView('preview'); setTocOverride(null); setSearchOpen(false); }
  if (prevSearchTrigger !== searchTrigger) { setPrevSearchTrigger(searchTrigger); if (searchTrigger > 0) setSearchOpen(true); }
  if (prevMdViewSignal !== mdViewToggleSignal) { setPrevMdViewSignal(mdViewToggleSignal); if (mdViewToggleSignal > 0 && isMarkdown && status === 'ready') setMdView((v) => (v === 'edit' ? 'preview' : 'edit')); }
  if (prevMdTocSignal !== mdTocToggleSignal) { setPrevMdTocSignal(mdTocToggleSignal); if (mdTocToggleSignal > 0 && isMarkdown && status === 'ready' && mdView === 'preview') setTocOverride(!mdTocOpen); }

  useEffect(() => {
    if (!file || syncStatus !== null) return undefined;
    let cancelled = false;
    if (officeKind) {
      loadOfficePreview({
        url: previewUrl,
        name: file.name,
        authToken: getToken() || undefined,
      })
        .then((model) => {
          if (cancelled) return;
          setOfficePreview(model);
          setOfficeStatus(model.fallback ? 'error' : 'ready');
          setStatus(model.fallback ? 'unsupported' : 'ready');
        })
        .catch(() => {
          if (cancelled) return;
          setOfficePreview(null);
          setOfficeStatus('error');
          setStatus('unsupported');
        });
      return () => { cancelled = true; revokeOfficePreviewBlobs(); };
    }
    fetch(previewUrl, { cache: 'no-store' })
      .then((resp) => {
        if (!resp.ok) throw new Error('preview failed');
        return resp.text();
      })
      .then((body) => {
        if (cancelled) return;
        if (isCsv) {
          setPreviewData(buildPreviewTable(body, file.name, { maxRows: 200 }));
          setStatus('ready');
          return;
        }
        const clipped = body.length > 120_000
          ? `${body.slice(0, 120_000)}\n\n... 文件较大，仅预览前 120KB`
          : body;
        // BLOCK-42 P4：打开文件时同步保存基线。此前 textSaved 恒为 ''，
        // 文本/JSON/markdown 文件一打开就误报「有未保存修改」（BLOCK-20 遗留缺陷，
        // 实机走查暴露）。基线=打开时的格式化内容，恢复语义不变（回退到已加载内容）。
        const formatted = formatPreviewText(file.name, clipped);
        setText(formatted);
        setTextSaved(formatted);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => { cancelled = true; };
  }, [file, isCsv, officeKind, previewUrl, syncStatus]);

  // BLOCK-20 — 文件切换时重置保存基准 ref
  useEffect(() => {
    savedMtimeRef.current = null;
  }, [file?.path, savedMtimeRef]);

  // UI-400-6 补——目录条目仍由源码解析（上）；跳转改经 mdPreviewRef 直接查 h1-h3。
  // 原实现按字面量类名 `.workspaceMarkdownPreview` 查 DOM，CSS Modules 会把类名哈希成
  // `workspaceMarkdownPreview_xxxx`（dist 实测），选择器零匹配 → 点击目录毫无反应（用户实报）。
  // ref 查询不依赖类名字面量，与解析顺序（渲染后 h1-h3 即源码 ATX 顺序）天然对齐。
  const mdPreviewRef = useRef<HTMLDivElement | null>(null);
  const mdTocItems = useMemo(
    () => (isMarkdown && mdView === 'preview' && status === 'ready' ? parseMdHeadings(text) : []),
    [isMarkdown, mdView, status, text]
  );
  const jumpToMdHeading = useCallback((index: number) => {
    const nodes = mdPreviewRef.current?.querySelectorAll('h1, h2, h3');
    nodes?.[index]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  // BLOCK-74 修复（UI-323 回归）：自动保存 effect 与 Ctrl+S 回调必须在 `if (!file)` 提前返回
  // 之前注册——否则无文件 → 打开文件的首次渲染 Hook 数从 N 变 N+2，React 抛
  // "Rendered more hooks" 导致整窗白屏（实机点击 md 复现）。
  const fallbackKind: 'csv' | 'pdf' | 'html' | 'json' | 'markdown' | 'image' | 'text' | 'binary' | 'svg' | 'model3d' =
    isModel3dFile ? 'model3d'
    : isSvgEditor ? 'svg'
    : isSceneSpec || isJson ? 'json'
    : isCsv ? 'csv'
    : isPdf ? 'pdf'
    : isHtml ? 'html'
    : isMarkdown ? 'markdown'
    : isImage ? 'image'
    : isText ? 'text'
    : 'binary';

  // BLOCK-74 — 自动保存：文本族编辑停顿 1.2s 后自动落盘（保存链不变：local IPC / ssh REST + D3 冲突诚实面）。
  // 成功静默（自动保存心智：无声 = 已保存），失败红字 alert 保留（见下方 saveError 渲染）。
  useEffect(() => {
    if (status !== 'ready') return;
    if (text === textSaved) return;
    if (!(fallbackKind === 'markdown' || fallbackKind === 'text' || fallbackKind === 'json')) return;
    const timer = window.setTimeout(() => { void handleSaveCurrent(); }, 1200);
    return () => window.clearTimeout(timer);
  }, [status, text, textSaved, fallbackKind, handleSaveCurrent]);

  // BLOCK-74 — Ctrl/Cmd+S 立即保存 + UI-841 Ctrl/Cmd+F 文件内搜索
  const handlePreviewKeyDown = useCallback((e: React.KeyboardEvent) => {
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && key === 's') { e.preventDefault(); if (text !== textSaved) void handleSaveCurrent(); }
    else if ((e.ctrlKey || e.metaKey) && key === 'f' && status === 'ready' && (fallbackKind === 'markdown' || fallbackKind === 'text' || fallbackKind === 'json')) { e.preventDefault(); setSearchOpen(true); }
  }, [text, textSaved, handleSaveCurrent, status, fallbackKind]);

  // BLOCK-246 C12 — 选区生产者：CodeMirror 面走 EditorApi（有行号），Markdown
  // 渲染视图走 window.getSelection（无行号，如实留空）。动作结果就地提示。
  const [selectionNotice, setSelectionNotice] = useState<string | null>(null);
  const readEditorSelection = useCallback(
    () => editorApiRef.current?.getSelection() ?? null,
    [],
  );
  // BLOCK-254 P5 — 文本锚点批注只在文本族面初始化：图片/PDF 面走各自的
  // AnnotatableImagePane / AnnotatablePdfPane，避免同一 scope 被拉两次。
  // BLOCK-254 P7 — Office 文本面（docx/pptx/odt/odp/xlsx）也能批注：锚点是段落/行序号，
  // 不是版面坐标，所以和文本族共用同一个 workspace-file scope。
  const officeAnnotatable = officeStatus === 'ready' && Boolean(officePreview && !officePreview.fallback);
  const spreadsheetAnnotatable = isSpreadsheet && spreadsheetReady;
  const textAnnotationScope: AnnotationScope | null =
    fallbackKind === 'text' || fallbackKind === 'json' || fallbackKind === 'markdown' || officeAnnotatable || spreadsheetAnnotatable
      ? annotationScope
      : null;
  const textAnnotation = useAnnotationSession({
    scope: textAnnotationScope,
    target: annotationTarget,
  });

  const previewSelection = usePreviewSelection({
    containerRef: previewBodyRef,
    projectId,
    filePath: file?.path,
    fileName: file?.name,
    // 只有代码/JSON 面才按围栏渲染；Markdown 预览的选区保持原来的引用块形状。
    language: fallbackKind === 'text' ? (codeLanguage || undefined) : fallbackKind === 'json' ? 'json' : undefined,
    getEditorSelection: readEditorSelection,
    onNotice: setSelectionNotice,
    // 选区动作条「批注」的唯一出口：打开评论输入，保存仍由 session 落库。
    onAnnotate: textAnnotation.beginAnchor,
  });

  const isCopyableText = status === 'ready' && (fallbackKind === 'text' || fallbackKind === 'json' || fallbackKind === 'markdown');
  const supportsWordWrap = status === 'ready' && (fallbackKind === 'text' || fallbackKind === 'json' || (fallbackKind === 'markdown' && mdView === 'edit'));
  const hasMdToc = isMarkdown && status === 'ready' && mdView === 'preview' && mdTocItems.length > 0;
  const wrapExt = wordWrap ? LINE_WRAPPING_EXTENSIONS : EMPTY_EDITOR_EXTENSIONS;
  useEffect(() => {
    if (!file?.path || !onTextSnapshot) return undefined;
    onTextSnapshot(file.path, isCopyableText ? text : null);
    return () => onTextSnapshot(file.path, null);
  }, [file?.path, isCopyableText, onTextSnapshot, text]);
  useEffect(() => {
    if (!file?.path || !onPreviewControlsChange) return undefined;
    onPreviewControlsChange(file.path, { supportsWordWrap, isMarkdownReady: isMarkdown && status === 'ready', mdView, hasMdToc, mdTocOpen });
    return () => onPreviewControlsChange(file.path, null);
  }, [file?.path, hasMdToc, isMarkdown, mdTocOpen, mdView, onPreviewControlsChange, status, supportsWordWrap]);
  const dirty = !!file && status === 'ready' && text !== textSaved;
  const onDirtyChangeRef = useRef(onDirtyChange);
  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange;
  });
  useEffect(() => {
    onDirtyChangeRef.current?.(dirty);
  }, [dirty]);

  if (!file) {
    return (
      <div className={styles.workspacePreviewEmpty}>
        <Icon name="file" size={18} />
        <span>选择一个文本、图片或 PDF 文件预览</span>
      </div>
    );
  }

  return (
    // BLOCK-222 Q9 — 预览段独立兜底：单个文件解析出异形数据不该让整块工作区白掉
    <SegmentBoundary
      segment="workspace-preview"
      resetKey={previewUrl || file?.path || ''}
      title="预览没能渲染出来"
      description="文件仍在磁盘上，只是这一段预览出错。可以重试，或用系统应用打开。"
    >
    <div className={styles.workspacePreview}>
      {openError && <div className={styles.workspacePreviewError}>{openError}</div>}
      {/* UI-654 — SceneSpec/网格文件预览直接转右栏 3D 模型，不再要求去 3D 页手动导入 */}
      {projectId && file && (/\.scene3d\.json$/i.test(file.name) || meshFormatForPath(file.name)) ? (
        <div className={styles.workspacePreviewActions} data-testid="workspace-preview-3d-actions">
          <button
            type="button"
            className={styles.workspacePreviewOpen}
            title={/\.scene3d\.json$/i.test(file.name)
              ? '在右栏「3D 模型」打开这个场景'
              : '在右栏「3D 模型」预览这个网格（仅几何）'}
            onClick={() => dispatchPetriEvent(petriEvents.model3dOpen, /\.scene3d\.json$/i.test(file.name)
              ? { projectId, scenePath: file.path, label: file.name }
              : { projectId, meshPath: file.path, label: file.name })}
          >
            <Icon name="layers" size={13} />
            {/\.scene3d\.json$/i.test(file.name) ? '在 3D 模型打开' : '在 3D 模型预览'}
          </button>
        </div>
      ) : null}
      <FilePreviewSearchBar open={searchOpen && isCopyableText} text={text} isMarkdownPreview={fallbackKind === 'markdown' && mdView === 'preview'} editorApiRef={editorApiRef} mdPreviewRef={mdPreviewRef} onClose={() => setSearchOpen(false)} />
      <div
        className={`${styles.workspacePreviewBody}${isMarkdown && status === 'ready' && mdView === 'preview' ? ` ${hostedToolbar ? styles.workspacePreviewBodyMdHosted : styles.workspacePreviewBodyMd}` : ''}`}
        ref={previewBodyRef}
        onKeyDown={handlePreviewKeyDown}
        onMouseUp={previewSelection.capture}
        onKeyUp={previewSelection.capture}
      >
        {selectionNotice && (
          <div className={styles.workspaceSelectionNotice} role="status" data-testid="preview-selection-notice">
            {selectionNotice}
          </div>
        )}
        {status === 'loading' && <p className={styles.panelEmpty}>加载预览…</p>}
        {status === 'error' && <p className={styles.panelEmpty}>预览失败</p>}
        {/* item83 第5症：GLB/GLTF 点击即内嵌 3D；系统打开/下载降为 viewer 内次级操作。 */}
        {status === 'ready' && fallbackKind === 'model3d' && (
          <div data-testid="workspace-file-3d-preview">
            <div style={{ height: 320 }}>
              <React.Suspense fallback={<div>加载 3D 渲染…</div>}>
                <Model3DScene
                  view={null}
                  viewAngle="iso"
                  modelUrl={previewUrl}
                  modelFormat={/\.gltf$/i.test(file?.name || '') ? 'gltf' : 'glb'}
                  projectId={projectId}
                />
              </React.Suspense>
            </div>
            <div className={styles.workspacePreviewActions}>
              <button type="button" className={styles.workspacePreviewOpen} onClick={() => void onOpen()}>
                系统应用打开
              </button>
              <button type="button" className={styles.workspacePreviewOpen} onClick={onDownload}>
                下载副本
              </button>
            </div>
          </div>
        )}
        {status === 'unsupported' && !officePreview && (
          <BinaryPreviewCard
            file={file}
            opening={opening}
            onOpen={() => void onOpen()}
            onDownload={onDownload}
          />
        )}
        {status === 'unsupported' && officePreview && officePreview.fallback && (
          <BinaryPreviewCard
            file={file}
            opening={opening}
            onOpen={() => void onOpen()}
            onDownload={onDownload}
            reason={officePreview.fallback.reason}
          />
        )}
        {officeStatus === 'loading' && (
          <p className={styles.panelEmpty}>解析 {file.name} 的内容…</p>
        )}
        {officeStatus === 'ready' && officePreview && !officePreview.fallback && (
          <>
            <OfficePreviewPane
              preview={officePreview}
              onAssetOpen={setLightboxSrc}
              /* BLOCK-254 P7 — Office 没有版面几何：批注锚在段落/表格行序号上，
                 宽度变化不影响复现；回调把序号 + 段落原文交给同一个批注会话。 */
              onAnnotateParagraph={(paragraphIndex, quote) => textAnnotation.beginAnchor({
                kind: 'text-range',
                unit: 'paragraph',
                startLine: paragraphIndex + 1,
                endLine: paragraphIndex + 1,
                startColumn: null,
                endColumn: null,
                quote,
                language: null,
              })}
              onAnnotateRow={(rowIndex, quote) => textAnnotation.beginAnchor({
                kind: 'text-range',
                unit: 'row',
                startLine: rowIndex + 1,
                endLine: rowIndex + 1,
                startColumn: null,
                endColumn: null,
                quote,
                language: null,
              })}
            />
            <p className={styles.resultAnnotationUnavailable} data-testid="annotation-unavailable-hint">
              {officePreview.sheet
                ? '表格批注锚在行号上：点行首「批注」即可（不改原始文件）'
                : '文档批注锚在段落序号上：点段落左侧「批注」即可（不改原始文件）'}
            </p>
          </>
        )}
        {status === 'ready' && fallbackKind === 'svg' && projectId && file ? (
          /* BLOCK-342 方案 A — 右栏只放缩略图（不挤右栏）；整窗编辑器由下方 modal 承载。
             缩略图复用 image 渲染管线，保证「瞄一眼」场景零成本。 */
          <div className={styles.svgThumbCard} data-testid="svg-editor-thumb-card">
            <img className={styles.svgThumb} src={previewUrl} alt={file.name} />
            <button
              type="button"
              className={styles.svgThumbOpen}
              data-action="open-svg-editor"
              onClick={() => setSvgEditorOpen(true)}
            >
              在编辑器打开
            </button>
          </div>
        ) : null}
        {svgEditorOpen && projectId && file ? (
          /* 整窗编辑器：fixed 覆盖标题栏以下全窗（模态档，见 .svgEditorModal），从右栏一键进入/退出 */
          <div className={styles.svgEditorModal} data-testid="svg-editor-modal" data-petri-layer="modal">
            <div className={styles.svgEditorModalBar}>
              <span>图形编辑器 · {file.name}</span>
              <button
                type="button"
                className={styles.svgEditorModalClose}
                data-action="close-svg-editor"
                onClick={() => setSvgEditorOpen(false)}
              >
                关闭编辑器
              </button>
            </div>
            <SvgEditorViewer projectId={projectId} filePath={file.path} name={file.name} defaultExpanded />
          </div>
        ) : null}
        {status === 'ready' && fallbackKind === 'image' && (
          /* BLOCK-74 — 图片头部「引用到对话」行随用户裁决移除；BLOCK-219 Q6 加批注宿主 */
          <AnnotatableImagePane
            src={previewUrl}
            alt={file.name}
            onOpenImage={() => setLightboxSrc(previewUrl)}
            scope={annotationScope}
            target={annotationTarget}
            onAddToContext={handleAnnotationAddToContext}
          />
        )}
        {status === 'ready' && fallbackKind === 'pdf' && (
          /* UI-400-1 — Electron 内置 PDF 查看器结构性损坏（chrome://resources 被扩展
             CSP 拦截），改 pdfjs-dist 本地渲染；依赖只经由 WorkspacePdfPreview 一层
             BLOCK-219 Q6 — 逐页批注层经 AnnotatablePdfPane 注入 */
          <AnnotatablePdfPane
            url={previewUrl}
            name={file.name}
            scope={annotationScope}
            target={annotationTarget}
            onAddToContext={handleAnnotationAddToContext}
          />
        )}
        {status === 'ready' && fallbackKind === 'html' && (
          /* BLOCK-334 P2 — HtmlViewer；主题参数由宿主算好传 src。
             静态 html 与交互式 html（three.js/WebGL 3D，如 3d-demo.html/pelican.html）共用此 viewer：
             空 sandbox="" 禁掉全部脚本 → 3D 黑屏 + 转圈，故放行 allow-scripts。
             刻意不加 allow-same-origin：保持 opaque origin，iframe 内脚本碰不到主应用 DOM/凭据，
             也拿不到同源 fetch/XHR 能力（本地主权 · 隔离边界）。 */
          <HtmlViewer
            src={withReportTheme(previewUrl, resolvedTheme)}
            title={file.name}
            className={styles.workspaceHtmlIframe}
            sandbox="allow-scripts"
          />
        )}
        {status === 'ready' && isSpreadsheet && (
          /* BLOCK-334 P2 Slice D — xlsx/xlsm：与结果壳同一 SpreadsheetViewer（多工作表切换 + 有界截断标注），
             行级批注锚在行号（BLOCK-254 P7 语义不变） */
          <>
            <SpreadsheetViewer
              url={previewUrl}
              name={file.name}
              authToken={getToken() || undefined}
              onLoaded={() => setSpreadsheetReady(true)}
              onAnnotateRow={(rowIndex, quote) => textAnnotation.beginAnchor({
                kind: 'text-range',
                unit: 'row',
                startLine: rowIndex + 1,
                endLine: rowIndex + 1,
                startColumn: null,
                endColumn: null,
                quote,
                language: null,
              })}
            />
            <p className={styles.resultAnnotationUnavailable} data-testid="annotation-unavailable-hint">
              表格批注锚在行号上：点行尾「批注」即可（不改原始文件）
            </p>
          </>
        )}
        {status === 'ready' && fallbackKind === 'csv' && previewData && previewData.length > 0 && (
          /* BLOCK-334 P2 — TableViewer（clipped：40 行截断 + 外部工具提示） */
          <TableViewer
            rows={previewData}
            mode="clipped"
            clipRows={40}
            classNames={{ root: styles.workspaceCsvPreview, hint: styles.workspaceCsvHint }}
          />
        )}
        {status === 'ready' && fallbackKind === 'markdown' && mdView === 'preview' && (
          <MarkdownViewer
            source={{ kind: 'text', text }}
            name={file.name}
            bodyRef={mdPreviewRef}
            className={`${mdStyles.markdownBody} ${styles.workspaceMarkdownPreview}${mdTocOpen && mdTocItems.length > 0 ? ` ${styles.workspaceMarkdownPreviewTocGutter}` : ''}`}
            components={createMarkdownHostComponents({
              currentFilePath: file.path,
              projectId: projectId || extractProjectIdFromWorkspaceFileUrl(file.url),
              onOpenWorkspaceFile: onOpenFile
                ? (linked) => onOpenFile(linked)
                : undefined,
              onOpenExternalUrl: projectId
                ? (url) => dispatchPetriEvent(petriEvents.browserOpen, { url })
                : undefined,
              onOpenImage: setLightboxSrc,
            })}
          />
        )}
        {status === 'ready' && fallbackKind === 'markdown' && mdView === 'edit' && (
          /* BLOCK-42 — pending-scroll 消费侧挂载：textarea → CodeMirror（跳转/pulse 联动） */
          <TextViewer
            filePath={file.path}
            value={text}
            language="markdown"
            readonly={false}
            className={styles.workspaceCodeEditor}
            onChange={setText}
            editorRef={editorApiRef}
            extraExtensions={wrapExt}
          />
        )}
        {((status === 'ready' && (fallbackKind === 'text' || fallbackKind === 'json' || isMarkdown)) || officeAnnotatable || spreadsheetAnnotatable) && (
          /* BLOCK-254 P5 — 文本族面的批注条：选区产生待填锚点后才出现输入框，
             无批注/无待填时整条不渲染（UI-624：不再常驻空输入与禁用按钮）。
             新增批注由选区动作条的「批注」触发。 */
          <ConnectedAnnotationBar
            mode="text"
            session={textAnnotation}
            canAnnotate={Boolean(annotationScope)}
            unavailableReason="缺少文件路径，无法保存批注。"
            onAddToContext={handleAnnotationAddToContext}
          />
        )}
        {status === 'ready' && fallbackKind === 'text' && (
          /* BLOCK-42 — 同上：文本/代码预览切 CodeMirror */
          <TextViewer
            filePath={file.path}
            value={text}
            language={file.name}
            readonly={false}
            className={styles.workspaceCodeEditor}
            onChange={setText}
            editorRef={editorApiRef}
            extraExtensions={wrapExt}
          />
        )}
        {status === 'ready' && fallbackKind === 'json' && (
          /* BLOCK-42 — 同上：JSON 预览切 CodeMirror */
          <TextViewer
            filePath={file.path}
            value={text}
            language="json"
            readonly={false}
            className={styles.workspaceCodeEditor}
            onChange={setText}
            editorRef={editorApiRef}
            extraExtensions={wrapExt}
          />
        )}
      </div>
      {/* UI-323 加映（用户裁决 2026-09-10）：编辑/预览切换收为右上角悬浮图标，工具条行整体退役——
          预览态铅笔进编辑，编辑态眼睛回渲染；保存失败红字条悬浮顶部（仅出错时出现，不再占常驻行） */}
      {!hostedToolbar && isMarkdown && status === 'ready' && (
        <button type="button" className={styles.workspaceMdViewToggle} onClick={() => setMdView(mdView === 'edit' ? 'preview' : 'edit')} aria-pressed={mdView === 'edit'} aria-label={mdView === 'edit' ? '预览' : '编辑'} title={mdView === 'edit' ? '预览' : '编辑'} data-testid="md-view-toggle"><Icon name={mdView === 'edit' ? 'eye' : 'pencil'} size={14} /></button>
      )}
      {saveError && (isMarkdown || fallbackKind === 'text' || fallbackKind === 'json') && <div className={styles.workspaceSaveErrorStrip} role="alert" data-testid="ssh-save-error">{saveError}</div>}
      {/* UI-400-6 补——目录开关贴左上角与所控面板同列（用户裁决）；正文经 TocGutter 预留左侧
          空间 + 顶部 46px 安全带，浮层与钮带均不遮挡正文 */}
      {isMarkdown && status === 'ready' && mdView === 'preview' && mdTocItems.length > 0 && (
        <WorkspaceMarkdownToc open={mdTocOpen} items={mdTocItems} onToggle={() => setTocOverride(!mdTocOpen)} onJump={jumpToMdHeading} hideToggle={hostedToolbar} />
      )}
      {previewSelection.selection && (
        <SelectionActionBar
          actions={previewSelection.actions}
          x={previewSelection.selection.x}
          y={previewSelection.selection.y}
          onPick={(id) => { void previewSelection.pick(id); }}
        />
      )}
      {lightboxSrc && <Lightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />}
    </div>
    </SegmentBoundary>
  );
}
