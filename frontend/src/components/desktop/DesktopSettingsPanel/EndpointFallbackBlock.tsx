import React from 'react';
import type { ChatModelPreset } from '@/hooks/useAiSettings';

interface Props {
  fallbackEnabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  candidates: ChatModelPreset[];
  selectedIds: string[];
  onToggleCandidate: (profileId: string, checked: boolean) => void;
}

export function EndpointFallbackBlock({
  fallbackEnabled,
  onToggleEnabled,
  candidates,
  selectedIds,
  onToggleCandidate,
}: Props): React.ReactElement {
  return (
    <div className="petri-model-fallback" aria-label="Agent 模型自动容错">
      <label className="petri-model-fallback__toggle">
        <input
          type="checkbox"
          checked={fallbackEnabled}
          onChange={(event) => onToggleEnabled(event.target.checked)}
        />
        <span>
          <strong>Agent 自动容错</strong>
          <small>主模型遇到限流、服务异常或最终整理协议失败时，按顺序尝试已选备用模型。</small>
        </span>
      </label>
      <div className="petri-model-fallback__choices" aria-label="Agent 备用模型">
        {candidates.map((profile) => {
          const selected = selectedIds.includes(profile.id);
          return (
            <label key={profile.id} className={selected ? 'is-selected' : ''}>
              <input
                type="checkbox"
                checked={selected}
                onChange={(event) => onToggleCandidate(profile.id, event.target.checked)}
              />
              <span>{profile.label || profile.model}</span>
            </label>
          );
        })}
        {candidates.length === 0 && (
          <span className="petri-field__hint">还没有其他支持工具调用的模型渠道。</span>
        )}
      </div>
    </div>
  );
}
