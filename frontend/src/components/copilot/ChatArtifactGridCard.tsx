import React, { useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import { ChatArtifactCard, artifactKind, type ChatArtifact } from './ChatArtifactCard';
import type { GeneratedArtifactGroup } from '@/lib/generatedArtifactGroups';
import styles from './ChatArtifact.module.css';

type Project = { projectId?: string | null };

function ArtifactBatch({ group, projectId }: Project & { group: GeneratedArtifactGroup }) {
  const { artifacts } = group;
  const kinds = artifacts.map(artifactKind);
  const pair = artifacts.length === 2 && kinds.includes('image') && kinds.includes('video');
  const [ratios, setRatios] = useState({ image: 1.5, video: 16 / 9 });
  // 保持 DOM 与原始生成顺序。只按真实媒体比例分配列宽，不挪动正在播放的视频。
  const weights = kinds.map(kind => kind === 'video' ? ratios.video : ratios.image);
  const geometry = pair ? {
    '--columns': weights.map(weight => `minmax(0, ${weight}fr)`).join(' '),
    '--ratio-sum': ratios.video + ratios.image,
  } as React.CSSProperties : undefined;
  const onSize = (kind: 'image' | 'video', width: number, height: number) => {
    if (!width || !height) return;
    const ratio = Math.min(2, Math.max(1, width / height));
    setRatios((prev) => {
      if (kind === 'video') return prev.video === ratio ? prev : { ...prev, video: ratio };
      return prev.image === ratio ? prev : { ...prev, image: ratio };
    });
  };
  return (
    <section className={styles.batch} data-testid="chat-artifact-grid-card">
      <div className={styles.heading} data-testid="chat-artifact-grid-header">
        <Icon name="layers" size={15} />
        {`本轮产物 ${artifacts.length} 项`}
      </div>
      <div className={styles.grid} data-layout={pair ? 'pair' : 'flow'} style={geometry} data-testid="chat-artifact-grid">
        {artifacts.map((artifact, index) => (
          <ArtifactTile key={`${artifact.url || artifact.path || artifact.name}:${index}`}
            artifact={artifact} projectId={projectId} onSize={pair ? onSize : undefined} />
        ))}
      </div>
    </section>
  );
}

function ArtifactTile({ artifact, projectId, onSize }: Project & {
  artifact: ChatArtifact;
  onSize?: (kind: 'image' | 'video', width: number, height: number) => void;
}) {
  const kind = artifactKind(artifact);
  const wide = kind === 'video' || kind === 'model' || kind === 'html';
  return (
    <div className={styles.tile} data-wide={wide || undefined} data-testid="chat-artifact-grid-tile">
      <div data-wide={wide || undefined} data-testid={`chat-artifact-grid-tile-${wide ? 'video' : 'image'}`}>
        <ChatArtifactCard toolJobId="" expanded projectId={projectId}
          durationMs={artifact.durationMs} artifacts={[artifact]} onMediaSize={onSize} />
      </div>
    </div>
  );
}

export function ChatArtifactGridCard({ groups, projectId }: Project & { groups: GeneratedArtifactGroup[] }) {
  if (!groups.length) return null;
  return <>{groups.map(group => (
    <ArtifactBatch key={group.traceId || `round:${group.iteration}`} group={group} projectId={projectId} />
  ))}</>;
}
