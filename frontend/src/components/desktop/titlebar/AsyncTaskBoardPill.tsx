/**
 * AsyncTaskBoardPill — UI-843 右上角实时异步任务看板。
 * 单一真源：聚合 conversationRunStore + task_todo + subAgentTasks + 后端 tool_jobs / background-processes，
 * 不建立第二套任务状态存储；空闲收敛为纯图标，运行中/待确认显动态胶囊与步骤进度。
 */
import React, { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/components/icons/Icon';
import { useAppRailOptional } from '@/components/desktop/AppRailContext';
import { stopConversationRun } from '@/components/copilot/conversationRunStore';
import { stopSubAgentTask } from '@/components/copilot/conversationRunStore/subAgentTasks';
import { focusChatTask } from '@/components/copilot/SimpleChat/hooks/useApprovalCardFocus';
import { formatTaskElapsed, type AsyncTaskBoardItem, type AsyncTaskKind } from './asyncTaskBoardModel';
import { useAsyncTaskBoard } from './useAsyncTaskBoard';
import styles from './AsyncTaskBoard.module.css';

const KIND_LABELS: Record<AsyncTaskKind, string> = {
  primary: '主任务',
  subagent: '子任务',
  job: '作业',
  process: '进程',
};

const STATUS_LABELS: Record<AsyncTaskBoardItem['status'], string> = {
  awaiting_approval: '待确认',
  running: '进行中',
  done: '已完成',
  error: '失败',
  stopped: '已停止',
};

export function AsyncTaskBoardPill(): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [anchorPos, setAnchorPos] = useState<{ top: number; left: number }>({ top: 42, left: 16 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dialogId = useId();
  const navigate = useNavigate();
  const appRail = useAppRailOptional();
  const { items, summary, loadingBackend, backendError, refreshBackend, now } = useAsyncTaskBoard(open);

  const closePopover = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(360, window.innerWidth - 16);
      const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
      const top = Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 120));
      setAnchorPos({ top, left });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closePopover();
      } else if (event.key === 'Tab' && dialogRef.current) {
        const buttons = dialogRef.current.querySelectorAll<HTMLButtonElement>('button:enabled');
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        const focused = document.activeElement;
        const wrap = event.shiftKey ? focused === first || focused === dialogRef.current : focused === last;
        if (!first || !dialogRef.current.contains(focused) || wrap) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    };
    position();
    dialogRef.current?.focus();
    window.addEventListener('resize', position);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [closePopover, open]);

  const handleLocate = useCallback((item: AsyncTaskBoardItem) => {
    setOpen(false);
    if (item.conversationId) {
      focusChatTask({
        conversationId: item.conversationId,
        ackToken: item.ackToken,
        runId: item.kind === 'subagent' ? item.taskId : undefined,
      }, appRail?.activeConvId !== item.conversationId);
    }
    if (item.conversationId && item.projectId) {
      if (appRail && appRail.currentProjectId !== item.projectId) {
        appRail.switchConversationInProject(item.conversationId, item.projectId);
      } else if (appRail) {
        appRail.switchConversation(item.conversationId);
        void navigate(`/project/${item.projectId}/chat`);
      } else {
        void navigate(`/project/${item.projectId}/chat`);
      }
    } else if (item.conversationId && appRail) {
      appRail.switchConversation(item.conversationId);
    } else if (item.projectId) {
      void navigate(`/project/${item.projectId}/chat`);
    }
  }, [appRail, navigate]);

  const handleStop = useCallback((item: AsyncTaskBoardItem) => {
    if (item.kind === 'primary' && item.conversationId) {
      stopConversationRun(item.conversationId);
    } else if (item.kind === 'subagent' && item.taskId) {
      stopSubAgentTask(item.taskId);
    }
  }, []);

  const triggerClass = summary.mode === 'approval'
    ? styles.triggerApproval
    : summary.mode === 'running'
      ? styles.triggerActive
      : styles.triggerIdle;

  return (
    <div className={styles.anchor}>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClass}
        onClick={() => setOpen(value => !value)}
        title={summary.tooltip}
        aria-label={summary.pillText ? `异步任务：${summary.pillText}` : '异步任务看板'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        data-testid="async-task-board-trigger"
      >
        {summary.mode === 'idle' ? (
          <Icon name="layers" size={15} />
        ) : (
          <>
            <span
              className={`${styles.statusDot} ${summary.mode === 'approval' ? styles.statusDotApproval : styles.statusDotRunning}`}
              aria-hidden="true"
            />
            <span>{summary.pillText}</span>
          </>
        )}
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <>
          <button
            type="button"
            className={styles.backdrop}
            onClick={closePopover}
            tabIndex={-1}
            aria-label="关闭异步任务看板"
          />
          <div
            className={styles.popover}
            ref={dialogRef}
            id={dialogId}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="异步任务看板"
            data-testid="async-task-board-popover"
            style={{ top: anchorPos.top, left: anchorPos.left }}
          >
            <header className={styles.head}>
              <div className={styles.headTitleWrap}>
                <span className={styles.headTitle}>异步任务</span>
                <span className={styles.headMeta}>
                  {summary.approvalCount ? `${summary.approvalCount} 待确认` : summary.activeCount
                    ? `${summary.activeCount} 运行中` : backendError ? '数据不全' : loadingBackend ? '读取中' : '空闲'}
                </span>
              </div>
              <button
                type="button"
                className={styles.headAction}
                onClick={refreshBackend}
                disabled={loadingBackend}
                title="刷新后台任务"
                aria-label="刷新后台任务"
                data-testid="async-task-board-refresh"
              >
                <Icon name="refresh" size={13} />
              </button>
            </header>

            <div className={styles.list}>
              {backendError && <div className={styles.backendError} role="status">{backendError}</div>}
              {items.length === 0 && !backendError && !loadingBackend ? (
                <div className={styles.empty} data-testid="async-task-board-empty">
                  <Icon name="layers" size={18} />
                  <span>暂无异步任务</span>
                </div>
              ) : (
                items.map((item) => {
                  const canLocate = Boolean(item.projectId || (item.conversationId && appRail));
                  const canStop = item.status === 'running' && (
                    (item.kind === 'primary' && Boolean(item.conversationId))
                    || (item.kind === 'subagent' && Boolean(item.taskId))
                  );
                  const pct = item.totalSteps > 0 ? Math.round((item.completedSteps / item.totalSteps) * 100) : 0;
                  const stepBadgeClass = item.status === 'awaiting_approval'
                    ? `${styles.stepBadge} ${styles.stepBadgeApproval}`
                    : item.status === 'done'
                      ? `${styles.stepBadge} ${styles.stepBadgeDone}`
                      : item.status === 'error'
                        ? `${styles.stepBadge} ${styles.stepBadgeError}`
                        : styles.stepBadge;

                  return (
                    <article
                      key={item.id}
                      className={`${styles.card}${item.status === 'awaiting_approval' ? ` ${styles.cardApproval}` : ''}`}
                      data-testid="async-task-board-item"
                      data-kind={item.kind}
                      data-status={item.status}
                    >
                      <div className={styles.cardTop}>
                        <div className={styles.cardTitleGroup}>
                          <span className={styles.kindTag}>{KIND_LABELS[item.kind]}</span>
                          <span className={styles.cardTitle} title={item.title}>{item.title}</span>
                        </div>
                        <span className={styles.elapsed}>
                          {formatTaskElapsed(item.startedAt, item.completedAt, now)}
                        </span>
                      </div>

                      <div className={styles.stepRow}>
                        <span className={stepBadgeClass}>
                          {item.stepLabel || STATUS_LABELS[item.status]}
                        </span>
                        <span className={styles.stepText} title={item.currentStepText}>
                          {item.currentStepText}
                        </span>
                      </div>

                      {item.totalSteps > 0 && (
                        <div className={styles.progressTrack} aria-hidden="true">
                          <div className={styles.progressFill} style={{ width: `${pct}%` }} />
                        </div>
                      )}

                      {item.steps.length > 0 && (
                        <ul className={styles.stepList}>
                          {item.steps.map((step) => (
                            <li
                              key={step.id}
                              className={`${styles.stepListItem}${step.status === 'in_progress' ? ` ${styles.stepListItemActive}` : step.status === 'completed' ? ` ${styles.stepListItemDone}` : ''}`}
                            >
                              <Icon
                                name={step.status === 'completed' ? 'check' : step.status === 'in_progress' ? 'arrow-right' : 'circle'}
                                size={11}
                              />
                              <span className={styles.stepListText} title={step.content}>{step.content}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className={styles.cardFoot}>
                        <span className={styles.toolMeta}>
                          {item.toolSummary && item.status !== 'running' ? `${STATUS_LABELS[item.status]} · ` : ''}
                          {item.toolSummary || STATUS_LABELS[item.status]}
                        </span>
                        <div className={styles.cardActions}>
                          {canLocate && (
                            <button
                              type="button"
                              className={styles.cardAction}
                              onClick={() => handleLocate(item)}
                              data-testid="async-task-board-locate"
                            >
                              {item.status === 'awaiting_approval' && item.kind === 'primary' ? '去确认' : '定位'}
                            </button>
                          )}
                          {canStop && (
                            <button
                              type="button"
                              className={`${styles.cardAction} ${styles.cardActionDanger}`}
                              onClick={() => handleStop(item)}
                              data-testid="async-task-board-stop"
                            >
                              停止
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}
