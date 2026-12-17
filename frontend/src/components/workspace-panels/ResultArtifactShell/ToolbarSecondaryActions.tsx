// HOST-REFACTOR-F3 — ResultArtifactShell 导航器次级动作区（原 toolbarSecondaryActions JSX 原样外迁，零行为变化）。
import React from 'react';
import styles from '@/pages/project-workspace.module.css';
import type { JobResult } from '../ResultView/types';
import type { ArtifactRevision } from '@/components/result-studio/resultStudioClient';
import type { ArtifactInteractionManifest, ArtifactSelection } from '@/lib/artifact-selection';
import type { ActiveArtifact } from '../ResultView/types';
import type { ResultArtifactRecord } from '@/lib/result-manifest';
import { artifactFormatLabel, type ResultArtifactDisplayGroup } from '@/lib/result-artifact-display';
import { ResultTechnicalDetails } from './ResultTechnicalDetails';

export interface ToolbarSecondaryActionsProps {
  result: JobResult | null;
  selectedArtifact: ResultArtifactRecord | null;
  previewLoading: boolean;
  viewerAdapter: string;
  handlePinArtifact: () => void;
  selectedArtifactName: string;
  jobId: string;
  toolId: string;
  viewedRevision: ArtifactRevision | null;
  boundInteractionManifest: ArtifactInteractionManifest | null;
  activeArtifact: ActiveArtifact | null;
  boundArtifactSelection: ArtifactSelection | null;
  selectedDisplayGroup: ResultArtifactDisplayGroup | null;
  buildUrl: (name: string) => string;
  resolveArtifactUrl: (url: string | null | undefined, fallback: string) => string;
  reportArtifact: ResultArtifactRecord | null;
  reportGenerating: boolean;
  generateFinalReport: () => Promise<void>;
  finalReportUrl: string;
  onOpenBrowser?: (url: string) => void;
  replayPackageBusy: boolean;
  exportReplayPackage: () => Promise<void>;
  scientificScriptUrl: string;
  onAskAgent: (prompt: string, options?: { compose?: boolean }) => void;
  reportGenerationError: string;
  replayPackageMessage: string;
}

export function ToolbarSecondaryActions({
  result,
  selectedArtifact,
  previewLoading,
  viewerAdapter,
  handlePinArtifact,
  selectedArtifactName,
  jobId,
  toolId,
  viewedRevision,
  boundInteractionManifest,
  activeArtifact,
  boundArtifactSelection,
  selectedDisplayGroup,
  buildUrl,
  resolveArtifactUrl,
  reportArtifact,
  reportGenerating,
  generateFinalReport,
  finalReportUrl,
  onOpenBrowser,
  replayPackageBusy,
  exportReplayPackage,
  scientificScriptUrl,
  onAskAgent,
  reportGenerationError,
  replayPackageMessage,
}: ToolbarSecondaryActionsProps): React.ReactElement | undefined {
  if (!result) return undefined;
  return (
    <>
      {/* BLOCK-140 P0 — 「钉住」：把当前查看产物钉入副栏（视图级快照）。
          BLOCK-378（S3 / G-12）——能力位接线：钉住依赖 viewer 适配器（视图级快照的
          数据源），不可钉时给具体原因（previewLoading/无适配器），不再静默可点。 */}
      {selectedArtifact && (
        <button
          className="petri-btn petri-btn--ghost petri-btn--sm"
          type="button"
          disabled={previewLoading || !viewerAdapter}
          title={!viewerAdapter
            ? '当前产物类型没有可快照的查看器适配器，无法钉住'
            : (previewLoading ? '预览加载中，稍候可钉住' : undefined)}
          onClick={handlePinArtifact}
        >钉住</button>
      )}
      {selectedArtifactName && (
        <span className={styles.resultReportTechnicalName}>{selectedArtifactName}</span>
      )}
      {/* BLOCK-334 D3 — 原右栏 Inspector 的「技术详情」折进导航器次级动作区 */}
      <ResultTechnicalDetails
        jobId={viewedRevision?.toolJobId || jobId}
        toolId={toolId}
        familyId={viewedRevision?.artifactFamilyId || boundInteractionManifest?.artifactFamilyId || activeArtifact?.artifactFamilyId}
        revisionId={viewedRevision?.revisionId || boundInteractionManifest?.revisionId || activeArtifact?.revisionId}
        entityType={boundInteractionManifest?.entityType}
        idField={boundInteractionManifest?.idField}
        selectionId={boundArtifactSelection?.selectionId}
      />
      {/* UI-385 — 结果独立窗（「弹出」按钮）退役：结果统一由右栏承载 */}
      {selectedDisplayGroup && selectedDisplayGroup.variants.length > 1 && (
        <div className={styles.resultReportExportLinks}>
          {selectedDisplayGroup.variants
            .filter((artifact) => artifact.name !== selectedDisplayGroup.primary.name && /\.(svg|pdf)$/i.test(artifact.name))
            .map((artifact) => (
              <a
                key={artifact.name}
                href={resolveArtifactUrl(artifact.url, buildUrl(artifact.name))}
                target="_blank"
                rel="noreferrer"
              >
                导出 {artifactFormatLabel(artifact)}
              </a>
            ))}
        </div>
      )}
      {reportArtifact && (
        <button className="petri-btn petri-btn--ghost petri-btn--sm"
          type="button"
          disabled={reportGenerating}
          onClick={() => void generateFinalReport()}
        >
          {reportGenerating ? '生成报告中…' : finalReportUrl ? '重新生成 HTML 报告' : '生成 HTML 报告'}
        </button>
      )}
      {finalReportUrl && onOpenBrowser && (
        <button className="petri-btn petri-btn--ghost petri-btn--sm" type="button" onClick={() => onOpenBrowser(finalReportUrl)}>查看 HTML 报告</button>
      )}
      {finalReportUrl && (
        <a href={finalReportUrl} download="final-report.html">导出 HTML 报告</a>
      )}
      {result.deliveryManifest && (
        <>
          <a href={buildUrl('delivery-manifest.json')} target="_blank" rel="noreferrer">查看交付清单</a>
          <button className="petri-btn petri-btn--ghost petri-btn--sm" type="button" disabled={replayPackageBusy} onClick={() => void exportReplayPackage()}>
            {replayPackageBusy ? '导出中…' : '导出复现包'}
          </button>
        </>
      )}
      {scientificScriptUrl && (
        <a href={scientificScriptUrl} target="_blank" rel="noreferrer">查看脚本</a>
      )}
      {result.deliveryManifest && (
        <button className="petri-btn petri-btn--ghost petri-btn--sm"
          type="button"
          onClick={() => onAskAgent(`请为任务 ${jobId} 的产物 ${selectedArtifactName} 发起重放验证；先展示输入、资源和副作用确认摘要，不要直接执行。`)}
        >
          重放验证
        </button>
      )}
      {reportGenerationError && <span className={styles.resultReportActionError}>{reportGenerationError}</span>}
      {replayPackageMessage && <span className={styles.resultReportActionStatus}>{replayPackageMessage}</span>}
    </>
  );
}
