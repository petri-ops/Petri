/**
 * UI-620 — 消息排队面板（参考 Qoder CN chatQueue 形态）。
 *
 * 每条排队消息自带 插话 / 编辑 / 移除；插话=在下一个安全执行边界交给
 * Agent（不停止当前执行）。立即执行/上移/下移收进「更多」菜单。
 * 面板只在有排队项、溢出提示或暂停发送时出现。
 */

import React, { useEffect, useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import { workspaceFileUrl } from './attachmentInline';
import type { QueuedPrompt } from './hooks/useChatStream';

interface QueuedMessagesPanelProps {
  projectId?: string;
  prompts: QueuedPrompt[];
  autoDrain: boolean;
  overflow: boolean;
  streaming: boolean;
  steeringId: string | null;
  queueCap: number;
  onPause: () => void;
  onResume: () => void;
  onSteer: (id: string) => void;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
  onSendNow: (id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
}

const STEER_TIP = '在下一个安全执行边界交给 Agent，不停止当前执行；运行中可在输入框按 Ctrl+Enter 直接插话';
const STEER_INACTIVE_TIP = '当前没有运行中的任务，消息将继续排队';
const QUEUE_DRAG_MIME = 'application/x-petri-queue-item';

type DropPlace = 'before' | 'after';

function computeMoveSteps(fromIndex: number, toIndex: number, place: DropPlace): { dir: -1 | 1; steps: number } | null {
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return null;
  const rawDest = place === 'after' ? toIndex + 1 : toIndex;
  const targetSlot = fromIndex < rawDest ? rawDest - 1 : rawDest;
  const delta = targetSlot - fromIndex;
  if (delta === 0) return null;
  return { dir: delta > 0 ? 1 : -1, steps: Math.abs(delta) };
}

export function QueuedMessagesPanel({
  projectId,
  prompts,
  autoDrain,
  overflow,
  streaming,
  steeringId,
  queueCap,
  onPause,
  onResume,
  onSteer,
  onEdit,
  onRemove,
  onSendNow,
  onMove,
}: QueuedMessagesPanelProps): React.ReactElement | null {
  const [menuId, setMenuId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; place: DropPlace } | null>(null);

  const clearDragState = () => {
    setDraggingId(null);
    setDropTarget(null);
  };

  useEffect(() => {
    if (!menuId) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuId]);

  if (prompts.length === 0 && !overflow && autoDrain) return null;
  const canReorder = prompts.length > 1;
  const showIndex = canReorder;

  return (
    <div className="sc-queue-panel" role="region" aria-label="待发送队列" data-testid="queue-panel">
      <div className="sc-queue-panel__head">
        <span className="sc-queue-panel__title">
          待发送 · {prompts.length}{!autoDrain ? ' · 已暂停' : ''}
        </span>
        {prompts.length > 0 && autoDrain && (
          <button
            type="button"
            className="sc-queue-panel__headbtn"
            aria-label="暂停自动发送"
            title="暂停自动发送：当前轮完成后保留队列"
            data-testid="queue-pause"
            onClick={onPause}
          >
            <Icon name="pause" size={11} />
            <span>暂停发送</span>
          </button>
        )}
        {!autoDrain && (
          <button
            type="button"
            className="sc-queue-panel__headbtn"
            aria-label="继续自动发送"
            title="继续自动发送：当前轮完成后依次发出"
            data-testid="queue-resume"
            onClick={onResume}
          >
            <Icon name="play" size={11} />
            <span>继续发送</span>
          </button>
        )}
      </div>
      {overflow && (
        <div className="sc-queue-panel__notice" role="status" data-testid="queue-overflow">
          队列已满（上限 {queueCap} 条），请先处理现有条目
        </div>
      )}
      {prompts.length > 0 && (
        <div className="sc-queue-panel__list" role="list">
          {prompts.map((prompt, index) => {
            const steering = steeringId === prompt.id;
            const isFirst = index === 0;
            const isLast = index === prompts.length - 1;
            const isDragging = draggingId === prompt.id;
            const dropPlace = dropTarget?.id === prompt.id && draggingId !== prompt.id ? dropTarget.place : null;
            return (
              <div
                key={prompt.id}
                className={`sc-queue-row${canReorder ? ' sc-queue-row--draggable' : ''}${isDragging ? ' sc-queue-row--dragging' : ''}`}
                role="listitem"
                data-testid={`queue-row-${prompt.id}`}
                data-dragging={isDragging ? 'true' : undefined}
                data-drop-place={dropPlace || undefined}
                draggable={canReorder}
                onDragStart={(event) => {
                  if (!canReorder || (event.target instanceof HTMLElement && event.target.closest('button'))) {
                    event.preventDefault();
                    return;
                  }
                  event.stopPropagation();
                  setMenuId(null);
                  setDraggingId(prompt.id);
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData(QUEUE_DRAG_MIME, prompt.id);
                  event.dataTransfer.setData('text/plain', prompt.id);
                }}
                onDragOver={(event) => {
                  if (!canReorder || !draggingId || draggingId === prompt.id) return;
                  event.preventDefault();
                  event.stopPropagation();
                  event.dataTransfer.dropEffect = 'move';
                  const rect = event.currentTarget.getBoundingClientRect();
                  const place: DropPlace = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                  setDropTarget((current) => (
                    current && current.id === prompt.id && current.place === place ? current : { id: prompt.id, place }
                  ));
                }}
                onDrop={(event) => {
                  if (!canReorder) return;
                  const sourceId = draggingId || event.dataTransfer.getData(QUEUE_DRAG_MIME);
                  if (!sourceId) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const rect = event.currentTarget.getBoundingClientRect();
                  const place: DropPlace = dropTarget?.id === prompt.id
                    ? dropTarget.place
                    : (event.clientY < rect.top + rect.height / 2 ? 'before' : 'after');
                  const fromIndex = prompts.findIndex((item) => item.id === sourceId);
                  const move = computeMoveSteps(fromIndex, index, place);
                  clearDragState();
                  if (!move) return;
                  for (let i = 0; i < move.steps; i += 1) {
                    onMove(sourceId, move.dir);
                  }
                }}
                onDragEnd={clearDragState}
              >
                {showIndex && <span className="sc-queue-row__pos">{index + 1}</span>}
                {prompt.attachments && prompt.attachments.length > 0 && (
                  <span className="sc-queue-row__attachments" data-testid="queue-row-attachments">
                    {prompt.attachments.map((att) => (
                      att.type.startsWith('image/') && projectId ? (
                        <img
                          key={att.path}
                          className="sc-queue-row__thumb"
                          src={workspaceFileUrl(projectId, att.path)}
                          alt={att.name}
                          title={att.name}
                          loading="lazy"
                        />
                      ) : (
                        <span key={att.path} className="sc-queue-row__att-badge" title={att.name}>
                          <Icon name={att.type.startsWith('image/') ? 'image' : 'file'} size={12} />
                        </span>
                      )
                    ))}
                  </span>
                )}
                <span className="sc-queue-row__text" title={prompt.text}>{prompt.text}</span>
                <span className="sc-queue-row__actions">
                  <button
                    type="button"
                    className="sc-queue-row__steer"
                    data-testid="queue-chip-steer"
                    disabled={!streaming || steering}
                    aria-label="插话（下一个安全边界交给 Agent）"
                    title={streaming ? STEER_TIP : STEER_INACTIVE_TIP}
                    onClick={() => onSteer(prompt.id)}
                  >
                    <Icon name={steering ? 'clock' : 'arrow-right'} size={12} />
                    <span>{steering ? '插话中' : '插话'}</span>
                  </button>
                  <button
                    type="button"
                    className="sc-queue-row__btn"
                    aria-label="编辑该排队消息"
                    title="编辑（撤回到输入框）"
                    data-testid="queue-chip-withdraw"
                    onClick={() => onEdit(prompt.id)}
                  >
                    <Icon name="pencil" size={13} />
                  </button>
                  <button
                    type="button"
                    className="sc-queue-row__btn sc-queue-row__btn--danger"
                    aria-label="移除该排队消息"
                    title="移除消息"
                    data-testid="queue-chip-remove"
                    onClick={() => onRemove(prompt.id)}
                  >
                    <Icon name="trash" size={13} />
                  </button>
                  <button
                    type="button"
                    className="sc-queue-row__btn"
                    aria-label="更多操作"
                    title="更多操作"
                    aria-haspopup="menu"
                    aria-expanded={menuId === prompt.id}
                    data-testid="queue-chip-more"
                    onClick={() => setMenuId((current) => (current === prompt.id ? null : prompt.id))}
                  >
                    <Icon name="more-horizontal" size={14} />
                  </button>
                </span>
                {menuId === prompt.id && (
                  <>
                    <button
                      type="button"
                      className="sc-queue-menu-overlay"
                      aria-label="关闭排队操作菜单"
                      onClick={() => setMenuId(null)}
                    />
                    <div className="sc-queue-row__menu" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="queue-chip-send-now"
                        title={streaming ? '停止当前任务，并优先执行这条排队消息' : '把这条排队消息移到队首'}
                        onClick={() => { setMenuId(null); onSendNow(prompt.id); }}
                      >
                        {streaming ? '立即执行（打断当前任务）' : '移到队首'}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="queue-chip-up"
                        disabled={isFirst}
                        onClick={() => { setMenuId(null); onMove(prompt.id, -1); }}
                      >
                        上移
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="queue-chip-down"
                        disabled={isLast}
                        onClick={() => { setMenuId(null); onMove(prompt.id, 1); }}
                      >
                        下移
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
