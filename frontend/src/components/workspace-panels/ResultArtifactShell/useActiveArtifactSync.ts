// HOST-REFACTOR-F3 — activeArtifact 同步 effect 子 hook：原 useResultArtifactModel 内联 effect 逐行外迁，零行为变化。
// 仅搬运：effect 体、依赖数组、投影比较与赋值语义与拆分前逐行一致，不引入第二份状态真相。
import { useEffect } from 'react';
import type { ToolJob } from '@/lib/project-types';
import type { ArtifactInteractionManifest, ArtifactSelection } from '@/lib/artifact-selection';
import type { ResultArtifactKind, ResultArtifactRecord } from '@/lib/result-manifest';
import type { ArtifactRevision } from '@/components/artifact-core/resultStudioClient';
import { isSameActiveArtifactProjection, withHydratedArtifactIdentity } from '@/components/artifact-core/activeArtifactProjection';
import type { ActiveArtifact, JobResult } from '../ResultView/types';
import type { PreviewAvailability } from './types';

export interface UseActiveArtifactSyncOptions {
  job: ToolJob | null;
  effectiveJobStatus: ToolJob['status'];
  selectedArtifact: ResultArtifactRecord | null;
  viewedRevision: ArtifactRevision | null;
  selectedArtifactName: string;
  selectedArtifactKind: ResultArtifactKind;
  selectedArtifactUrl: string;
  boundInteractionManifest: ArtifactInteractionManifest | null;
  boundInteractionRevision: ArtifactRevision | null;
  boundArtifactSelection: ArtifactSelection | null;
  result: JobResult | null;
  effectivePreviewAvailability: PreviewAvailability;
  activeArtifact: ActiveArtifact | null;
  onActiveArtifactChange: (artifact: ActiveArtifact | null) => void;
}

export function useActiveArtifactSync({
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
}: UseActiveArtifactSyncOptions): void {
  useEffect(() => {
    if (!job || effectiveJobStatus !== 'done') {
      onActiveArtifactChange(null);
      return;
    }
    if (!selectedArtifact && !viewedRevision) return; // BLOCK-252 keep hydrated identity
    const artifact: ActiveArtifact = {
      jobId: viewedRevision?.toolJobId || job.id,
      toolId: job.tool_id,
      name: selectedArtifactName,
      type: selectedArtifact?.type || selectedArtifactKind,
      label: selectedArtifact?.label || selectedArtifact?.title || selectedArtifactName,
      url: selectedArtifactUrl,
      // RS3 semantic 维度：来自后端基于完整文件产出的交互清单。
      // 清单还没到（或该类型不支持交互）时保持 null，不猜测。
      semanticKind: selectedArtifactKind,
      revisionId: viewedRevision?.revisionId ?? boundInteractionManifest?.revisionId ?? null,
      revisionOrdinal: viewedRevision?.revisionOrdinal ?? boundInteractionRevision?.revisionOrdinal ?? null,
      artifactFamilyId: viewedRevision?.artifactFamilyId ?? boundInteractionManifest?.artifactFamilyId ?? null,
      // BLOCK-141 R-5：viewer interaction manifest 的 artifactId 上投影——
      // D2 注入归属校验（useResultStudioEditContext）的可比来源。
      artifactId: boundInteractionManifest?.artifactId ?? null,
      entityType: boundInteractionManifest?.entityType ?? null,
      idField: boundInteractionManifest?.idField ?? null,
      selectionDurable: boundInteractionManifest?.selectionDurable ?? false,
      interactionCapabilities: boundInteractionManifest?.capabilities ?? [],
      selection: boundArtifactSelection,
      selectionId: boundArtifactSelection?.selectionId || null,
      truthStatus: viewedRevision?.validationStatus ?? result?.deliveryManifest?.status ?? null,
      conclusion: viewedRevision && !viewedRevision.isCurrent ? null : result?.deliveryManifest?.summary?.conclusion ?? null,
      availabilityStatus: selectedArtifact ? effectivePreviewAvailability.status : 'available',
      availabilityReason: selectedArtifact ? effectivePreviewAvailability.reason : null,
    };
    // Interaction manifest arrives after the file body; compare full projection for late hydration.
    const projected = withHydratedArtifactIdentity(activeArtifact, artifact, selectedArtifactName, viewedRevision);
    if (!isSameActiveArtifactProjection(activeArtifact, projected)) onActiveArtifactChange(projected);
  }, [
    activeArtifact,
    boundArtifactSelection,
    boundInteractionManifest,
    boundInteractionRevision,
    effectivePreviewAvailability.reason,
    effectivePreviewAvailability.status,
    effectiveJobStatus,
    job,
    onActiveArtifactChange,
    result?.deliveryManifest?.status,
    result?.deliveryManifest?.summary?.conclusion,
    selectedArtifact ?? null,
    selectedArtifactKind,
    selectedArtifactUrl,
    viewedRevision,
  ]);
}
