// HOST-REFACTOR-F3 — 选中产物 / viewer 派生子 hook：原 useResultArtifactModel 内联派生块逐行外迁，零行为变化。
// 仅搬运：useMemo 依赖数组、条件分支与赋值语义与拆分前逐行一致，不引入第二份状态真相。
import { useMemo } from 'react';
import {
  findArtifactByName,
  pickPreferredArtifact,
  classifyArtifact,
  type ResultArtifactKind,
  type ResultArtifactRecord,
} from '@/lib/result-manifest';
import {
  findResultArtifactPickerOption,
  type ResultArtifactPickerGroup,
} from '@/lib/result-artifact-display';
import { revisionArtifactUrl, type ArtifactRevision } from '@/components/result-studio/resultStudioClient';
import { resolveResultViewer as registryResolveResultViewer, type ResultViewerAdapter } from '@/components/result-studio/viewerRegistry';
import { resolveResultArtifactUrl } from '@/components/result-studio/resultSurface';
import { isTextFile, isMarkdownFile } from '@/lib/previewFileUtils';

export interface SelectedArtifactProjection {
  selectedArtifact: ResultArtifactRecord | null;
  selectedArtifactName: string;
  selectedArtifactKind: ResultArtifactKind;
  selectedArtifactLabel: string;
  selectedArtifactUrl: string;
  activeIsPreviewText: boolean;
  viewerAdapter: ResultViewerAdapter;
  viewerFallbackReasonCode: 'preview_disabled' | 'no_matching_viewer' | undefined;
}

export interface SelectedArtifactProjectionOptions {
  artifacts: ResultArtifactRecord[];
  coreArtifacts: ResultArtifactRecord[];
  artifactPickerGroups: ResultArtifactPickerGroup[];
  preferredArtifactName: string;
  pendingArtifactName: string | null | undefined;
  selectedName: string;
  viewedRevision: ArtifactRevision | null;
  buildUrl: (name: string) => string;
}

export function useSelectedArtifactProjection({
  artifacts,
  coreArtifacts,
  artifactPickerGroups,
  preferredArtifactName,
  pendingArtifactName,
  selectedName,
  viewedRevision,
  buildUrl,
}: SelectedArtifactProjectionOptions): SelectedArtifactProjection {
  const selectedArtifact = useMemo(() => {
    const asPrimaryArtifact = (artifact: ResultArtifactRecord | null): ResultArtifactRecord | null => {
      if (!artifact) return null;
      const grouped = findResultArtifactPickerOption(artifactPickerGroups, artifact.name);
      return grouped
        ? findArtifactByName(artifacts, grouped.option.primary.name) || artifact
        : artifact;
    };
    const current = findArtifactByName(artifacts, selectedName);
    if (current) return asPrimaryArtifact(current);
    // The pending artifact (from chat click / cross-project navigation)
    // wins over the active-artifact hint when both are present.
    const pending = pendingArtifactName ? findArtifactByName(artifacts, pendingArtifactName) : null;
    if (pending) return asPrimaryArtifact(pending);
    return asPrimaryArtifact(
      pickPreferredArtifact(coreArtifacts, preferredArtifactName) ||
      coreArtifacts[0] ||
      null
    );
  }, [artifactPickerGroups, artifacts, coreArtifacts, pendingArtifactName, preferredArtifactName, selectedName]);
  const viewedArtifactName = viewedRevision
    ? viewedRevision.outputPath.split('/').pop() || viewedRevision.artifactId
    : '';
  const selectedArtifactName = viewedArtifactName || selectedArtifact?.name || '';
  const selectedArtifactUrl = viewedRevision
    ? revisionArtifactUrl(viewedRevision.revisionId)
    : selectedArtifact
      ? resolveResultArtifactUrl(selectedArtifact.url, buildUrl(selectedArtifact.name))
      : '';
  const selectedArtifactKind = selectedArtifact
    ? classifyArtifact(selectedArtifact)
    : classifyArtifact({ name: selectedArtifactName, type: '' });
  const selectedArtifactLabel = selectedArtifact
    ? selectedArtifact.label || selectedArtifact.title || selectedArtifact.name
    : '';
  const activeIsHtml = selectedArtifactKind === 'report' || /\.html?$/i.test(selectedArtifactName);
  const activeIsText =
    !activeIsHtml &&
    (selectedArtifactKind === 'text' || isTextFile(selectedArtifactName) || isMarkdownFile(selectedArtifactName) || /\.json$/i.test(selectedArtifactName) || /\.(csv|tsv)$/i.test(selectedArtifactName));
  const activeIsPreviewText = activeIsText && !activeIsHtml;
  // BLOCK-369（NSO-W3 F-09）解析完整结果以携带机器可读降级原因（binary 兜底时上抛 Shell）。
  // BLOCK-369（F-09）全量解析携带降级原因（binary 兜底上抛 Shell）。
  const viewerResolution = selectedArtifact
    ? registryResolveResultViewer({
        kind: selectedArtifactKind,
        fileName: selectedArtifactName,
        preview: selectedArtifact.preview,
      })
    : undefined;
  const viewerAdapter = viewerResolution ? viewerResolution.adapter : 'binary';
  const viewerFallbackReasonCode = viewerResolution?.adapter === 'binary' ? viewerResolution.reasonCode : undefined;

  return {
    selectedArtifact,
    selectedArtifactName,
    selectedArtifactKind,
    selectedArtifactLabel,
    selectedArtifactUrl,
    activeIsPreviewText,
    viewerAdapter,
    viewerFallbackReasonCode,
  };
}
