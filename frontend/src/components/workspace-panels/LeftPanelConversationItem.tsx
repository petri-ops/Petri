import React from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icons/Icon';
import { useConversationRun } from '@/components/copilot/conversationRunStore';
import { setConversationDragData } from '@/components/copilot/SimpleChat/conversationDrag';
import type { ConversationSummary } from '@/components/copilot/copilotConversationsClient';
import { formatDate, formatRelativeShort } from '@/lib/format';
import { copyText, exportConversation } from '@/lib/conversationActions';
import styles from '@/pages/project-workspace.module.css';
import type { LeftPanelContext } from './leftPanelTypes';

export function ConversationItem({
  conversation,
  projectId,
  ctx,
  isCurrent,
}: {
  conversation: ConversationSummary;
  projectId: string;
  ctx: LeftPanelContext;
  isCurrent: boolean;
}): React.ReactElement {
  const conversationRun = useConversationRun(conversation.id);
  const [editing, setEditing] = React.useState(false);
  const [title, setTitle] = React.useState(conversation.title);
  // UI-715 — 会话行右键信息菜单（对标 ZCode 左侧会话右键形态）：只读展示会话 ID +
  // 复制 ID / 复制会话信息（JSON），服务「全链可审计」的定位取证场景（乙组取证多次需要会话 id）。
  const [infoMenu, setInfoMenu] = React.useState<{ x: number; y: number } | null>(null);
  const [copyFeedback, setCopyFeedback] = React.useState(false);
  const [exportFeedback, setExportFeedback] = React.useState<string | null>(null);
  const infoMenuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!infoMenu) return;
    const onDown = (e: MouseEvent) => {
      if (infoMenuRef.current && !infoMenuRef.current.contains(e.target as Node)) setInfoMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInfoMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [infoMenu]);

  const copyConversationInfo = async () => {
    const payload = JSON.stringify({
      id: conversation.id,
      title: conversation.title,
      projectId,
      status: conversation.status,
      parentId: conversation.parent_id ?? null,
      messageCount: conversation.message_count,
      createdAt: conversation.created_at,
      updatedAt: conversation.updated_at,
    }, null, 2);
    try { await navigator.clipboard.writeText(payload); } catch { /* 剪贴板不可用则静默，菜单仍关闭 */ }
    setInfoMenu(null);
  };

  const isRunning = conversationRun?.status === 'running';
  const hasBranch = Boolean(conversation.parent_id);

  const [prevPropTitle, setPrevPropTitle] = React.useState(conversation.title);
  if (prevPropTitle !== conversation.title) {
    setPrevPropTitle(conversation.title);
    setTitle(conversation.title);
  }

  const finishRename = async () => {
    const nextTitle = title.trim();
    if (!nextTitle || nextTitle === conversation.title) {
      setTitle(conversation.title);
      setEditing(false);
      return;
    }
    const ok = await ctx.renameConversation(conversation.id, nextTitle);
    if (!ok) setTitle(conversation.title);
    setEditing(false);
  };

  return (
    <li
      className={`${styles.convItem} ${isCurrent && conversation.id === ctx.activeConvId ? styles.convItemActive : ''} ${hasBranch ? styles.convItemBranch : ''}`}
      draggable
      data-conversation-id={conversation.id}
      title="拖到输入框引用此会话（也可用 @ 选择会话）"
      onDragStart={(event) => {
        event.stopPropagation();
        setConversationDragData(event.dataTransfer, conversation);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        setInfoMenu({ x: event.clientX, y: event.clientY });
      }}
      onClick={() => {
        if (!isCurrent) ctx.switchConversationInProject(conversation.id, projectId);
        else ctx.handleSwitchConversation(conversation.id);
      }}
    >
      {isRunning ? (
        <span className={styles.convRunningDot} title="正在后台处理" aria-label="正在后台处理" />
      ) : hasBranch ? (
        <span className={styles.convBranchIndicator} title={`分支自 ${conversation.parent_id}`} aria-label="分支对话">⤴</span>
      ) : (
        <Icon name="message-circle" size={12} />
      )}
      {editing ? (
        <input
          className={styles.treeRenameInput}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onClick={(event) => event.stopPropagation()}
          onBlur={() => void finishRename()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void finishRename();
            if (event.key === 'Escape') {
              setTitle(conversation.title);
              setEditing(false);
            }
          }}
          autoFocus
        />
      ) : (
        <button
          type="button"
          className={styles.convItemTitle}
          onDoubleClick={(event) => {
            event.stopPropagation();
            setEditing(true);
          }}
          title="双击重命名对话"
        >
          {conversation.title}
        </button>
      )}
      {!editing && (
        <>
          {/* UI-331 — 会话行右侧短式相对时间（图1 形态）；悬停显绝对时间 */}
          <span
            className={styles.convItemTime}
            title={`更新于 ${formatDate(conversation.updated_at)}`}
          >
            {formatRelativeShort(conversation.updated_at)}
          </span>
          <button
            type="button"
            className={styles.convItemForkBtn}
            onClick={(event) => {
              event.stopPropagation();
              void ctx.forkConversation(conversation.id);
            }}
            title="创建分支"
          >
            <Icon name="git-branch" size={11} />
          </button>
          <button
            type="button"
            className={styles.convItemTrashBtn}
            onClick={(event) => {
              event.stopPropagation();
              void ctx.archiveConversation(conversation.id);
            }}
            title={isRunning ? '会话正在后台处理，完成后可移入回收站' : '移入回收站'}
            disabled={isRunning}
          >
            <Icon name="trash" size={11} />
          </button>
        </>
      )}
      {infoMenu && createPortal(
        <>
          <div
            className={styles.convContextOverlay}
            onClick={() => setInfoMenu(null)}
            aria-label="关闭会话菜单"
          />
          <div
            ref={infoMenuRef}
            role="menu"
            aria-label={`会话菜单 ${conversation.title}`}
            className={styles.convContextMenu}
            style={{ left: infoMenu.x, top: infoMenu.y }}
          >
            <div className={styles.convContextMenuId}>
              {conversation.id}
            </div>
            <button
              type="button"
              role="menuitem"
              className={styles.convContextMenuItem}
              onClick={() => {
                void copyText(conversation.id).then((ok) => {
                  if (!ok) return; // 失败保持菜单可见（静默失败即本 bug 根因，不再吞错）
                  setCopyFeedback(true);
                  window.setTimeout(() => { setCopyFeedback(false); setInfoMenu(null); }, 520);
                });
              }}
            >
              {copyFeedback ? '✓ 已复制会话 ID' : '复制会话 ID'}
            </button>
            <button
              type="button"
              role="menuitem"
              className={styles.convContextMenuItem}
              onClick={() => void copyConversationInfo()}
            >
              复制会话信息（JSON）
            </button>
            <button
              type="button"
              role="menuitem"
              className={styles.convContextMenuItem}
              onClick={() => {
                setExportFeedback('导出中…');
                void exportConversation(conversation.id, (message) => {
                  // 轻量回执：菜单项文字异步变「✓/失败」，不弹模态、不打断核查流程
                  setExportFeedback(message.startsWith('已导出') ? '✓ 已导出会话' : '导出失败');
                  window.setTimeout(() => { setExportFeedback(null); setInfoMenu(null); }, 1800);
                });
              }}
            >
              {exportFeedback || '导出会话'}
            </button>
          </div>
        </>,
        document.body,
      )}
    </li>
  );
}

