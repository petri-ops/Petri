// HOST-REFACTOR-F3 — ResultArtifactShell 预览体（原 renderPreview + unavailablePreview 原样外迁，零行为变化）。
// JSX/文案/DOM/交互/状态全部沿用调用方传入值；组件边界不改变渲染结果。
import React from 'react';
import { Icon } from '@/components/icons/Icon';
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import styles from '@/pages/project-workspace.module.css';
import type { ResultArtifactRecord } from '@/lib/result-manifest';
import type { ArtifactRevision } from '@/components/artifact-core/resultStudioClient';
import type { ResultViewerAdapter } from '@/components/artifact-core/resultSurface';
import type { ArtifactInteractionManifest, ArtifactSelection } from '@/lib/artifact-selection';
import type { ResultTableQuery } from '@/lib/result-studio-interaction-client';
import type { EditorApi } from '@/components/editor/CodeMirror/types';
import { createResultMarkdownComponents } from '@/components/viewers/markdownComponents';
import { MarkdownViewer } from '@/components/viewers/MarkdownViewer';
import { TableViewer } from '@/components/viewers/TableViewer';
import { HtmlViewer } from '@/components/viewers/HtmlViewer';
import { TextViewer } from '@/components/viewers/TextViewer';
import { SpreadsheetViewer } from '@/components/viewers/SpreadsheetViewer';
import { Model3DResultViewer } from '../Model3DResultViewer';
import { VideoResultViewer } from '../VideoResultViewer';
import { ScientificInteractionViewer } from '@/components/artifact-core/ScientificInteractionViewer';
import { resolveResultArtifactUrl } from '@/components/artifact-core/resultSurface';
import {
  AnnotatedResultPdf,
  AnnotationUnavailableNote,
  ResultImagePreview,
  type ResultAnnotationProps,
} from './resultAnnotation';
import { ViewerExportAction } from './ViewerExportAction';
import type { PreviewAvailability } from './types';

export interface ResultPreviewProps {
  selectedArtifact: ResultArtifactRecord | null;
  showInteractiveViewer: boolean;
  boundInteractionManifest: ArtifactInteractionManifest | null;
  lang: 'r' | 'python';
  viewedRevision: ArtifactRevision | null;
  jobId: string;
  hasJob: boolean;
  projectId: string;
  selectedArtifactName: string;
  selectedArtifactLabel: string;
  selectedArtifactUrl: string;
  boundInteractionBackingTable: ResultTableQuery | null;
  boundArtifactSelection: ArtifactSelection | null;
  handleSelectionChange: (next: ArtifactSelection | null) => void;
  unavailablePreview: React.ReactNode;
  viewerAdapter: ResultViewerAdapter;
  previewAvailabilityKey: string;
  previewRetryVersion: number;
  conversationId: string | null;
  onAskAgent: (prompt: string, options?: { compose?: boolean }) => void;
  onLightbox: () => void;
  onOpenImage: (url: string) => void;
  onImageLoad: () => void;
  onImageError: () => void;
  annotationProps: ResultAnnotationProps;
  artifacts: ResultArtifactRecord[];
  buildUrl: (name: string) => string;
  previewLoading: boolean;
  previewText: string | null;
  previewData: string[][] | null;
  csvPreviewPage: number;
  setCsvPreviewPage: React.Dispatch<React.SetStateAction<number>>;
  shellEditorRef: React.RefObject<EditorApi | null>;
  viewerFallbackReasonCode: string | undefined;
  active: boolean;
}

export function ResultPreview({
  selectedArtifact,
  showInteractiveViewer,
  boundInteractionManifest,
  lang,
  viewedRevision,
  jobId,
  hasJob,
  projectId,
  selectedArtifactName,
  selectedArtifactLabel,
  selectedArtifactUrl,
  boundInteractionBackingTable,
  boundArtifactSelection,
  handleSelectionChange,
  unavailablePreview,
  viewerAdapter,
  previewAvailabilityKey,
  previewRetryVersion,
  conversationId,
  onAskAgent,
  onLightbox,
  onOpenImage,
  onImageLoad,
  onImageError,
  annotationProps,
  artifacts,
  buildUrl,
  previewLoading,
  previewText,
  previewData,
  csvPreviewPage,
  setCsvPreviewPage,
  shellEditorRef,
  viewerFallbackReasonCode,
  active,
}: ResultPreviewProps): React.ReactElement {
  if (!selectedArtifact) {
    return <div className={styles.resultPreviewPlaceholder}>未发现可预览的结果文件</div>;
  }
  if (showInteractiveViewer && boundInteractionManifest) {
    return (
      <ScientificInteractionViewer
        language={lang}
        jobId={viewedRevision?.toolJobId || jobId}
        artifactName={selectedArtifactName}
        manifest={boundInteractionManifest}
        backingTable={boundInteractionBackingTable}
        selection={boundArtifactSelection}
        onSelectionChange={(next) => void handleSelectionChange(next)}
      />
    );
  }
  if (unavailablePreview) return <>{unavailablePreview}</>;
  if (viewerAdapter === 'report' && selectedArtifactUrl) {
    return (
      <HtmlViewer
        className={styles.resultReportPreview}
        src={selectedArtifactUrl}
        title={selectedArtifactLabel || selectedArtifact.name}
        sandbox="allow-same-origin"
      />
    );
  }
  if (viewerAdapter === 'image' && selectedArtifactUrl) {
    return (
      <ResultImagePreview
        key={`${previewAvailabilityKey}:${previewRetryVersion}`}
        url={selectedArtifactUrl}
        alt={selectedArtifactLabel || selectedArtifact.name}
        name={selectedArtifactName}
        projectId={projectId}
        artifact={{
          toolJobId: viewedRevision?.toolJobId || jobId || '',
          revisionId: viewedRevision?.revisionId,
          artifactId: viewedRevision?.artifactId,
          revisionOrdinal: viewedRevision?.revisionOrdinal,
        }}
        conversationId={conversationId}
        onAddToContext={(prompt) => onAskAgent(prompt, { compose: true })}
        onLightbox={onLightbox}
        onImageLoad={onImageLoad}
        onImageError={onImageError}
        {...annotationProps}
      />
    );
  }
  // BLOCK-142 切片 E — markdown/spreadsheet/pdf 组件自取数，置于 previewText 闸门之前；
  // BLOCK-151 B 轨 — markdown/pdf 叠加 ViewerExportAction（canExport 档案消费）。
  if (viewerAdapter === 'markdown' && selectedArtifactUrl) {
    return (
      <>
        <ViewerExportAction adapter={viewerAdapter} url={selectedArtifactUrl} />
        <MarkdownViewer
          source={{ kind: 'url', url: selectedArtifactUrl }}
          name={selectedArtifactLabel || selectedArtifact.name}
          components={createResultMarkdownComponents({
            selectedArtifactName, selectedArtifactUrl, viewedOutputPath: viewedRevision?.outputPath,
            projectId, artifacts, hasJob, buildUrl,
            resolveArtifactUrl: resolveResultArtifactUrl,
            onOpenExternalUrl: projectId
              ? (url) => dispatchPetriEvent(petriEvents.browserOpen, { url })
              : undefined,
            onOpenImage,
          })}
        />
      </>
    );
  }
  if (viewerAdapter === 'spreadsheet' && selectedArtifactUrl) {
    return (
      <>
        <SpreadsheetViewer
          url={selectedArtifactUrl}
          name={selectedArtifactLabel || selectedArtifact.name}
        />
        {/* BLOCK-219 Q6 — 表格类产物无文本层可锚定；如实说明而不是给死按钮 */}
        <AnnotationUnavailableNote />
      </>
    );
  }
  if (viewerAdapter === 'pdf' && selectedArtifactUrl) {
    return (
      <>
        <ViewerExportAction adapter={viewerAdapter} url={selectedArtifactUrl} />
        <AnnotatedResultPdf
          url={selectedArtifactUrl}
          name={selectedArtifactLabel || selectedArtifact.name}
          conversationId={conversationId}
          onAddToContext={(prompt) => onAskAgent(prompt, { compose: true })}
          {...annotationProps}
        />
      </>
    );
  }
  // RW-01 — 3D 产物内嵌预览：薄壳复用 Model3DScene；artifact 级选择进选择总线。
  if (viewerAdapter === 'model3d' && selectedArtifactUrl) {
    return (
      <Model3DResultViewer
        url={selectedArtifactUrl}
        name={selectedArtifactLabel || selectedArtifact.name}
        artifactId={viewedRevision?.artifactId || selectedArtifact.name}
        revisionId={viewedRevision?.revisionId ?? null}
        projectId={projectId}
        jobId={hasJob ? jobId : null}
        active={active}
      />
    );
  }
  if (viewerAdapter === 'video' && selectedArtifactUrl) return <><ViewerExportAction adapter={viewerAdapter} url={selectedArtifactUrl} /><VideoResultViewer url={selectedArtifactUrl} name={selectedArtifactLabel || selectedArtifact.name} /></>;
  if (previewLoading && !previewText && !previewData) {
    return <div className={styles.resultPreviewPlaceholder}>加载预览中…</div>;
  }
  if (viewerAdapter === 'table' && previewData && previewData.length > 0) {
    return (
      <TableViewer
        rows={previewData}
        mode="paged"
        page={csvPreviewPage}
        onPageChange={setCsvPreviewPage}
        classNames={{ root: styles.csvPreviewBody, pager: styles.csvPreviewPager }}
      />
    );
  }
  if ((viewerAdapter === 'json' || viewerAdapter === 'text') && previewText) {
    // BLOCK-334 P2 Slice B — <pre> 退役：与文件宿主同一 CodeMirror 引擎（只读）
    return (
      <TextViewer
        value={previewText}
        language={viewerAdapter === 'json' ? 'json' : selectedArtifactName}
        readonly
        filePath={selectedArtifactName}
        className={styles.workspaceCodeEditor}
        editorRef={shellEditorRef}
        testId="result-text-viewer"
      />
    );
  }
  return (
    <div className={styles.resultPreviewPlaceholder}>
      <strong>当前文件暂不支持内嵌预览</strong>
      {/* BLOCK-369（F-09）降级原因上抛：不再静默。 */}
      <span>{selectedArtifact.name}</span>
      {viewerFallbackReasonCode && (
        // POST-S7 H2/B-13——降级原因是「用户当下必须知道为什么看不到」的状态变化，
        // role=note 不进读屏播报队列；改 status + aria-live=polite（非错误，不抢话）。
        <span data-testid="viewer-fallback-reason" role="status" aria-live="polite">
          {viewerFallbackReasonCode === 'preview_disabled'
            ? '该产物声明为不可预览（preview=false）'
            : '未识别的产物类型，未找到匹配的查看器'}
        </span>
      )}
      {selectedArtifactUrl && (
        <a href={selectedArtifactUrl} target="_blank" rel="noreferrer">打开或下载原文件</a>
      )}
      <AnnotationUnavailableNote />
    </div>
  );
}

/** 不可预览告警块（原 unavailablePreview 变量原样外迁）。 */
export function UnavailablePreview({
  availability,
  onRetry,
  onAskAgent,
  artifactLabel,
  artifactName,
}: {
  availability: PreviewAvailability;
  onRetry: () => void;
  onAskAgent: (prompt: string, options?: { compose?: boolean }) => void;
  artifactLabel: string;
  artifactName: string;
}): React.ReactElement | null {
  if (availability.status !== 'unavailable') return null;
  return (
    <div className={styles.resultPreviewUnavailable} role="alert">
      <Icon name="flag" size={20} />
      <strong>当前产物文件不可用</strong>
      <span>{availability.reason || '结果记录仍在，但无法读取对应文件。'}</span>
      <div>
        <button className="petri-btn petri-btn--ghost petri-btn--sm" type="button" onClick={onRetry}>重试预览</button>
        <button className="petri-btn petri-btn--ghost petri-btn--sm"
          type="button"
          onClick={() => onAskAgent(`请检查并恢复当前结果文件“${artifactLabel || artifactName}”。先说明缺失原因和可恢复边界，不要覆盖原始数据。`)}
        >
          让 Agent 检查
        </button>
      </div>
    </div>
  );
}
