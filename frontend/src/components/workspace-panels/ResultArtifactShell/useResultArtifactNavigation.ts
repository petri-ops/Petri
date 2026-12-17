// HOST-REFACTOR-F3 — 清单/产物/导航派生子 hook：原 useResultArtifactModel 内联派生块逐行外迁，零行为变化。
// 仅搬运：useMemo 依赖数组、条件分支与赋值语义与拆分前逐行一致，不引入第二份状态真相。
import { useMemo } from 'react';
import {
  normalizeResultManifest,
  classifyArtifact,
  buildResultArtifactNavigation,
  type ResultArtifactRecord,
} from '@/lib/result-manifest';
import {
  buildResultArtifactPickerGroups,
  filterResultArtifactRelatedSections,
  isRelatedArtifactKind,
} from '@/lib/result-artifact-display';

export interface ResultArtifactNavigation {
  artifacts: ResultArtifactRecord[];
  coreArtifacts: ResultArtifactRecord[];
  navSections: ReturnType<typeof buildResultArtifactNavigation>;
  artifactPickerGroups: ReturnType<typeof buildResultArtifactPickerGroups>;
  compactRelatedSections: ReturnType<typeof filterResultArtifactRelatedSections>;
  reportArtifact: ResultArtifactRecord | null;
  materializedReportArtifact: ResultArtifactRecord | null;
}

export function useResultArtifactNavigation(
  manifestRaw: unknown,
  fallbackArtifacts: ResultArtifactRecord[],
): ResultArtifactNavigation {
  const manifest = useMemo(
    () => normalizeResultManifest(manifestRaw, fallbackArtifacts),
    [fallbackArtifacts, manifestRaw]
  );
  const manifestArtifacts = manifest?.artifacts?.length ? manifest.artifacts : fallbackArtifacts;
  const artifacts = manifestArtifacts;
  const coreArtifacts = useMemo(
    () => artifacts.filter((artifact) => classifyArtifact(artifact) !== 'report'),
    [artifacts]
  );
  const navSections = useMemo(
    () => buildResultArtifactNavigation(manifest, artifacts),
    [artifacts, manifest]
  );
  const primaryNavSections = useMemo(
    () => navSections.filter((section) => !isRelatedArtifactKind(section.kind)),
    [navSections]
  );
  const relatedNavSections = useMemo(
    () => navSections.filter((section) => isRelatedArtifactKind(section.kind)),
    [navSections]
  );
  const resultPickerSections = useMemo(
    () => (primaryNavSections.length > 0 ? primaryNavSections : navSections),
    [navSections, primaryNavSections],
  );
  const artifactPickerGroups = useMemo(
    () => buildResultArtifactPickerGroups(resultPickerSections, {
      includeRelated: primaryNavSections.length === 0,
      allArtifacts: artifacts,
    }),
    [artifacts, primaryNavSections.length, resultPickerSections],
  );
  const compactRelatedSections = useMemo(
    () => primaryNavSections.length > 0
      ? filterResultArtifactRelatedSections(relatedNavSections, artifactPickerGroups)
      : [],
    [artifactPickerGroups, primaryNavSections.length, relatedNavSections],
  );
  const reportArtifact = useMemo(
    () =>
      artifacts.find((artifact) => classifyArtifact(artifact) === 'report') ||
      artifacts.find((artifact) => /\.(html?|xhtml)$/i.test(artifact.name)) ||
      null,
    [artifacts]
  );
  const materializedReportArtifact = useMemo(
    () => artifacts.find((artifact) => /(^|\/)final-report\.html$/i.test(artifact.name)) || null,
    [artifacts]
  );

  return {
    artifacts,
    coreArtifacts,
    navSections,
    artifactPickerGroups,
    compactRelatedSections,
    reportArtifact,
    materializedReportArtifact,
  };
}
