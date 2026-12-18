// HOST-REFACTOR-F3 — ResultArtifactShell 数据/状态核心（原文件内联 state/effect/派生原样外迁，零行为变化）。
// 仅搬运：所有 hook 调用顺序、依赖数组、条件分支与赋值语义与拆分前逐行一致。
import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { getApiPrefix, getToken } from '@/lib/authClient';
import { findCatalogTool, useToolCatalog } from '@/lib/tool-catalog';
import { useTheme } from '@/themes/ThemeProvider';
import { pickPreferredArtifact, type ResultArtifactRecord } from '@/lib/result-manifest';
import type { ArtifactRevision } from '@/components/artifact-core/resultStudioClient';
import {
  canCommitResultFetch,
  nextResultBodyState,
  revisionAfterJobSelection,
  type ResultBodyState,
} from '@/components/artifact-core/resultBodyState';
import { getResultScrollPosition } from '@/components/artifact-core/resultScrollMemory';
import {
  chooseResultArtifactName,
  completeResultSurfaceMeasure,
  RESULT_SURFACE_PERFORMANCE_MARKS,
  shouldShowResultInteraction,
} from '@/components/artifact-core/resultSurface';
import { fetchCrossJobPinSnapshot } from '../crossJobPinSnapshot';
import { useArtifactRecovery } from './useArtifactRecovery';
import { useResultReportActions } from './useResultReportActions';
import { useArtifactInteractionSelection } from './useArtifactInteractionSelection';
import { buildResultAnnotationProps } from './resultAnnotation';
import { artifactRecordsFromFiles } from '../ResultView/helpers';
import type { JobResult } from '../ResultView/types';
import type { EditorApi } from '@/components/editor/CodeMirror/types';
import type { PreviewAvailability, ResultArtifactShellProps } from './types';
import { useResultArtifactNavigation } from './useResultArtifactNavigation';
import { useSelectedArtifactProjection } from './useSelectedArtifactProjection';
import { usePreviewTextFetch } from './usePreviewTextFetch';
import { useActiveArtifactSync } from './useActiveArtifactSync';

// HOST-REFACTOR-F3 — state/effect/派生逐行搬运：hook 调用顺序、依赖数组、条件分支、赋值语义不变。
export function useResultArtifactModel({
  project,
  conversationId,
  job,
  workflow,
  activeArtifact,
  onActiveArtifactChange,
  onAskAgent,
  onWorkflowChanged,
  pendingArtifactName = null,
  onPendingArtifactConsumed,
}: ResultArtifactShellProps) {
  const { resolvedTheme } = useTheme();
  const [result, setResult] = useState<JobResult | null>(null);
  // P0-3：结果请求的网络/服务错误必须与"确实没有结果文件"区分开，
  // 否则网络抖动会被谎报为"分析已完成，但未生成可视化结果文件"。
  const [resultError, setResultError] = useState('');
  const [resultRetryVersion, setResultRetryVersion] = useState(0);
  // Which job the currently displayed body belongs to. Without this the
  // effects below cannot tell "re-observing the same job" from "a different
  // job", and cleared unconditionally for both.
  const bodyJobRef = useRef<string | null>(null);
  const activeBodyJobRef = useRef<string | null>(job?.id ?? null);
  // HOST-REFACTOR-F3 纯搬运：原 ResultArtifactShell.tsx 同源赋值，ledger react-hooks/refs 计数 1。
  // eslint-disable-next-line react-hooks/refs
  activeBodyJobRef.current = job?.id ?? null;
  // P4R-2: `.resultView` scroll position lives in module-level memory keyed by job
  // id (resultScrollMemory.ts) so a remount restores where the user left off.
  const resultViewRef = useRef<HTMLDivElement | null>(null);
  // BLOCK-334 P2 Slice B — 文本族走 CodeMirror 后由 EditorApi 读精确选区文本（选择总线优先源）
  const shellEditorRef = useRef<EditorApi | null>(null);
  const [loading, setLoading] = useState(false);
  const [manifestRaw, setManifestRaw] = useState<unknown>(null);
  const [manifestLoading, setManifestLoading] = useState(false);
  const [manifestError, setManifestError] = useState('');
  const [manifestRetryVersion, setManifestRetryVersion] = useState(0);
  const [selectedName, setSelectedName] = useState('');
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<string[][] | null>(null);
  // UI-454：静态 CSV 预览本地分页页码；previewData 更新时在读取 effect 内重置。
  const [csvPreviewPage, setCsvPreviewPage] = useState(0);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewRetryVersion, setPreviewRetryVersion] = useState(0);
  const [previewAvailability, setPreviewAvailability] = useState<PreviewAvailability>({
    key: '',
    status: 'checking',
    reason: null,
  });
  // RS3：交互清单由后端基于完整文件判定（稳定 ID 列、可选维度），前端只消费。
  // P4R-4: a historical Revision can share its Job with a later restored
  // Revision. Keep the clicked identity as disposable view state and pass it
  // explicitly to the interaction route; do not infer it from job+artifact.
  const [viewedRevision, setViewedRevision] = useState<ArtifactRevision | null>(null);
  // job 切换时重置查看态：render 期 adjust-state（React「You Might Not Need an Effect」官方模式，
  // 替代原 effect 同步 setState——同一提交内生效，少一次级联 render）。
  const [prevViewedJobId, setPrevViewedJobId] = useState<string | null>(job?.id ?? null);
  if ((job?.id ?? null) !== prevViewedJobId) {
    setPrevViewedJobId(job?.id ?? null);
    setViewedRevision((current) => revisionAfterJobSelection(current, job?.id ?? null));
  }
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [artifactSwitchMs, setArtifactSwitchMs] = useState<number | null>(null);
  // BLOCK-140 P0 — 钉住副栏快照：pin 时刻捕获当前产物渲染载荷（视图级快照，
  // 非第二数据通道）；主区切换产物/版本不触碰此状态，mode≠result 时副栏由
  // ArtifactPinPane 自隐（快照保留，回到 result 恢复双栏），解除钉住恢复单栏。
  const [pinnedArtifact, setPinnedArtifact] = useState<import('../ArtifactPinPane').ArtifactPinSnapshot | null>(null);

  // BLOCK-83 D4：工具 manifest 从插件目录投影取，不再依赖核心静态清单。
  const { tools: catalogTools } = useToolCatalog();
  const tool = useMemo(
    () => (job ? findCatalogTool(catalogTools, job.tool_id) : null),
    [job?.tool_id, catalogTools]
  );
  const lang: 'r' | 'python' = tool?.language === 'python' ? 'python' : 'r';
  const effectiveJobStatus: NonNullable<typeof job>['status'] = workflow?.jobStatus === 'completed'
    ? 'done'
    : workflow?.jobStatus === 'failed' || workflow?.jobStatus === 'cancelled'
      ? 'failed'
      : workflow?.jobStatus === 'running'
        ? 'running'
        : workflow?.jobStatus === 'pending' || workflow?.jobStatus === 'queued'
          ? 'pending'
          : job?.status || 'pending';

  const buildUrl = useCallback(
    (name: string) => {
      if (!job) return '';
      const base = getApiPrefix(lang);
      // BLOCK-132（PL-6）：token 常量无鉴权价值（后端无条件放行）——URL 不再携带。
      return `${base}/tools/file/${job.id}/${encodeURIComponent(name)}`;
    },
    [job?.id, lang]
  );
  const scientificScriptUrl = useMemo(() => {
    if (!job || !result?.deliveryManifest) return '';
    // BLOCK-132（PL-6）：token 常量无鉴权价值（后端无条件放行）——URL 不再携带。
    return `${getApiPrefix(lang)}/harness/scientific-task-by-job/${encodeURIComponent(job.id)}/script`;
  }, [job?.id, lang, result?.deliveryManifest]);

  // BLOCK-140 P1 — 跨 job 钉住：血缘节点「钉住」→ 拉目标 job 产物构建视图级快照
  // （一次取数；副栏照常零取数渲染）。失败不猜、不动现有钉住态（D1 语义不变）；
  // BLOCK-169 A4-1 — 失败不再静默：行内提示用户可见（job 无产物/网络失败分文案）。
  const [lineagePinNotice, setLineagePinNotice] = useState('');
  const handleLineagePin = useCallback((request: { projectId: string | null; toolJobId: string }) => {
    void fetchCrossJobPinSnapshot({ toolJobId: request.toolJobId, lang }).then((snapshot) => {
      if (snapshot) {
        setPinnedArtifact(snapshot);
        setLineagePinNotice('');
        return;
      }
      setLineagePinNotice(`钉住失败：job ${request.toolJobId} 无可用产物或取数失败，已保留现有钉住态`);
    });
  }, [lang]);

  useEffect(() => {
    if (!job) {
      bodyJobRef.current = null;
      // HOST-REFACTOR-F3 纯搬运（原 ledger set-state-in-effect）：job 清空即重置结果态。
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setResult(null);
      setResultError('');
      setManifestRaw(null);
      setManifestLoading(false);
      setManifestError('');
      setSelectedName('');
      setPreviewText(null);
      setPreviewData(null);
      setPreviewLoading(false);
      // interactionError 的清空由 useArtifactInteractionSelection 的绑定键
      // 变更路径覆盖（job→null 亦改变绑定键，行为与拆分前一致）。
      return;
    }

    if (effectiveJobStatus === 'done') {
      const requestedJobId = job.id;
      let cancelled = false;
      setLoading(true);
      setResultError('');
      // The decision is the reducer's, not a condition restated here. An
      // earlier version reimplemented the same rule inline and left
      // resultBodyState.ts with no production importer — so its tests were
      // green while nothing they described was running.
      const shownBefore: ResultBodyState = bodyJobRef.current
        ? { kind: 'artifact', jobId: bodyJobRef.current, artifactName: selectedName || '' }
        : { kind: 'empty' };
      const shownAfter = nextResultBodyState(shownBefore, { type: 'result_fetch_started', jobId: job.id });
      if (shownAfter !== shownBefore) {
        bodyJobRef.current = null;
        setResult(null);
        setSelectedName('');
      }
      void (async () => {
        try {
          const token = getToken();
          const resp = await fetch(getApiPrefix(lang) + '/tools/status/' + requestedJobId, {
            headers: token ? { Authorization: 'Bearer ' + token } : {},
          });
          if (!resp.ok) {
            // HTTP 层失败（5xx/403 等）：不是"没有结果"，是服务出错
            if (canCommitResultFetch(requestedJobId, activeBodyJobRef.current, cancelled)) {
              setResultError(`结果服务返回 HTTP ${resp.status}`);
            }
            return;
          }
          const data = (await resp.json()) as { ok?: unknown; result?: JobResult; params?: Record<string, unknown>; ackStatus?: string | null; projectId?: string | null; error?: unknown };
          if (!canCommitResultFetch(requestedJobId, activeBodyJobRef.current, cancelled)) return;
          if (data.ok && data.result) {
            bodyJobRef.current = requestedJobId;
            setResult(data.result);
            setResultError('');
          } else if (!data.ok) {
            // 服务显式报错：如实展示，不归入"未生成结果"
            setResultError(typeof data.error === 'string' && data.error ? data.error : '结果服务返回失败');
          }
          // data.ok 但无 result：确实没有结果文件，保持 resultError 为空，
          // 由 !result 分支展示"未生成可视化结果文件"
        } catch (e) {
          // 网络层失败（服务不可达/超时）：必须让用户知道是连接问题而非"没有结果"
          if (canCommitResultFetch(requestedJobId, activeBodyJobRef.current, cancelled)) {
            setResultError(e instanceof Error ? e.message : '网络错误，无法获取结果');
          }
        } finally {
          if (canCommitResultFetch(requestedJobId, activeBodyJobRef.current, cancelled)) {
            setLoading(false);
          }
        }
      })();
      return () => {
        cancelled = true;
      };
    } else if (nextResultBodyState(
      bodyJobRef.current
        ? { kind: 'artifact', jobId: bodyJobRef.current, artifactName: selectedName || '' }
        : { kind: 'empty' },
      { type: 'job_status_observed', jobId: job.id, status: String(effectiveJobStatus), source: 'job-list' },
    ).kind === 'artifact') {
      // job_status_observed from the 15s job-list fetch, which is never updated
      // in place for an already-present job — so its status may be arbitrarily
      // stale and must not replace a rendered artifact with a spinner. Losing
      // an observation is not observing a change.
      //
      // Guarded on the ref rather than on `result`: this effect's deps are
      // [effectiveJobStatus, job?.id, lang], so a `result` read here would be a
      // stale closure value.
      setLoading(false);
    } else {
      bodyJobRef.current = null;
      setResult(null);
      setResultError('');
      setLoading(false);
      setManifestRaw(null);
      setManifestLoading(false);
      setManifestError('');
      setSelectedName('');
      setPreviewText(null);
      setPreviewData(null);
      setPreviewLoading(false);
    }
    return undefined;
  }, [effectiveJobStatus, job?.id, lang, resultRetryVersion]);

  // P4R-2: restore `.resultView` scroll position once the body is mounted.
  // Runs only when there is a result to render (success-state return); the
  // stateBlock exits have no scrollable content. Re-runs on artifact switch
  // so a re-mount within the same job also restores.
  useEffect(() => {
    if (!result || !job?.id) return;
    const el = resultViewRef.current;
    if (!el) return;
    el.scrollTop = getResultScrollPosition(job.id);
  }, [result, job?.id]);

  const files = result?.artifacts || result?.files || [];
  const fallbackArtifacts = useMemo<ResultArtifactRecord[]>(
    () => artifactRecordsFromFiles(files, buildUrl, getApiPrefix(lang)),
    [buildUrl, files, lang]
  );

  useEffect(() => {
    if (!job || effectiveJobStatus !== 'done') {
      // HOST-REFACTOR-F3 纯搬运（原 ledger set-state-in-effect）：状态非完成即清空 manifest。
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setManifestRaw(null);
      setManifestLoading(false);
      setManifestError('');
      return;
    }
    if (result?.manifest && typeof result.manifest === 'object') {
      setManifestRaw(result.manifest);
      setManifestLoading(false);
      setManifestError('');
      return;
    }
    let cancelled = false;
    setManifestLoading(true);
    setManifestError('');
    fetch(buildUrl('manifest.json'))
      .then((resp) => {
        if (!resp.ok) throw new Error('manifest missing');
        return resp.json();
      })
      .then((json) => {
        if (!cancelled) setManifestRaw(json);
      })
      .catch((error: Error) => {
        if (cancelled) return;
        setManifestRaw(null);
        setManifestError(error.message === 'manifest missing' ? '' : (error.message || 'manifest 解析失败'));
      })
      .finally(() => {
        if (!cancelled) setManifestLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [buildUrl, effectiveJobStatus, job?.id, manifestRetryVersion, result?.manifest]);

  const {
    artifacts,
    coreArtifacts,
    navSections,
    artifactPickerGroups,
    compactRelatedSections,
    reportArtifact,
    materializedReportArtifact,
  } = useResultArtifactNavigation(manifestRaw, fallbackArtifacts);
  // BLOCK-92 Wave B-2 — 报告/复现包簇外迁（./ResultArtifactShell/useResultReportActions.ts）。
  const {
    reportGenerating,
    finalReportUrl,
    reportGenerationError,
    replayPackageBusy,
    replayPackageMessage,
    generateFinalReport,
    exportReplayPackage,
  } = useResultReportActions({
    job,
    lang,
    buildUrl,
    materializedReportArtifact,
    resolvedTheme,
  });
  const preferredArtifactName =
    activeArtifact && activeArtifact.jobId === job?.id ? activeArtifact.name : '';
  const {
    selectedArtifact,
    selectedArtifactName,
    selectedArtifactKind,
    selectedArtifactLabel,
    selectedArtifactUrl,
    activeIsPreviewText,
    viewerAdapter,
    viewerFallbackReasonCode,
  } = useSelectedArtifactProjection({
    artifacts,
    coreArtifacts,
    artifactPickerGroups,
    preferredArtifactName,
    pendingArtifactName,
    selectedName,
    viewedRevision,
    buildUrl,
  });
  // BLOCK-92 Wave B-2 — 交互清单与选择状态簇外迁
  // （./ResultArtifactShell/useArtifactInteractionSelection.ts，纯搬运零行为变化；
  // interactionBindingKey/manifestArtifactRef/选择变更队列随之内聚）。
  const {
    interactionBindingKey,
    interactionPreviewKey,
    setInteractionPreviewKey,
    boundInteractionManifest,
    boundInteractionRevision,
    boundInteractionBackingTable,
    boundArtifactSelection,
    interactionError,
    selectionError,
    setInteractionRetryVersion,
    handleSelectionChange,
    resetInteractionSelection,
  } = useArtifactInteractionSelection({
    project,
    conversationId,
    job,
    effectiveJobStatus,
    lang,
    selectedArtifactName,
    viewedRevision,
    viewerAdapter,
  });
  // BLOCK-92 Wave B-2 — 恢复动作簇外迁（./ResultArtifactShell/useArtifactRecovery.ts）。
  const {
    recoveryAction,
    recoveryBusy,
    pendingRecovery,
    recoveryError,
    requestRecovery,
    resolveRecovery,
  } = useArtifactRecovery({ job, workflow, onAskAgent, onWorkflowChanged });
  const usesInteractiveViewer = Boolean(
    boundInteractionManifest?.interactionMode && boundInteractionManifest.interactionMode !== 'read_only',
  );
  const interactionPreviewActive = interactionPreviewKey === interactionBindingKey;
  const imageInteractionAvailable = viewerAdapter === 'image' && usesInteractiveViewer;
  const showInteractiveViewer = shouldShowResultInteraction({
    adapter: viewerAdapter,
    interactionAvailable: usesInteractiveViewer,
    interactionRequested: interactionPreviewActive,
  });
  const requiresPreviewAvailabilityCheck = activeIsPreviewText
    || viewerAdapter === 'image';
  const previewAvailabilityKey = `${viewedRevision?.revisionId || 'current'}::${job?.id || ''}::${selectedArtifactName}::${selectedArtifactUrl}`;
  const effectivePreviewAvailability: PreviewAvailability = previewAvailability.key === previewAvailabilityKey
    ? previewAvailability
    : {
        key: previewAvailabilityKey,
        status: (requiresPreviewAvailabilityCheck ? 'checking' : 'available'),
        reason: null,
      };

  useEffect(() => {
    // HOST-REFACTOR-F3 纯搬运（原 ledger set-state-in-effect）：绑定键变化即重置可用性态。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreviewAvailability({
      key: previewAvailabilityKey,
      status: requiresPreviewAvailabilityCheck ? 'checking' : 'available',
      reason: null,
    });
  }, [previewAvailabilityKey, previewRetryVersion, requiresPreviewAvailabilityCheck]);

  useEffect(() => {
    if (!selectedArtifactName) return;
    const duration = completeResultSurfaceMeasure({
      start: RESULT_SURFACE_PERFORMANCE_MARKS.artifactStart,
      end: RESULT_SURFACE_PERFORMANCE_MARKS.artifactEnd,
      measure: RESULT_SURFACE_PERFORMANCE_MARKS.artifactMeasure,
    });
    // HOST-REFACTOR-F3 纯搬运（原 ledger set-state-in-effect）：产物切换写入计时结果。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (duration !== null) setArtifactSwitchMs(duration);
  }, [selectedArtifactName]);

  useEffect(() => {
    if (!job || effectiveJobStatus !== 'done' || artifacts.length === 0) return;
    const preferredPool = coreArtifacts.length > 0 ? coreArtifacts : artifacts;
    const preferred = pickPreferredArtifact(preferredPool, preferredArtifactName) || preferredPool[0];
    const preferredName = preferred ? preferred.name : '';
    // HOST-REFACTOR-F3 纯搬运（原 ledger set-state-in-effect）：产物列表就绪后收敛选中名。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedName((current) => chooseResultArtifactName({
      currentName: current,
      pendingName: pendingArtifactName,
      preferredName,
      availableNames: artifacts.map((artifact) => artifact.name),
    }));
  }, [artifacts, coreArtifacts, effectiveJobStatus, job?.id, navSections, pendingArtifactName, preferredArtifactName]);

  // Clear the pending artifact after it's been applied so a subsequent
  // unrelated render doesn't keep forcing it.
  useEffect(() => {
    if (!pendingArtifactName) return;
    if (artifacts.length === 0) return;
    const matches = artifacts.some((artifact) => artifact.name === pendingArtifactName);
    if (matches) {
      onPendingArtifactConsumed?.();
    }
  }, [artifacts, onPendingArtifactConsumed, pendingArtifactName]);

  // BLOCK-92 Wave B-2 — 交互清单重取 effect 与选择变更队列已随
  // useArtifactInteractionSelection 外迁（含乐观投影/失败回滚语义，逐行平移）。

  useActiveArtifactSync({
    job,
    effectiveJobStatus,
    selectedArtifact,
    viewedRevision,
    selectedArtifactName,
    selectedArtifactKind,
    selectedArtifactUrl,
    boundInteractionManifest,
    boundInteractionRevision,
    boundArtifactSelection,
    result,
    effectivePreviewAvailability,
    activeArtifact,
    onActiveArtifactChange,
  });

  usePreviewTextFetch({
    selectedArtifact,
    selectedArtifactUrl,
    activeIsPreviewText,
    selectedArtifactName,
    previewAvailabilityKey,
    previewRetryVersion,
    setPreviewText,
    setPreviewData,
    setPreviewLoading,
    setCsvPreviewPage,
    setPreviewAvailability,
  });

  // BLOCK-219 Q6 — 批注身份：权威坐标 (artifactId, revisionId)；缺 artifactId 即不可批注。
  const annotationProps = buildResultAnnotationProps({ projectId: project.id, revision: viewedRevision, jobId: job?.id ?? null, artifactName: selectedArtifactLabel || selectedArtifactName || null });

  const retryCurrentPreview = () => {
    setPreviewAvailability({ key: previewAvailabilityKey, status: 'checking', reason: null });
    setPreviewRetryVersion((value) => value + 1);
  };

  const toolbarTruthStatus = typeof activeArtifact?.truthStatus === 'string'
    ? activeArtifact.truthStatus
    : typeof workflow?.artifactTruth?.status === 'string'
      ? workflow.artifactTruth.status
      : null;
  const matchingActiveArtifact = activeArtifact
    && activeArtifact.jobId === (viewedRevision?.toolJobId || job?.id)
    && activeArtifact.name === selectedArtifactName
    ? activeArtifact
    : null;
  const versionFamilyId = viewedRevision?.artifactFamilyId
    || boundInteractionManifest?.artifactFamilyId
    || matchingActiveArtifact?.artifactFamilyId
    || null;
  const versionRevisionId = viewedRevision?.revisionId
    || boundInteractionManifest?.revisionId
    || matchingActiveArtifact?.revisionId
    || null;
  const versionRevisionOrdinal = viewedRevision?.revisionOrdinal
    || boundInteractionRevision?.revisionOrdinal
    || matchingActiveArtifact?.revisionOrdinal
    || null;

  return {
    resolvedTheme,
    result,
    setResult,
    resultError,
    resultRetryVersion,
    setResultRetryVersion,
    loading,
    manifestError,
    manifestLoading,
    setManifestRetryVersion,
    selectedName,
    setSelectedName,
    previewText,
    previewData,
    csvPreviewPage,
    setCsvPreviewPage,
    previewLoading,
    previewRetryVersion,
    previewAvailabilityKey,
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
    fallbackArtifacts,
    artifacts,
    coreArtifacts,
    navSections,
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
    interactionPreviewKey,
    setInteractionPreviewKey,
    boundInteractionManifest,
    boundInteractionRevision,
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
    annotationProps,
    retryCurrentPreview,
    toolbarTruthStatus,
    versionFamilyId,
    versionRevisionId,
    versionRevisionOrdinal,
  };
}
