// ============================================================
// AgentRunPanel — UI-385：子智能体实时详情面板（右栏 tab 承载）。
//
// 自 AgentWindowPage（BLOCK-59 P4 / BLOCK-65 P1-a）提取：数据全部来自
// /api/ai/agent/task/:taskId 既有 SSE（task_events 回放 + 实时推送，
// 复用 copilotClient subscribeAgentTask——与主窗同一订阅路径）；交互
// 完整保留：中断（两步确认）/ 留言（队列语义）/ 继续派（沿用父链/
// 模型/权限）。
//
// UI-385（用户裁决）：子智能体详情不再弹独立窗——续派产生的新 agent
// 经 onSpawnedAgent 回调交由宿主（右栏 tab 切换），独立窗路线退役。
// ============================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WorkbenchFlagGate } from './WorkbenchFlagGate';
import { WorkbenchApprovalCard } from './WorkbenchApprovalCard';
import {
  subscribeAgentTask,
  cancelAgentTask,
  fetchAgentTaskMeta,
  sendAgentTaskMessage,
  followupAgentTask,
  type ToolCallEvent,
  type ToolResultEvent,
  type ToolOutputEvent,
} from '@/components/copilot/copilotClient';
// UI-431 P3 — 子智能体面板呈现同构：弃自绘简化时间线，折事件（与主窗
// conversationRunStore 同源的 merge 折叠器）→ 段模型 → ConversationTimeline，
// 主/子两级同一套 Qoder 语言（过渡叙述 + 合并簇 + 统一单行 + 点击展开）。
import { ConversationTimeline } from '@/components/copilot/ConversationTimeline';
import { buildConversationSegments } from '@/components/copilot/conversationSegments';
import {
  mergeToolCallActivity,
  mergeToolOutputActivity,
  mergeToolResultActivity,
  type ToolActivityItem,
} from '@/components/copilot/toolActivity';
import { resolveAgentCategory } from '@/lib/agentCategories';
import { Icon } from '@/components/icons/Icon';
// BLOCK-249（Q4a）— 团队 roster + 暂停/恢复/整体停止
import { AgentTeamRoster } from '@/components/workspace-panels/AgentTeamRoster';
import {
  fetchAgentTeam,
  pauseAgentTask,
  resumeAgentTask,
  stopAgentTeam,
  type AgentTeamStopReceipt,
  type AgentTeamView,
} from '@/lib/agentTeamClient';
import styles from '@/pages/window/command-center.module.css';
import shellStyles from '@/components/window/window-shell.module.css';

const MAX_SUMMARY_CHARS = 8000;
const MAX_REASONING_CHARS = 6144;

type RunState = 'running' | 'done' | 'failed' | 'cancelled';

const STATE_LABEL: Record<RunState, string> = {
  running: '运行中',
  done: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

function runStateFromStatus(status: string | null | undefined): RunState {
  if (status === 'completed' || status === 'done') return 'done';
  if (status === 'failed') return 'failed';
  if (status === 'cancelled') return 'cancelled';
  return 'running';
}

export function AgentRunPanel({
  runId,
  onSpawnedAgent,
  workbenchEnabled = false,
  active = true,
}: {
  runId: string;
  /** 续派成功后回调（宿主切换面板到新 agent；不再弹独立窗）。 */
  onSpawnedAgent?: (agentId: string) => void;
  /** item88 第二波总闸：开发态由宿主按 workbench flag 传入；默认 off 保持 v1.0 渲染。 */
  workbenchEnabled?: boolean;
  /** item 99 / Wave 0C — 隐藏 tab（active=false）暂停团队快照轮询。 */
  active?: boolean;
}): React.ReactElement {
  const [runState, setRunState] = useState<RunState>('running');
  const [taskText, setTaskText] = useState('');
  const [conversationTitle, setConversationTitle] = useState('');
  // BLOCK-93 P2 — 显式 spawn role（meta 拉取；未指定=空 → 文本推断兜底）
  const [taskRole, setTaskRole] = useState('');
  const [statusLine, setStatusLine] = useState('事件流连接中…');
  // UI-431 P3 — 同构呈现数据面：活动折叠 + 逐轮思考 + 阶段进度（与主窗同源折叠器）
  const [activities, setActivities] = useState<ToolActivityItem[]>([]);
  const [reasoningByIteration, setReasoningByIteration] = useState<Record<number, string>>({});
  const [progressUpdates, setProgressUpdates] = useState<Array<{ iteration: number; content: string }>>([]);
  const iterRef = useRef(1);
  const [summary, setSummary] = useState('');
  const [errorText, setErrorText] = useState('');
  const [streamError, setStreamError] = useState('');
  const [actionNote, setActionNote] = useState('');
  const [actionError, setActionError] = useState('');
  const [interruptArmed, setInterruptArmed] = useState(false);
  // UI-404 — 分区折叠：运行中默认展开（时间线/中断是实时价值），终态默认收起（回看场景主展示需求+终态摘要）；
  // 用户点击后 override 记忆本次挂载内的选择。
  const [actionsOpenOverride, setActionsOpenOverride] = useState<boolean | null>(null);
  const [timelineOpenOverride, setTimelineOpenOverride] = useState<boolean | null>(null);
  const [messageDraft, setMessageDraft] = useState('');
  const [messageSending, setMessageSending] = useState(false);
  const [followupDraft, setFollowupDraft] = useState('');
  const [followupSending, setFollowupSending] = useState(false);

  // 订阅参数经 ref 稳定（避免 effect 重入导致重复订阅）；累积器走 ref，
  // 渲染状态节流提交。
  const summaryRef = useRef('');
  const summaryFlushTimer = useRef<number | null>(null);

  // meta 拉取——task 描述 + 权威初始状态
  useEffect(() => {
    if (!runId) return;
    let alive = true;
    void fetchAgentTaskMeta(runId)
      .then((meta) => {
        if (!alive) return;
        setTaskText(String(meta.taskText || ''));
        setConversationTitle(String((meta as { conversationTitle?: string }).conversationTitle || ''));
        setTaskRole(String((meta as { role?: string }).role || ''));
        setRunState(runStateFromStatus(meta.status));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [runId]);

  // 两步中断的武装态 3s 自动解除
  useEffect(() => {
    if (!interruptArmed) return;
    const timer = window.setTimeout(() => setInterruptArmed(false), 3000);
    return () => window.clearTimeout(timer);
  }, [interruptArmed]);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    const flushSummary = () => {
      if (summaryFlushTimer.current != null) return;
      summaryFlushTimer.current = window.setTimeout(() => {
        summaryFlushTimer.current = null;
        setSummary(summaryRef.current.slice(0, MAX_SUMMARY_CHARS));
      }, 200);
    };

    subscribeAgentTask(runId, {
      messages: [],
      onIter: (iteration: number) => {
        if (cancelled) return;
        iterRef.current = Math.max(1, iteration);
      },
      onReasoning: (delta: string) => {
        if (cancelled || !delta) return;
        const key = iterRef.current;
        setReasoningByIteration((prev) => {
          const merged = (prev[key] || '') + delta;
          return {
            ...prev,
            [key]: merged.length > MAX_REASONING_CHARS
              ? merged.slice(0, MAX_REASONING_CHARS) + '\n…（思考段已截断）'
              : merged,
          };
        });
      },
      onDelta: (delta: string) => {
        if (cancelled || !delta) return;
        summaryRef.current += delta;
        flushSummary();
      },
      onAgentStatus: (info: { phase: string; message: string }) => {
        if (cancelled) return;
        setStatusLine(info.message || info.phase || statusLine);
      },
      onAgentProgress: (info: { iteration: number; content: string }) => {
        if (cancelled) return;
        setProgressUpdates((prev) => (
          prev.some((u) => u.iteration === info.iteration && u.content === info.content)
            ? prev
            : [...prev, { iteration: info.iteration, content: info.content }].slice(-50)
        ));
        setStatusLine(info.content.slice(0, 160));
      },
      onToolCall: (event: ToolCallEvent) => {
        if (cancelled) return;
        setActivities((prev) => mergeToolCallActivity(prev, event));
      },
      onToolOutput: (event: ToolOutputEvent) => {
        if (cancelled) return;
        setActivities((prev) => mergeToolOutputActivity(prev, event));
      },
      onToolResult: (event: ToolResultEvent) => {
        if (cancelled) return;
        setActivities((prev) => mergeToolResultActivity(prev, event));
      },
      onDone: () => {
        if (cancelled) return;
        setRunState('done');
        setStatusLine('任务完成');
      },
      onError: (err: Error) => {
        if (cancelled) return;
        setRunState('failed');
        setErrorText(err.message || '任务失败');
      },
    }).catch((e: unknown) => {
      if (cancelled) return;
      // 终态已由 onDone/onError 表达；此处仅覆盖流本身断开等异常
      setStreamError(e instanceof Error ? e.message : '事件流连接失败');
    });

    return () => {
      cancelled = true;
      if (summaryFlushTimer.current != null) {
        window.clearTimeout(summaryFlushTimer.current);
        setSummary(summaryRef.current.slice(0, MAX_SUMMARY_CHARS));
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  // BLOCK-249（Q4a）— 团队 roster：服务端投影为唯一真相。
  // 状态按 runId 归属：换成员时旧结果自然失效（派生为空），不在 effect 里同步 setState。
  const [teamState, setTeamState] = useState<{
    runId: string;
    view: AgentTeamView | null;
    receipt: AgentTeamStopReceipt | null;
  }>({ runId: '', view: null, receipt: null });
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamError, setTeamError] = useState('');
  const team = teamState.runId === runId ? teamState.view : null;
  const teamReceipt = teamState.runId === runId ? teamState.receipt : null;

  const refreshTeam = useCallback(async () => {
    if (!runId) return;
    try {
      const view = await fetchAgentTeam(runId);
      setTeamState((prev) => ({ ...prev, runId, view }));
      setTeamError('');
    } catch (error) {
      setTeamError(error instanceof Error ? error.message : 'team_failed');
    }
  }, [runId]);

  useEffect(() => {
    // 延后一拍（异步拉取）：不在 effect 同步体里直接 setState（react-hooks/set-state-in-effect）。
    const timer = window.setTimeout(() => { void refreshTeam(); }, 0);
    return () => window.clearTimeout(timer);
  }, [runId, refreshTeam]);

  // 只在"还有成员在跑"时轮询：终态团队不再制造无谓重渲染（长回合后渲染器本就紧张）。
  useEffect(() => {
    if (!active || !runId || !team || team.counts.running === 0) return undefined;
    const timer = window.setInterval(() => { void refreshTeam(); }, 2500);
    return () => window.clearInterval(timer);
  }, [active, runId, team, refreshTeam]);

  const handleTeamSelect = useCallback((agentId: string) => {
    onSpawnedAgent?.(agentId);
  }, [onSpawnedAgent]);

  const handleTeamPause = useCallback(async (agentId: string) => {
    setTeamBusy(true);
    setTeamError('');
    try {
      await pauseAgentTask(agentId);
      await refreshTeam();
    } catch (error) {
      setTeamError(error instanceof Error ? `暂停失败：${error.message}` : '暂停失败');
    } finally {
      setTeamBusy(false);
    }
  }, [refreshTeam]);

  const handleTeamResume = useCallback(async (agentId: string) => {
    setTeamBusy(true);
    setTeamError('');
    try {
      await resumeAgentTask(agentId);
      await refreshTeam();
    } catch (error) {
      setTeamError(error instanceof Error ? `恢复失败：${error.message}` : '恢复失败');
    } finally {
      setTeamBusy(false);
    }
  }, [refreshTeam]);

  const handleTeamStop = useCallback(async (leaderId: string) => {
    setTeamBusy(true);
    setTeamError('');
    try {
      const receipt = await stopAgentTeam(leaderId);
      setTeamState((prev) => ({ ...prev, runId: leaderId, receipt }));
      await refreshTeam();
    } catch (error) {
      setTeamError(error instanceof Error ? `停止团队失败：${error.message}` : '停止团队失败');
    } finally {
      setTeamBusy(false);
    }
  }, [refreshTeam]);

  const handleInterrupt = useCallback(async () => {    if (!runId || !interruptArmed) return;
    setActionError('');
    setActionNote('');
    setInterruptArmed(false);
    try {
      await cancelAgentTask(runId);
      setActionNote('中断请求已发出：子 agent 将在下一个取消检查点让出（级联覆盖其派生链）。');
      setRunState('cancelled');
      setStatusLine('已请求中断');
    } catch (e) {
      setActionError(e instanceof Error ? e.message : '中断失败');
    }
  }, [runId, interruptArmed]);

  const handleSendMessage = useCallback(async () => {
    const text = messageDraft.trim();
    if (!runId || !text || messageSending) return;
    setMessageSending(true);
    setActionError('');
    setActionNote('');
    try {
      const result = await sendAgentTaskMessage(runId, text);
      setActionNote(result.note);
      setMessageDraft('');
    } catch (e) {
      setActionError(e instanceof Error ? e.message : '留言失败');
    } finally {
      setMessageSending(false);
    }
  }, [runId, messageDraft, messageSending]);

  const handleFollowup = useCallback(async () => {
    const text = followupDraft.trim();
    if (!runId || !text || followupSending) return;
    setFollowupSending(true);
    setActionError('');
    setActionNote('');
    try {
      const result = await followupAgentTask(runId, text);
      setActionNote(`已续派为新子 agent ${result.agentId.slice(0, 8)}（沿用父链/模型/权限），右栏已切换到新任务。`);
      setFollowupDraft('');
      onSpawnedAgent?.(result.agentId);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : '续派失败');
    } finally {
      setFollowupSending(false);
    }
  }, [runId, followupDraft, followupSending, onSpawnedAgent]);

  // UI-431 P3 — 同构段模型：事件折叠出的活动/思考/进度 → 主窗同一套时间线投影
  const segments = useMemo(
    () => buildConversationSegments({
      toolActivities: activities,
      reasoningByIteration,
      progressUpdates,
    }),
    [activities, reasoningByIteration, progressUpdates]
  );

  // UI-404 — 折叠派生：override ?? (运行中展开 / 终态收起)
  const running = runState === 'running';
  const actionsOpen = actionsOpenOverride ?? running;
  const timelineOpen = timelineOpenOverride ?? running;
  const failedCalls = activities.filter((t) => t.status === 'error' || t.status === 'denied').length;

  return (
    <div className={styles.agentBody}>
      <div className={styles.agentStatusRow}>
        {/* UI-387 — 面板头带职能图标（类别推断）+ 任务描述 */}
        <span className={shellStyles.statusChip} data-status="done" title={`职能：${resolveAgentCategory(taskRole, taskText).label}`}>
          <span aria-hidden="true">{resolveAgentCategory(taskRole, taskText).emoji}</span>
        </span>
        <span className={styles.agentTaskTextFull} title={taskText}>
          {taskText ? taskText.replace(/\s+/g, ' ').trim() : `Agent ${runId.slice(0, 8)}`}
        </span>
        <span className={shellStyles.statusChip} data-status={runState === 'running' ? 'running' : runState === 'failed' ? 'failed' : 'done'}>
          {STATE_LABEL[runState]}
        </span>
        <span className={styles.agentStatusLine}>{statusLine}</span>
        {(conversationTitle || taskText) && (
          <span className={styles.agentParentLine} data-testid="agent-parent-conversation">
            父会话：{conversationTitle || '（未命名会话）'}
          </span>
        )}
      </div>
      <WorkbenchFlagGate enabled={workbenchEnabled}>
        <WorkbenchApprovalCard taskId={runId} title="子任务审批请求" onDecide={() => undefined} />
      </WorkbenchFlagGate>
      {streamError && <div className={styles.loadError} role="alert">事件流断开：{streamError}</div>}
      {errorText && <div className={styles.loadError} role="alert">{errorText}</div>}
      {actionNote && <div className={styles.drillNote} role="status">{actionNote}</div>}
      {actionError && <div className={styles.loadError} role="alert">{actionError}</div>}
      {teamError && <div className={styles.loadError} role="alert">团队状态：{teamError}</div>}
      <AgentTeamRoster
        team={team}
        currentAgentId={runId}
        busy={teamBusy}
        receipt={teamReceipt}
        onSelectAgent={handleTeamSelect}
        onPause={(agentId) => { void handleTeamPause(agentId); }}
        onResume={(agentId) => { void handleTeamResume(agentId); }}
        onStopTeam={(leaderId) => { void handleTeamStop(leaderId); }}
      />

      {/* BLOCK-65 P1-a — 交互区（UI-404：终态默认收起，运行中默认展开；点击标题切换） */}
      <section className={styles.agentSection} data-testid="agent-run-actions">
        <button
          type="button"
          className={styles.agentSectionToggle}
          aria-expanded={actionsOpen}
          onClick={() => setActionsOpenOverride(!actionsOpen)}
        >
          <Icon name={actionsOpen ? 'chevron-down' : 'chevron-right'} size={12} />
          <h3 className={styles.agentSectionTitle}>操作</h3>
        </button>
        {actionsOpen && (
          <>
            <div className={styles.actionBar}>
              {runState === 'running' && (
                interruptArmed ? (
                  <button
                    type="button"
                    className={styles.cancelArmBtn}
                    onClick={() => void handleInterrupt()}
                    title="再次点击确认中断（3 秒后自动还原）；级联覆盖该 agent 派生链"
                  >
                    确认中断？
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.actionBtn}
                    onClick={() => setInterruptArmed(true)}
                  >
                    中断
                  </button>
                )
              )}
            </div>
            {runState === 'running' && (
              <div className={styles.composer}>
                <textarea
                  className={styles.composerInput}
                  value={messageDraft}
                  onChange={(e) => setMessageDraft(e.target.value)}
                  placeholder="给这个 agent 留言（队列语义：运行中不即时注入，将在「继续派」续派时作为上下文注入）"
                  rows={2}
                />
                <button
                  type="button"
                  className={styles.actionBtn}
                  disabled={!messageDraft.trim() || messageSending}
                  onClick={() => void handleSendMessage()}
                >
                  {messageSending ? '入队中…' : '留言'}
                </button>
              </div>
            )}
            {(runState === 'done' || runState === 'failed' || runState === 'cancelled') && (
              <div className={styles.composer}>
                <textarea
                  className={styles.composerInput}
                  value={followupDraft}
                  onChange={(e) => setFollowupDraft(e.target.value)}
                  placeholder="追加新任务（基于前情续派：沿用父链 / 模型 / 权限，成功后右栏切换到新任务）"
                  rows={2}
                />
                <button
                  type="button"
                  className={styles.actionBtn}
                  disabled={!followupDraft.trim() || followupSending}
                  onClick={() => void handleFollowup()}
                >
                  {followupSending ? '续派中…' : '继续派'}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <section className={styles.agentSection}>
        <button
          type="button"
          className={styles.agentSectionToggle}
          aria-expanded={timelineOpen}
          onClick={() => setTimelineOpenOverride(!timelineOpen)}
        >
          <Icon name={timelineOpen ? 'chevron-down' : 'chevron-right'} size={12} />
          <h3 className={styles.agentSectionTitle} data-testid="agent-timeline-title">
            实时工作流（工具调用时间线）· {activities.length} 次调用
            {failedCalls > 0 ? ` · ${failedCalls} 异常` : ''}
          </h3>
        </button>
        {timelineOpen && (
          segments.length === 0 ? (
            <div className={styles.empty}>暂无工具调用记录。</div>
          ) : (
            <ConversationTimeline
              segments={segments}
              renderProgress={(segment) => (
                <div className="sc-timeline-transition-text">{segment.content}</div>
              )}
            />
          )
        )}
      </section>
      <section className={styles.agentSection}>
        <h3 className={styles.agentSectionTitle}>终态摘要（与父会话同源）</h3>
        {summary ? (
          <pre className={styles.agentSummary}>{summary}</pre>
        ) : (
          <div className={styles.empty}>{runState === 'running' ? '等待模型输出…' : '该任务没有文本输出。'}</div>
        )}
      </section>
    </div>
  );
}
