// ============================================================
// ResultArtifactShell - UI-305 P2 extracted from ResultView.tsx (lines 165-1533),
// behavior unchanged; main file imports it back as needed.
// HOST-REFACTOR-F3 — state/effect/派生 → useResultArtifactModel；预览体 → ResultPreview；
// 次级动作 → ToolbarSecondaryActions。DOM/文案/样式/交互/行为逐行保持。
// ============================================================
import React, { useRef } from 'react';
import { Icon } from '@/components/icons/Icon';
import { EmptyState, ErrorNotice } from '@/components/ui/controls/Status';
import { Lightbox } from '@/components/ui/Lightbox';
import { petriEvents, dispatchPetriEvent } from '@/lib/events';
import { artifactKindLabel } from '@/lib/result-manifest';
import { findResultArtifactPickerOption } from '@/lib/result-artifact-display';
import { ResultStudioChangeSetPanel } from '@/components/result-studio/ResultStudioChangeSetPanel';
import { RevisionCodeView } from '@/components/result-studio/RevisionCodeView';
import { shouldShowWorkflowBar } from '@/components/result-studio/resultFirstScreen';
import { setResultScrollPosition } from '@/components/result-studio/resultScrollMemory';
import {
  describeTruthStatus,
  beginResultSurfaceMeasure,
  RESULT_SURFACE_PERFORMANCE_MARKS,
} from '@/components/result-studio/resultSurface';
import { viewerProfileCanSelect } from '@/components/result-studio/viewerRegistry';
import { CompactResultNavigator } from '@/components/result-studio/CompactResultNavigator';
// BLOCK-138 P1 — 血缘形态切换（条带默认 + LineageGraph 画布并存，plan D1）
import { LineageViewSwitch } from '@/components/result-studio/LineageViewSwitch';
// BLOCK-140 P0 — 多 artifact 分屏：钉住=视图级快照（plan D1），副栏 result 模式专属
import { ArtifactPinPane } from './ArtifactPinPane';
// BLOCK-142 切片 E — md/xlsx/pdf 三 viewer（注册表 spreadsheet/markdown/pdf adapter 的挂载面）
import { SegmentBoundary } from '@/components/shell/SegmentBoundary';
import { useArtifactTextSelection } from './ResultArtifactShell/useArtifactTextSelection';
import { resolveResultArtifactUrl } from '@/components/result-studio/resultSurface';
import { artifactKindIcon, workflowStageLabel } from './ResultView/helpers';
import styles from '@/pages/project-workspace.module.css';
import { useResultArtifactModel } from './ResultArtifactShell/useResultArtifactModel';
import { ResultPreview, UnavailablePreview } from './ResultArtifactShell/ResultPreview';
import { ToolbarSecondaryActions } from './ResultArtifactShell/ToolbarSecondaryActions';
import type { ResultArtifactShellProps } from './ResultArtifactShell/types';

export function ResultArtifactShell(props: ResultArtifactShellProps): React.ReactElement {
  const {
    project,
    conversationId,
    job,
    workflow,
    activeArtifact,
    onAskAgent,
    onWorkflowChanged,
    onAgentCodeRequest,
    replayContext,
    onOpenRevisionWorkspaceFile,
    onOpenBrowser,
    onBack,
    onAskCurrentResult,
    mode = 'result',
    onModeChange,
    active = true,
  } = props;

  const {
    result,
    resultError,
    setResultRetryVersion,
    loading,
    manifestError,
    manifestLoading,
    setManifestRetryVersion,
    setSelectedName,
    previewText,
    previewData,
    csvPreviewPage,
    setCsvPreviewPage,
    previewLoading,
    previewRetryVersion,
    setPreviewAvailability,
    effectivePreviewAvailability,
    viewedRevision,
    setViewedRevision,
    lightboxSrc,
    setLightboxSrc,
    artifactSwitchMs,
    pinnedArtifact,
    setPinnedArtifact,
    lang,
    buildUrl,
    effectiveJobStatus,
    scientificScriptUrl,
    lineagePinNotice,
    handleLineagePin,
    resultViewRef,
    shellEditorRef,
    artifacts,
    artifactPickerGroups,
    compactRelatedSections,
    reportArtifact,
    reportGenerating,
    finalReportUrl,
    reportGenerationError,
    replayPackageBusy,
    replayPackageMessage,
    generateFinalReport,
    exportReplayPackage,
    selectedArtifact,
    selectedArtifactName,
    selectedArtifactLabel,
    selectedArtifactKind,
    selectedArtifactUrl,
    activeIsPreviewText,
    viewerAdapter,
    viewerFallbackReasonCode,
    interactionBindingKey,
    setInteractionPreviewKey,
    boundInteractionManifest,
    boundInteractionBackingTable,
    boundArtifactSelection,
    interactionError,
    selectionError,
    setInteractionRetryVersion,
    handleSelectionChange,
    resetInteractionSelection,
    recoveryAction,
    recoveryBusy,
    pendingRecovery,
    recoveryError,
    requestRecovery,
    resolveRecovery,
    interactionPreviewActive,
    imageInteractionAvailable,
    showInteractiveViewer,
    previewAvailabilityKey,
    annotationProps,
    retryCurrentPreview,
    toolbarTruthStatus,
    versionFamilyId,
    versionRevisionId,
    versionRevisionOrdinal,
  } = useResultArtifactModel(props);

  const unavailablePreview = effectivePreviewAvailability.status === 'unavailable' ? (
    <UnavailablePreview
      availability={effectivePreviewAvailability}
      onRetry={retryCurrentPreview}
      onAskAgent={onAskAgent}
      artifactLabel={selectedArtifactLabel}
      artifactName={selectedArtifactName}
    />
  ) : null;

  // BLOCK-175 CP-14 — 只读文本族文本选择→选择总线（canSelect 位消费面）。
  // 容器=预览体包裹层；window 级 pointerup 采样，容器包含判定防跨容器误采。
  // 位置：早退（if !job）之前——hooks 规则要求无条件调用。
  const previewBodyRef = useRef<HTMLDivElement | null>(null);
  const textSelectionEnabled = viewerProfileCanSelect(viewerAdapter) && activeIsPreviewText
    && Boolean(selectedArtifact) && Boolean(viewedRevision || job);
  useArtifactTextSelection({
    enabled: textSelectionEnabled,
    containerRef: previewBodyRef,
    getSelectionText: () => shellEditorRef.current?.getSelection()?.text ?? null,
    artifactId: viewedRevision?.revisionId || job?.id || selectedArtifactName,
    revisionId: viewedRevision?.revisionId ?? null,
  });

  if (!job) {
    return <EmptyAnalysisResult />;
  }

  const selectedDisplayGroup = findResultArtifactPickerOption(
    artifactPickerGroups,
    selectedArtifactName,
  )?.option || null;
  // BLOCK-140 P0 — 「钉住」动作：捕获当前查看产物的渲染载荷（renderPreview 同一
  // 渲染路径的现值），副栏据此离线渲染；预览仍在加载时不允许钉出空快照。
  const handlePinArtifact = () => {
    if (!selectedArtifact) return;
    setPinnedArtifact({
      jobId: viewedRevision?.toolJobId || job.id,
      artifactName: selectedArtifactName,
      label: selectedArtifact?.label || selectedArtifact?.title || selectedArtifactName,
      viewerAdapter,
      previewText,
      previewData,
      url: selectedArtifactUrl,
    });
  };
  // BLOCK-92 Wave B-2 — 恢复动作/报告生成/复现包导出回调已随
  // useArtifactRecovery / useResultReportActions 外迁。

  const workflowBar = shouldShowWorkflowBar({
    hasWorkflow: Boolean(workflow),
    resumeFrom: workflow?.resumeFrom ?? null,
    hasRecoveryAction: Boolean(recoveryAction),
  }) && workflow ? (
    <div className={styles.resultWorkflowBar} data-state={workflow.resumeFrom || 'completed'}>
      <div className={styles.resultWorkflowBarMain}>
        <span className={styles.resultWorkflowDot} data-terminal={workflow.terminal} />
        <span>
          {workflow.resumeFrom
            ? `当前阶段：${workflowStageLabel(workflow.resumeFrom)}`
            : `结果已校验 · ${workflow.artifactCount} 项产物`}
        </span>
        {/* Trust state is stated once (describeTruthStatus via navigator/context bar);
            this bar keeps only what it alone knows: stage, artifact count, recovery. */}
      </div>
      {recoveryAction && (
        <button className="petri-btn petri-btn--ghost petri-btn--sm"
          type="button"
          disabled={recoveryBusy}
          onClick={() => void requestRecovery()}
        >
          {recoveryBusy ? '处理中…' : recoveryAction.label}
        </button>
      )}
    </div>
  ) : null;
  const recoveryConfirmation = pendingRecovery ? (
    <div className={styles.resultWorkflowConfirmation}>
      <span>确认执行“{pendingRecovery.label}”？该操作会写入任务审计记录。</span>
      <div>
        <button className="petri-btn petri-btn--ghost petri-btn--sm" type="button" disabled={recoveryBusy} onClick={() => void resolveRecovery(false)}>
          取消
        </button>
        <button className="petri-btn petri-btn--ghost petri-btn--sm" type="button" disabled={recoveryBusy} onClick={() => void resolveRecovery(true)}>
          确认执行
        </button>
      </div>
    </div>
  ) : recoveryError ? (
    <div className={styles.resultWorkflowError}>{recoveryError}</div>
  ) : null;

  const toolbarSecondaryActions = (
    <ToolbarSecondaryActions
      result={result}
      selectedArtifact={selectedArtifact}
      previewLoading={previewLoading}
      viewerAdapter={viewerAdapter}
      handlePinArtifact={handlePinArtifact}
      selectedArtifactName={selectedArtifactName}
      jobId={job.id}
      toolId={job.tool_id}
      viewedRevision={viewedRevision}
      boundInteractionManifest={boundInteractionManifest}
      activeArtifact={activeArtifact}
      boundArtifactSelection={boundArtifactSelection}
      selectedDisplayGroup={selectedDisplayGroup}
      buildUrl={buildUrl}
      resolveArtifactUrl={resolveResultArtifactUrl}
      reportArtifact={reportArtifact}
      reportGenerating={reportGenerating}
      generateFinalReport={generateFinalReport}
      finalReportUrl={finalReportUrl}
      onOpenBrowser={onOpenBrowser}
      replayPackageBusy={replayPackageBusy}
      exportReplayPackage={exportReplayPackage}
      scientificScriptUrl={scientificScriptUrl}
      onAskAgent={onAskAgent}
      reportGenerationError={reportGenerationError}
      replayPackageMessage={replayPackageMessage}
    />
  );

  const resultToolbar = (
    <CompactResultNavigator
      groups={artifactPickerGroups}
      selectedArtifactName={selectedArtifactName || activeArtifact?.name || ''}
      selectedArtifactLabel={selectedArtifactLabel || activeArtifact?.label || activeArtifact?.name || job.name || job.tool_id}
      selectedKindLabel={selectedArtifact ? artifactKindLabel(selectedArtifactKind) : '结果'}
      selectedIcon={artifactKindIcon(selectedArtifactKind)}
      selectedArtifactUrl={
        selectedArtifactUrl && effectivePreviewAvailability.status !== 'unavailable'
          ? selectedArtifactUrl
          : undefined
      }
      jobId={viewedRevision?.toolJobId || job.id}
      relatedSections={compactRelatedSections}
      secondaryActions={toolbarSecondaryActions}
      truth={describeTruthStatus(toolbarTruthStatus, effectiveJobStatus)}
      availabilityStatus={selectedArtifact ? effectivePreviewAvailability.status : 'checking'}
      activeMode={mode}
      canReviewVersions={Boolean(versionFamilyId)}
      canProjectSource={Boolean(versionRevisionId)}
      canUseInteraction={imageInteractionAvailable}
      interactionActive={interactionPreviewActive}
      onBack={onBack}
      onAskAgent={onAskCurrentResult}
      onInteractionToggle={() => setInteractionPreviewKey((current) => (
        current === interactionBindingKey ? null : interactionBindingKey
      ))}
      onModeChange={onModeChange ? (nextMode) => onModeChange(nextMode, job.id) : undefined}
      onSelectArtifact={(artifactName, _sectionId) => {
        beginResultSurfaceMeasure(RESULT_SURFACE_PERFORMANCE_MARKS.artifactStart);
        setViewedRevision(null);
        setSelectedName(artifactName);
      }}
    />
  );

  const stateBlock = (title: string, body: React.ReactNode, status: 'running' | 'pending' | 'failed' | 'done') => {
    const containerClass = styles.resultView;
    return (
      <div className={containerClass}>
        {mode === 'result' && resultToolbar}
        {mode === 'result' && <LineageViewSwitch projectId={project.id} jobId={job.id} onPinArtifact={handleLineagePin} />}
        {mode === 'result' && lineagePinNotice && (
          <div className={styles.resultError} role="status">{lineagePinNotice}</div>
        )}
        {workflowBar}
        {recoveryConfirmation}
        <div className={styles.resultHeader}>
          <strong>{title}</strong>
          <span className={styles.resultStatus} data-status={status}>
            {status === 'running' ? '运行中…' : status === 'pending' ? '排队中' : status === 'failed' ? '失败' : '完成'}
          </span>
        </div>
        {body}
      </div>
    );
  };

  if (effectiveJobStatus === 'running' || effectiveJobStatus === 'pending') {
    return stateBlock(
      job.name || job.tool_id,
      <div className={styles.resultRunning}>
        <div className={styles.spinner} />
        <p>分析正在执行，请稍候…</p>
      </div>,
      effectiveJobStatus
    );
  }

  if (effectiveJobStatus === 'failed') {
    return stateBlock(
      job.name || job.tool_id,
      <pre className={styles.resultError}>{job.error || '执行失败，无错误信息'}</pre>,
      'failed'
    );
  }

  if (loading) {
    return stateBlock(
      job.name || job.tool_id,
      <p className={styles.resultPlaceholder}>加载结果中…</p>,
      'done'
    );
  }

  if (!result) {
    if (resultError) {
      // 网络/服务错误：如实告知并提供重试，绝不谎报为"未生成结果"
      return stateBlock(
        job.name || job.tool_id,
        <ErrorNotice message={`结果加载失败：${resultError}`} onRetry={() => setResultRetryVersion((value) => value + 1)} />,
        'done'
      );
    }
    return stateBlock(
      job.name || job.tool_id,
      <p className={styles.resultPlaceholder}>分析已完成，但未生成可视化结果文件。</p>,
      'done'
    );
  }

  const previewProps = {
    selectedArtifact,
    showInteractiveViewer,
    boundInteractionManifest,
    lang,
    viewedRevision,
    jobId: job.id,
    hasJob: Boolean(job),
    projectId: project.id,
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
    conversationId: conversationId ?? null,
    onAskAgent,
    onLightbox: () => setLightboxSrc(selectedArtifactUrl),
    onOpenImage: setLightboxSrc,
    onImageLoad: () => setPreviewAvailability({ key: previewAvailabilityKey, status: 'available', reason: null }),
    onImageError: () => setPreviewAvailability({
      key: previewAvailabilityKey, status: 'unavailable', reason: '结果记录仍在，但当前产物文件不可读取。',
    }),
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
  };

  const shellBodyMain = (
    <>
      {/* BLOCK-138 加映：完成态稳定面与 stateBlock（loading/running/failed）同位挂载——
          走查实证切换器此前仅在瞬态区在场，完成态被替换后画布形态不可达 */}
      {mode === 'result' && <LineageViewSwitch projectId={project.id} jobId={job.id} onPinArtifact={handleLineagePin} />}
      {mode === 'result' && workflowBar}
      {mode === 'result' && recoveryConfirmation}
      {(mode === 'compare' || mode === 'history') && versionFamilyId && (
        <ResultStudioChangeSetPanel
          projectId={project.id}
          artifactFamilyId={versionFamilyId}
          activeRevisionId={versionRevisionId}
          mode={mode}
          onModeChange={(nextMode) => onModeChange?.(nextMode, job.id)}
          onRevisionViewed={(revision) => {
            if (!revision.toolJobId) return;
            setViewedRevision(revision);
            resetInteractionSelection();
            onModeChange?.('result', job.id);
          }}
          onRevisionActivated={(revision) => {
            if (!revision.toolJobId) return;
            setViewedRevision(revision);
            resetInteractionSelection();
            onModeChange?.('result', revision.toolJobId);
            dispatchPetriEvent(petriEvents.projectOpenArtifact, {
              projectId: project.id,
              jobId: revision.toolJobId,
              artifactName: revision.outputPath.split('/').pop() || revision.artifactId,
            });
            onWorkflowChanged?.();
          }}
        />
      )}
      {mode === 'code' && (
        <RevisionCodeView
          projectId={project.id}
          revisionId={versionRevisionId}
          revisionOrdinal={versionRevisionOrdinal}
          onAgentRequest={onAgentCodeRequest}
          replayContext={replayContext}
          onReplayCreated={() => {
            onWorkflowChanged?.();
            onModeChange?.('compare', job?.id || null);
          }}
          onOpenWorkspaceFile={onOpenRevisionWorkspaceFile}
        />
      )}
      {mode === 'result' && (
      viewedRevision && !viewedRevision.isCurrent ? (
        <section className={styles.resultReportSection} data-viewing="historical-revision">
          {/* BLOCK-222 Q9 — 预览段独立兜底：异形产物数据不该带走整个结果面 */}
        <div className={styles.resultSidebarPreviewBody} ref={previewBodyRef}>
          <SegmentBoundary segment="result-preview" resetKey={`${viewedRevision?.artifactId || selectedArtifact?.name || ''}:${previewAvailabilityKey}`}><ResultPreview {...previewProps} /></SegmentBoundary>
        </div>
        </section>
      ) : (
      <section className={styles.resultReportSection}>
        {selectionError && <div className={styles.resultWorkflowError}>{selectionError}</div>}
        {manifestError && (
          <div className={styles.resultWorkflowError} role="alert">
            <span>结果清单暂不可用；已保留可直接读取的结果文件。</span>
            <button className="petri-btn petri-btn--ghost petri-btn--sm" type="button" disabled={manifestLoading} onClick={() => setManifestRetryVersion((value) => value + 1)}>
              {manifestLoading ? '重试中…' : '重试结果清单'}
            </button>
          </div>
        )}
        {interactionError && (
          <div className={styles.resultWorkflowError} role="alert">
            <span>{interactionError}</span>
            <button className="petri-btn petri-btn--ghost petri-btn--sm" type="button" onClick={() => setInteractionRetryVersion((value) => value + 1)}>重试交互能力</button>
          </div>
        )}
        <div className={styles.resultSidebarPreviewBody} ref={previewBodyRef}>
          <ResultPreview {...previewProps} />
        </div>
      </section>
      )
      )}
    </>
  );
  // BLOCK-140 P0 — 双栏接线：钉住态=主区（现流 renderPreview 投影）+ 副栏快照；
  // mode≠result 或未钉住 → 单栏（ArtifactPinPane 自隐副栏，快照保留归宿主）。
  const shellBody = (
    <ArtifactPinPane
      mode={mode}
      snapshot={pinnedArtifact}
      onUnpin={() => setPinnedArtifact(null)}
    >
      {shellBodyMain}
    </ArtifactPinPane>
  );

  return (
    <div
      className={styles.resultView}
      ref={resultViewRef}
      onScroll={(e) => setResultScrollPosition(job?.id, e.currentTarget.scrollTop)}
      {.../* UI-457（PL-5b）— debug 属性 DEV 门控：生产剥离（曾泄入 dist）；dev 保留供 P6 压测驱动 */ (
        import.meta.env.DEV
        ? {
            'data-artifact-switch-ms': artifactSwitchMs === null ? undefined : artifactSwitchMs.toFixed(2),
            'data-debug-selected-name': selectedArtifactName || null,
            'data-debug-artifact-count': artifacts.length,
            'data-debug-job-status': effectiveJobStatus,
            'data-debug-viewer': viewerAdapter,
            'data-debug-revision': viewedRevision?.revisionId || null,
          }
        : {}
      )}
    >
      {mode === 'result' && resultToolbar}
      {shellBody}
      {lightboxSrc && <Lightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />}
    </div>
  );
}
// UI-305 P2 - moved from ResultView.tsx (only consumer is this shell empty state):
function EmptyAnalysisResult(): React.ReactElement {
  return (
    <div className="rv-empty">
      <EmptyState icon={<Icon name="bar-chart" size={40} />} title="暂无分析结果" description="在对话中发起分析后，结果会显示在这里" />
    </div>
  );
}
