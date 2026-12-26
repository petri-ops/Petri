import { useEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
// UI-446 — 审阅 tab 圆点已读回写（激活审阅 tab 即 acknowledge 当前会话改动）
import { acknowledgeConversationChanges } from '@/components/copilot/conversationChangesStore';
import { petriEvents, subscribePetriEvent, type Model3DOpenDetail } from '@/lib/events';

/**
 * HOST-REFACTOR-F2 — 右栏/工作面事件订阅簇（原 ProjectWorkspace 内联，纯搬运零行为变化）：
 * 右栏关闭收起工具菜单、reviewOpenFile/planSurfaceOpen/model3dOpen/agentOpenInRail
 * 事件驱动、审阅 tab 激活即已读回写。
 */
export function useWorkspaceSurfaceEvents({
  rightOpen,
  rightTab,
  activeConvId,
  openRightPanel,
  setRightToolMenuOpen,
  setBrowserUrl,
}: {
  rightOpen: boolean;
  rightTab: string;
  activeConvId: string | null;
  openRightPanel: (tab: string) => void;
  setRightToolMenuOpen: (open: boolean) => void;
  setBrowserUrl?: (url: string) => void;
}): {
  model3dOpenRequest: (Model3DOpenDetail & { nonce: number }) | null;
  agentTabRunId: string | null;
  setAgentTabRunId: Dispatch<SetStateAction<string | null>>;
} {
  useEffect(() => {
    if (!rightOpen) setRightToolMenuOpen(false);
  }, [rightOpen, setRightToolMenuOpen]);
  // BLOCK-28.7 — 聊天区改动卡片点击：打开审阅 tab（文件选中由 useWorkingTreeReview 监听）
  useEffect(() => {
    return subscribePetriEvent(petriEvents.reviewOpenFile, () => {
      openRightPanel('review');
    });
  }, [openRightPanel]);
  useEffect(() => subscribePetriEvent(petriEvents.planSurfaceOpen, () => openRightPanel('plan')), [openRightPanel]);
  // BLOCK-322 UI-653/654 — 聊天产物卡/文件预览/结果预览「在 3D 工作台打开」：
  // 切右栏 model3d 并把来源请求交给工作面（nonce 保证重复打开同一对象也会重新载入）。
  const [model3dOpenRequest, setModel3dOpenRequest] = useState<(Model3DOpenDetail & { nonce: number }) | null>(null);
  useEffect(() => subscribePetriEvent(petriEvents.model3dOpen, (detail) => {
    if (!detail?.scenePath && !detail?.meshPath) return;
    setModel3dOpenRequest({ ...detail, nonce: Date.now() });
    openRightPanel('model3d');
  }), [openRightPanel]);
  // UI-446 — 激活审阅 tab 即视为已读当前会话改动（tab 圆点熄灭；新改动重新点亮）
  useEffect(() => {
    if (rightTab === 'review' && activeConvId) {
      acknowledgeConversationChanges(activeConvId);
    }
  }, [rightTab, activeConvId]);
  // UI-385 — 右栏「智能体」tab：工具行内联卡 / SubAgentsBar / 续派统一派发事件，
  // 这里切 tab 并把面板指到该 runId（详情不再弹独立窗）。
  const [agentTabRunId, setAgentTabRunId] = useState<string | null>(null);
  useEffect(() => {
    return subscribePetriEvent(petriEvents.agentOpenInRail, (detail) => {
      setAgentTabRunId(detail.runId);
      openRightPanel('agent');
    });
  }, [openRightPanel]);

  // UI-825 — 工作区内 Markdown/产物点击 http(s) 外链：默认切右栏内嵌浏览器打开。
  useEffect(() => {
    return subscribePetriEvent(petriEvents.browserOpen, (detail) => {
      const url = typeof detail?.url === 'string' ? detail.url.trim() : '';
      if (!/^https?:\/\//i.test(url)) return;
      setBrowserUrl?.(url);
      openRightPanel('browser');
    });
  }, [openRightPanel, setBrowserUrl]);

  return { model3dOpenRequest, agentTabRunId, setAgentTabRunId };
}
