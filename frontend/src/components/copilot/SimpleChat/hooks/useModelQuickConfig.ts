/**
 * useModelQuickConfig — BLOCK-456（承接 UI-MODELCFG-1 / UI-696）：模型菜单行内
 * 就地修改该模型的上下文窗口 / 默认思考档，直接写权威 model_profiles.modelPreferences。
 *
 * 保存语义：`POST /api/ai/settings` 部分更新，发送 `model_profile_patch`
 * `{ profileId, model?, ...patch }`（不再借道 legacy chat_model_presets）；
 * 服务端原子合并进 model_profiles 并同步兼容快照。
 * 写回结果必须可见：成功提示「下一轮生效」，失败提示并回落到服务端值。
 */

import { useCallback, useState } from 'react';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import { parseModelBinding } from '@/lib/model-capabilities';
import { THINKING_LEVELS } from '@/components/copilot/thinkingLevel';

export type QuickSaveNotice = { text: string; tone: 'ok' | 'error' } | null;

export interface ModelConfigPatch {
  contextWindow?: number;
  defaultThinkingLevel?: string;
}

export function useModelQuickConfig({
  refresh,
}: {
  refresh: () => Promise<void> | void;
}): { updateModelConfig: (presetId: string, patch: ModelConfigPatch) => void; notice: QuickSaveNotice } {
  const [notice, setNotice] = useState<QuickSaveNotice>(null);

  const updateModelConfig = useCallback((presetId: string, patch: ModelConfigPatch) => {
    if (!presetId) return;
    const clean: ModelConfigPatch = {};
    if (patch.contextWindow !== undefined && Number.isFinite(patch.contextWindow) && patch.contextWindow > 0) {
      clean.contextWindow = Math.round(patch.contextWindow);
    }
    if (patch.defaultThinkingLevel !== undefined && (THINKING_LEVELS as readonly string[]).includes(patch.defaultThinkingLevel)) {
      clean.defaultThinkingLevel = patch.defaultThinkingLevel;
    }
    if (clean.contextWindow === undefined && clean.defaultThinkingLevel === undefined) return;
    const binding = parseModelBinding(presetId);
    if (!binding.profileId) return;
    void (async () => {
      try {
        const token = getToken();
        const response = await fetch(`${getPlatformApiPrefix()}/ai/settings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({
            model_profile_patch: {
              profileId: binding.profileId,
              ...(binding.model ? { model: binding.model } : {}),
              ...clean,
            },
          }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        setNotice(null);
        await refresh();
        setNotice({ text: '已保存 · 下一轮生效', tone: 'ok' });
      } catch {
        setNotice({ text: '保存失败，已回退到服务端值', tone: 'error' });
        try { await refresh(); } catch { /* 刷新失败时保持界面原值，不假称已保存 */ }
      }
    })();
  }, [refresh]);

  return { updateModelConfig, notice };
}