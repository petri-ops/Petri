/**
 * SideChatPanel — item 102 侧聊内嵌/独立窗共用实例。
 *
 * 单一真相：per-project localStorage key（sideChatConvKey）承载侧聊会话，
 * 右栏内嵌与原生独立窗读写同一把 key → 弹出/关窗/再弹出不丢会话。
 * 实例配置（compact + slimComposer + lockedAccessMode='read' + inputHeight）
 * 从 SideChatWindowPage 外迁至此，两处消费同一份，避免形态漂移。
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import { SimpleChat } from '@/components/copilot/SimpleChat';
import { resolveSideChatConversation, sideChatConvKey } from '@/lib/sideChatWindow';
import button from '@/components/ui/controls/button.module.css';
import styles from './SideChatPanel.module.css';
import { readStorage, writeStorage, removeStorage } from '@/lib/safeStorage'; // W9-11

export interface SideChatPanelProps {
  projectId: string;
  /** 主会话：无侧聊记忆时 fork 继承记录（与独立窗同语义）。 */
  sourceConversationId?: string | null;
  /** 独立窗从 URL query 带入的初始会话（优先于 localStorage）。 */
  initialConversationId?: string | null;
  /** 传入即在内容区顶部渲染「弹出独立窗」按钮（右栏内嵌用）。 */
  onPopOut?: () => void;
  /** 窄面形态（380px 原生独立窗）：保留 compact+slimComposer 极简配置。
   *  右栏内嵌是宽面板，默认 false → 完整提示+底部计量条（与左栏主会话一致）。 */
  narrow?: boolean;
}

function readStored(projectId: string): string | null {
  try {
    return readStorage(sideChatConvKey(projectId));
  } catch {
    return null;
  }
}

function useSideChatConversation(
  projectId: string,
  sourceConversationId: string | null | undefined,
  initialConversationId: string | null | undefined,
) {
  const [convId, setConvId] = useState<string | null>(() => initialConversationId ?? readStored(projectId));

  // 首开且无记忆 → fork 主会话（异步）；与 openSideChatWindow 共用解析函数。
  useEffect(() => {
    if (convId || !projectId || !sourceConversationId) return undefined;
    let cancelled = false;
    void resolveSideChatConversation({ projectId, sourceConversationId }).then((id) => {
      if (!cancelled && id) setConvId(id);
    });
    return () => { cancelled = true; };
  }, [convId, projectId, sourceConversationId]);

  const onConversationChange = useCallback((id: string | null) => {
    setConvId(id);
    try {
      if (id) writeStorage(sideChatConvKey(projectId), id);
      else removeStorage(sideChatConvKey(projectId));
    } catch {
      // localStorage 不可用时退化为内存态
    }
  }, [projectId]);

  return { convId, onConversationChange };
}

export function SideChatPanel({
  projectId,
  sourceConversationId = null,
  initialConversationId = null,
  onPopOut,
  narrow = false,
}: SideChatPanelProps): React.ReactElement {
  const { convId, onConversationChange } = useSideChatConversation(
    projectId,
    sourceConversationId,
    initialConversationId,
  );

  return (
    <div className={styles.panel} data-testid="side-chat-panel">
      {onPopOut && (
        <div className={styles.toolbar}>
          <button
            type="button"
            className={`${button.ghost} ${styles.popOutAction}`}
            data-testid="side-chat-popout-btn"
            onClick={onPopOut}
            aria-label="弹出独立窗"
            title="弹出独立窗"
          >
            <Icon name="expand" size={13} />
            <span>弹出独立窗</span>
          </button>
        </div>
      )}
      <div className={styles.body}>
        <SimpleChat
          key={convId ?? 'side-new'}
          projectId={projectId}
          conversationId={convId}
          onConversationChange={onConversationChange}
          inputHeight={88}
          compact={narrow}
          lockedAccessMode="read"
          slimComposer={narrow}
        />
      </div>
    </div>
  );
}
