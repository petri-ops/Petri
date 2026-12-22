import React, { useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import type { ToolJob } from '@/lib/project-types';
import { resolveAgentCategory } from '@/lib/agentCategories';
import { WorkspaceTodoSection } from './WorkspaceTodoSection';
import { WorkspaceCitationsSection } from './WorkspaceCitationsSection';
import styles from '@/pages/project-workspace.module.css';
import { useRuntimeResourceSnapshot } from '@/hooks/useRuntimeResourceSnapshot';
import { deriveLoopDisplay, loopDecisionLabel } from '@/lib/loop-client';
import type { AgentTaskOverviewItem } from '@/components/copilot/copilotClient';
import { formatDate } from '@/lib/format';
import { projectExecutionAxis } from '@/lib/statusProjection';
import {
  openAgentWindow,
  useSummaryHeartbeat,
  useProjectAgentOverview,
  useProjectUsage,
  useProjectStorage,
  useProjectNoticeUnread,
  useConversationAttention,
  markNoticesSeen,
  useTerminalSessions,
  jobLocationLabel,
  emptyTaskHint,
  modalityLabel,
  agentTaskStatusLabel,
  headText,
  formatBytes,
  formatObservedAt,
  RuntimeStatusChip,
  workflowStageLabel,
  workflowStatusLabel,
} from './useWorkspaceSummary';
export { tickBucket } from './useWorkspaceSummary';
import type { WorkspaceSummaryCardProps } from './workspaceSummaryTypes';
export type { WorkspaceSummaryCardProps } from './workspaceSummaryTypes';


/**
 * Pinned summary card overlaid on the chat / scheduled session frame.
 * Collapsed by default (`open=false`) — caller toggles via `open`.
 *
 * `visibility` controls how much chrome the card shows:
 *   - 'hidden'  → returns null (caller should also not mount it)
 *   - 'compact' → narrower styles
 *   - 'expanded'→ full layout
 *
 * BLOCK-78（项目运行时投影）：定位收敛为「项目 + 当前会话的运行俯瞰」。
 * 新增节一律遵守「无内容不渲染」纪律；会话/数据集/项目信息仅在 expanded
 * 档渲染（compact 三档降级，见 plan §6）。执行侧标注按 project.workspaceKind
 * 路由（ssh → 远程@host，local 带 execution_target_id → 远程执行，否则本机）。
 */
export const WorkspaceSummaryCard = React.memo(function WorkspaceSummaryCard({
  open,
  visibility,
  width,
  projectName,
  project,
  activeJob,
  workflow,
  recentJobs,
  liveJobsPreview,
  jobStats,
  backendStatus,
  loop,
  loopSummary,
  todoList,
  citations,
  conversations,
  activeConversation,
  datasets,
  onOpenScheduled,
  onSelectJob,
}: WorkspaceSummaryCardProps): React.ReactElement | null {
  const { snapshot: resources, error: resourceError } = useRuntimeResourceSnapshot(project?.id ?? null);
  const cardVisible = open && visibility !== 'hidden';
  const pollTick = useSummaryHeartbeat(cardVisible); // BLOCK-161 W4-1：六路轮询共享单节拍
  const agentRows = useProjectAgentOverview(project?.id ?? null, cardVisible, pollTick);
  const terminalSessions = useTerminalSessions(cardVisible, pollTick);
  const attention = useConversationAttention(activeConversation?.id ?? null, project?.id ?? null, cardVisible, pollTick);
  const projectUsage = useProjectUsage(project?.id ?? null, cardVisible, pollTick);
  const projectStorage = useProjectStorage(project?.id ?? null, cardVisible, pollTick);
  const [noticeRefreshKey, setNoticeRefreshKey] = useState(0);
  const noticeUnread = useProjectNoticeUnread(project?.id ?? null, cardVisible, noticeRefreshKey, pollTick);
  if (visibility === 'hidden') return null;

  // HLE-C4R: derive an honest loop display. Completion/blocked come only from
  // the backend loop truth — never inferred here — and blocked/failed/cancelled
  // never render as a green completion.
  const loopDisplay = loop ? deriveLoopDisplay(loop, loop.phase === 'started' || loop.phase === 'resumed' || loop.phase === 'running') : null;

  const currentJob = activeJob || liveJobsPreview[0] || null;
  const currentJobStatus: ToolJob['status'] = workflow?.jobStatus === 'completed'
    ? 'done'
    : workflow?.jobStatus === 'failed'
      ? 'failed'
      : workflow?.jobStatus === 'cancelled'
        ? 'cancelled'
        : workflow?.jobStatus === 'running'
          ? 'running'
          : workflow?.jobStatus === 'pending' || workflow?.jobStatus === 'queued'
            ? 'pending'
            : currentJob?.status || 'pending';
  const runningCount = jobStats.running + jobStats.pending;
  const totalCount = runningCount + jobStats.done + jobStats.failed;
  const historyJobs = (recentJobs.length > 0 ? recentJobs : liveJobsPreview).slice(0, workflow ? 2 : 3);
  const additionalLiveJobs = liveJobsPreview
    .filter((job) => job.id !== currentJob?.id)
    .slice(0, 2);
  const execution = projectExecutionAxis(currentJobStatus);
  const statusLabel = currentJob ? execution?.label || '状态未识别' : '空闲';

  // BLOCK-78 P1 — 失败任务强调：jobStats.failed 是全量计数，最近失败 job 供直达。
  const firstFailedJob = recentJobs.find((job) => job.status === 'failed')
    || liveJobsPreview.find((job) => job.status === 'failed')
    || null;
  // BLOCK-78 P1 — 项目基线预警：blocked / 需迁移 / 执行停用高于「空闲」呈现，
  // 否则执行不了的项目显示「空闲」是误导。
  const baseline = project?.g0Baseline ?? null;
  const baselineBlocked = !!baseline
    && (baseline.compatibilityStatus === 'blocked' || baseline.executionAllowed === false);
  const baselineMigration = baseline?.compatibilityStatus === 'migration_required';
  // BLOCK-78 P1.5：ssh 项目运行环境诚实化——资源快照/R-Py 芯片均为本机真值，
  // 对远程项目一律降级为「指挥席本机」标注，不冒充远程执行机环境。
  const isSshProject = project?.workspaceKind === 'ssh';
  const sshHostName = project?.sshHost || 'SSH';
  // BLOCK-78 P2-①：远程快照 live = 后端已按 projectId 路由到节点真值。
  const remoteLive = resources?.source === 'remote';
  // BLOCK-78 P1 — 执行位置标注按 workspaceKind 路由真值源（plan §5 P1④）。
  const runningAgentCount = agentRows.filter((t) => t.status === 'running').length;
  const failedAgentRows = agentRows.filter((t) => t.status === 'failed');
  const datasetTotalBytes = datasets.reduce((sum, item) => sum + (Number(item.size) || 0), 0);

  if (!open) return null;

  return (
    <aside
      className={`${styles.workspacePinnedSummary} ${
        visibility === 'compact' || visibility === 'float' ? styles.workspacePinnedSummaryCompactMode : ''
      }`}
      style={width ? { width: `${width}px` } : undefined}
      aria-label="项目运行摘要"
    >
      <div className={styles.workspacePinnedSummaryTopBar}>
        <div className={styles.workspacePinnedSummaryTopBarLeft}>
          <div className={styles.workspacePinnedSummaryHeaderText}>
            <div className={styles.workspacePinnedSummaryEyebrow}>项目摘要</div>
            <div className={styles.workspacePinnedSummaryTitleRow}>
              <div className={styles.workspacePinnedSummaryTitle}>{projectName}</div>
              <span
                className={styles.workspacePinnedSummaryStatus}
                data-status={currentJob ? currentJobStatus : 'idle'}
                data-execution-status={currentJob ? execution?.status || 'unknown' : 'idle'}
                title={execution?.detail}
              >
                <span />
                {statusLabel}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className={styles.workspacePinnedSummaryBody}>
        {(baselineBlocked || baselineMigration) && (
          <div
            className={styles.workspaceLoopRecovery}
            role="alert"
            aria-label="项目基线预警"
          >
            <Icon name="flag" size={12} />
            {baselineBlocked
              ? `项目基线受阻：${baseline?.compatibilityReason || '执行已停用'}`
              : '项目基线需要迁移：执行前请先完成基线迁移'}
          </div>
        )}

        {(jobStats.failed > 0
          || failedAgentRows.length > 0
          || attention.pendingPlans > 0
          || attention.abnormalProcesses > 0
          || noticeUnread > 0) && (
          <section className={styles.workspacePinnedSummarySection} aria-label="需要关注">
            <div className={styles.workspacePinnedSummarySectionHeading}>
              <div className={styles.workspacePinnedSummarySectionTitle}>需要关注</div>
              {noticeUnread > 0 && (
                <button
                  type="button"
                  className={styles.workspacePinnedSummaryQueueLabel}
                  data-testid="notices-unread-badge"
                  title="跨会话持久通知：点击全部标记已读"
                  onClick={() => { void markNoticesSeen(project?.id ?? null); setNoticeRefreshKey((k) => k + 1); }}
                >
                  {noticeUnread} 条未读
                </button>
              )}
            </div>
            {attention.pendingPlans > 0 && (
              <div
                className={styles.workspacePinnedSummaryTaskRow}
                title="在会话输入区上方批准或驳回"
              >
                <span className={styles.workspacePinnedSummaryActivityIcon} data-status="running">
                  <Icon name="list-details" size={13} />
                </span>
                <span className={styles.workspacePinnedSummaryActivityText}>
                  <strong>{attention.pendingPlans} 项计划待确认</strong>
                  <small>在会话输入区上方处理</small>
                </span>
              </div>
            )}
            {attention.abnormalProcesses > 0 && (
              <div
                className={styles.workspacePinnedSummaryTaskRow}
                data-status="failed"
                title="在会话的后台进程浮窗查看"
              >
                <span className={styles.workspacePinnedSummaryActivityIcon} data-status="failed">
                  <Icon name="alert-triangle" size={13} />
                </span>
                <span className={styles.workspacePinnedSummaryActivityText}>
                  <strong>{attention.abnormalProcesses} 个后台进程异常退出</strong>
                  <small>在会话的后台进程浮窗查看</small>
                </span>
              </div>
            )}
            {jobStats.failed > 0 && (
              <button
                type="button"
                className={styles.workspacePinnedSummaryTaskRow}
                data-status="failed"
                onClick={() => (firstFailedJob ? onSelectJob(firstFailedJob.id) : onOpenScheduled())}
              >
                <span className={styles.workspacePinnedSummaryActivityIcon} data-status="failed">
                  <Icon name="flag" size={13} />
                </span>
                <span className={styles.workspacePinnedSummaryActivityText}>
                  <strong>{jobStats.failed} 个失败任务</strong>
                  <small>
                    {firstFailedJob
                      ? `最近：${firstFailedJob.name || firstFailedJob.tool_id}`
                      : '点击查看全部分析记录'}
                  </small>
                </span>
                <Icon name="chevron-right" size={13} />
              </button>
            )}
            {failedAgentRows.length > 0 && (
              <button
                type="button"
                className={styles.workspacePinnedSummaryTaskRow}
                data-status="failed"
                onClick={() => openAgentWindow(failedAgentRows[0])}
              >
                <span className={styles.workspacePinnedSummaryActivityIcon} data-status="failed">
                  <Icon name="flag" size={13} />
                </span>
                <span className={styles.workspacePinnedSummaryActivityText}>
                  <strong>{failedAgentRows.length} 个失败智能体</strong>
                  <small>{headText(failedAgentRows[0].taskText, 40)}</small>
                </span>
                <Icon name="chevron-right" size={13} />
              </button>
            )}
          </section>
        )}

        <section className={styles.workspacePinnedSummaryOverview} aria-label="任务概览">
          <div className={styles.workspacePinnedSummarySectionHeading}>
            <div className={styles.workspacePinnedSummarySectionTitle}>任务</div>
            <span className={styles.workspacePinnedSummaryQueueLabel}>
              {runningCount > 0 ? `${runningCount} 项活动` : '无活动'}
            </span>
          </div>
          {currentJob ? (
            <button
              type="button"
              className={styles.workspacePinnedSummaryPrimaryCard}
              onClick={() => onSelectJob(currentJob.id)}
            >
              <span
                className={styles.workspacePinnedSummaryActivityIcon}
                data-status={currentJobStatus}
                data-execution-status={execution?.status || 'unknown'}
              >
                <Icon name={currentJobStatus === 'failed' ? 'flag' : 'terminal'} size={14} />
              </span>
              <span className={styles.workspacePinnedSummaryActivityText}>
                <strong>{currentJob.name || currentJob.tool_id}</strong>
                <small>
                  {statusLabel} · {jobLocationLabel(project, currentJob)} · {formatDate(currentJob.created_at)}
                </small>
              </span>
              <Icon name="chevron-right" size={13} />
            </button>
          ) : (
            <div className={styles.workspacePinnedSummaryPrimaryCard}>
              <span className={styles.workspacePinnedSummaryActivityIcon} data-status="done">
                <Icon name="check" size={14} />
              </span>
              <span className={styles.workspacePinnedSummaryActivityText}>
                <strong>暂无运行任务</strong>
                <small>{emptyTaskHint(datasets, conversations)}</small>
              </span>
            </div>
          )}

          {additionalLiveJobs.map((job) => (
            <button
              key={job.id}
              type="button"
              className={styles.workspacePinnedSummaryTaskRow}
              onClick={() => onSelectJob(job.id)}
            >
              <span className={styles.workspacePinnedSummaryActivityIcon} data-status={job.status}>
                <Icon name="terminal" size={13} />
              </span>
              <span className={styles.workspacePinnedSummaryActivityText}>
                <strong>{job.name || job.tool_id}</strong>
                <small>
                  {job.status === 'running' ? '后台运行中' : '等待执行'} · {jobLocationLabel(project, job)} · {formatDate(job.created_at)}
                </small>
              </span>
              <Icon name="chevron-right" size={13} />
            </button>
          ))}

          <div className={styles.workspacePinnedSummaryMetricGrid}>
            <button type="button" className={styles.workspacePinnedSummaryMetricCard} onClick={onOpenScheduled}>
              <span><Icon name="bar-chart" size={14} /> 分析记录</span>
              <strong>{totalCount}<small> 次</small></strong>
            </button>
            <div className={styles.workspacePinnedSummaryMetricCard}>
              <span><Icon name="terminal" size={14} /> 运行队列</span>
              <strong>{runningCount}<small> 项</small></strong>
            </div>
          </div>
        </section>

        {loop && loopDisplay && (
          <section className={styles.workspacePinnedSummarySection} aria-label="任务循环">
            <div className={styles.workspacePinnedSummarySectionHeading}>
              <div className={styles.workspacePinnedSummarySectionTitle}>任务循环</div>
              <span className={styles.workspaceLoopBadge} data-tone={loopDisplay.tone}>
                {loopDisplay.label}
              </span>
            </div>
            {loop.recoveryRequired && (
              <div className={styles.workspaceLoopRecovery}>
                <Icon name="flag" size={12} /> 任务在中断后需要恢复
              </div>
            )}
            {loop.latestConclusion && (
              <div className={styles.workspaceLoopConclusion}>{loop.latestConclusion}</div>
            )}
            {loopDisplay.attempts > 0 && (
              <div className={styles.workspaceLoopMeta}>
                {loopDisplay.attempts} 轮
                {loop.lastDecision ? ` · 最近决策：${loopDecisionLabel(loop.lastDecision)}` : ''}
              </div>
            )}
            {loopSummary && (
              <div className={styles.workspaceLoopMeta}>
                活动 {loopSummary.activeCount} · 后台 {loopSummary.backgroundCount}
                {' · '}Token {(loopSummary.usage.inputTokens + loopSummary.usage.outputTokens).toLocaleString()}
                {' · '}¥{Number(loopSummary.usage.estimatedCostCny || 0).toFixed(4)}
                {loopSummary.usage.costStatus === 'partial' ? '（部分估算）' : ''}
              </div>
            )}
          </section>
        )}


        {workflow && (
          <section className={styles.workspacePinnedSummarySection}>
            <div className={styles.workspacePinnedSummarySectionHeading}>
              <div className={styles.workspacePinnedSummarySectionTitle}>任务进度</div>
              <span className={styles.workspaceWorkflowStateLabel}>
                {workflow.resumeFrom ? workflowStageLabel(workflow.resumeFrom) : '已完成'}
              </span>
            </div>
            <div className={styles.workspaceWorkflowRail} aria-label="Harness 工作流进度">
              {workflow.stages.map((stage) => (
                <span
                  key={stage.id}
                  data-status={stage.status}
                  title={`${workflowStageLabel(stage.id)} · ${workflowStatusLabel(stage.status)}`}
                />
              ))}
            </div>
            {workflow.nextActions?.[0] && (
              <div className={styles.workspaceWorkflowNextAction}>
                {workflow.nextActions[0].label}
              </div>
            )}
          </section>
        )}

        {agentRows.length > 0 && (
          <section className={styles.workspacePinnedSummarySection} aria-label="智能体">
            <div className={styles.workspacePinnedSummarySectionHeading}>
              <div className={styles.workspacePinnedSummarySectionTitle}>智能体</div>
              <span className={styles.workspacePinnedSummaryQueueLabel}>
                {runningAgentCount > 0 ? `${runningAgentCount} 运行中 · ` : ''}{agentRows.length} 个
              </span>
            </div>
            {/* UI-386 — 项目历史智能体图标带（每任务一枚状态色图标，悬停见任务描述，
                点击进右栏「智能体」详情；超出 8 条折进 +N 计数） */}
            <div className={styles.workspacePinnedSummaryAgentStrip}>
              {(() => {
                // UI-387 — 彩色 emoji 无外框；运行状态靠位置表达：运行中组排最前
                //（与历史组之间细分隔线），其后按时间倒序；职能由 emoji 形状区分。
                const running = agentRows.filter((t) => t.status === 'running').slice(0, 8);
                const rest = agentRows.filter((t) => t.status !== 'running').slice(0, Math.max(0, 8 - running.length));
                const chip = (task: AgentTaskOverviewItem) => {
                  // BLOCK-93 P2 — 显式 spawn role 第一优先，文本推断兜底
                  const category = resolveAgentCategory(task.role, task.taskText);
                  // BLOCK-88 P2（D3）— 联邦委托任务：可见角标 + 悬停「来自工程师 X」
                  const fedTag = task.federatedFrom ? ` · 来自${task.federatedFrom}` : '';
                  return (
                    <button
                      key={task.taskId}
                      type="button"
                      className={`${styles.workspacePinnedSummaryAgentChip} ${task.federatedFrom ? styles.workspacePinnedSummaryAgentChipFed : ''}`}
                      data-category={category.key}
                      title={`${headText(task.taskText, 48)} · ${category.label} · ${agentTaskStatusLabel(task.status)}${fedTag}`}
                      aria-label={`智能体 ${headText(task.taskText, 36)}（${agentTaskStatusLabel(task.status)}${fedTag}）`}
                      onClick={() => openAgentWindow(task)}
                    >
                      <span className={styles.workspacePinnedSummaryAgentEmoji} aria-hidden="true">{category.emoji}</span>
                    </button>
                  );
                };
                const hasRunning = running.length > 0;
                const hasRest = rest.length > 0;
                return (
                  <>
                    {running.map(chip)}
                    {hasRunning && hasRest && <span className={styles.workspacePinnedSummaryAgentDivider} aria-hidden="true" />}
                    {rest.map(chip)}
                  </>
                );
              })()}
            </div>
          </section>
        )}

        {/* item25 — 资产总览类折叠为单一次级抽屉，默认收起；运行监控主层常显 */}
        <details className={styles.workspacePinnedSummarySection} aria-label="资产总览">
          <summary className={styles.workspacePinnedSummarySectionHeading}>
            <span className={styles.workspacePinnedSummarySectionTitle}>资产总览</span>
          </summary>
        {visibility === 'expanded' && (
          <section className={styles.workspacePinnedSummarySection} aria-label="项目信息">
            <div className={styles.workspacePinnedSummarySectionHeading}>
              <div className={styles.workspacePinnedSummarySectionTitle}>项目</div>
            </div>
            <div className={styles.workspacePinnedSummaryEnvironmentRow}>
              <span className={styles.workspacePinnedSummaryEnvironmentLabel}>
                <Icon name={project?.workspaceKind === 'ssh' ? 'globe' : 'folder'} size={14} /> 位置
              </span>
              <span className={styles.workspaceLoopMeta}>
                {project?.workspaceKind === 'ssh'
                  ? `SSH · ${project.sshHost || '远程'}`
                  : '本地工作区'}
                {project?.modality ? ` · ${modalityLabel(project.modality)}` : ''}
              </span>
            </div>
            <div className={styles.workspacePinnedSummaryEnvironmentRow}>
              <span className={styles.workspacePinnedSummaryEnvironmentLabel}>
                <Icon name="message-circle" size={14} /> 会话
              </span>
              <span className={styles.workspaceLoopMeta}>
                {activeConversation ? headText(activeConversation.title, 18) : '无活动会话'}
                {` · 共 ${conversations.length} 个`}
              </span>
            </div>
            <div className={styles.workspacePinnedSummaryEnvironmentRow}>
              <span className={styles.workspacePinnedSummaryEnvironmentLabel}>
                <Icon name="database" size={14} /> 数据集
              </span>
              <span className={styles.workspaceLoopMeta}>
                {datasets.length > 0
                  ? `${datasets.length} 个 · ${formatBytes(datasetTotalBytes)}`
                  : '暂无数据集'}
              </span>
            </div>
            {/* BLOCK-78 P2-③：结果库占用（done 作业数 + 产物字节；du/遍历
                60s TTL；stale 显观测时间；无产物不渲染）。 */}
            {projectStorage && (projectStorage.jobs > 0 || projectStorage.bytes > 0) && (
              <div className={styles.workspacePinnedSummaryEnvironmentRow}>
                <span className={styles.workspacePinnedSummaryEnvironmentLabel}>
                  <Icon name="database" size={14} /> 结果库
                </span>
                <span
                  className={styles.workspaceLoopMeta}
                  title="已完成分析的产物占用（限深统计，超限部分诚实省略）"
                >
                  {`${formatBytes(projectStorage.bytes)} · ${projectStorage.jobs} 作业${projectStorage.stale ? ` · 观测于 ${formatObservedAt(projectStorage.observedAt)}` : ''}`}
                </span>
              </div>
            )}
            {project?.updatedAt && (
              <div className={styles.workspacePinnedSummaryEnvironmentRow}>
                <span className={styles.workspacePinnedSummaryEnvironmentLabel}>
                  <Icon name="clock" size={14} /> 更新
                </span>
                <span className={styles.workspaceLoopMeta}>{formatDate(project.updatedAt)}</span>
              </div>
            )}
            {/* BLOCK-78 P2-②：项目级累计成本/Token（ai_usage conversation 归因
                项目口径；无调用不渲染，partial 估算诚实标注）。 */}
            {projectUsage && projectUsage.calls > 0 && (
              <div className={styles.workspacePinnedSummaryEnvironmentRow}>
                <span className={styles.workspacePinnedSummaryEnvironmentLabel}>
                  <Icon name="bar-chart" size={14} /> 成本
                </span>
                <span
                  className={styles.workspaceLoopMeta}
                  title="项目累计 AI 用量（会话归因项目口径；成本为已知价格表估算）"
                >
                  {`¥${Number(projectUsage.estimatedCostCny || 0).toFixed(4)} · ${(projectUsage.inputTokens + projectUsage.outputTokens).toLocaleString()} tok${projectUsage.costStatus === 'partial' ? '（部分估算）' : ''}`}
                </span>
              </div>
            )}
          </section>
        )}

        {historyJobs.length > 0 && (
          <section className={styles.workspacePinnedSummarySection}>
            <div className={styles.workspacePinnedSummarySectionHeading}>
              <div className={styles.workspacePinnedSummarySectionTitle}>最近分析</div>
              <button className="petri-btn petri-btn--ghost petri-btn--sm" type="button" onClick={onOpenScheduled}>查看全部</button>
            </div>
            <div className={styles.workspacePinnedSummaryHistory}>
              {historyJobs.map((job) => {
                const historyStatusLabel =
                  job.status === 'done'
                    ? '已完成'
                    : job.status === 'failed'
                      ? '失败'
                      : job.status === 'running'
                        ? '运行中'
                        : '等待中';
                return (
                  <button
                    key={job.id}
                    type="button"
                    className={styles.workspacePinnedSummaryHistoryItem}
                    onClick={() => onSelectJob(job.id)}
                  >
                    <span
                      className={styles.workspacePinnedSummaryActivityIcon}
                      data-status={job.status}
                    >
                      <Icon name={job.status === 'failed' ? 'flag' : 'terminal'} size={13} />
                    </span>
                    <span className={styles.workspacePinnedSummaryActivityText}>
                      <strong>{job.name || job.tool_id}</strong>
                      <small>{historyStatusLabel} · {formatDate(job.created_at)}</small>
                    </span>
                    <Icon name="chevron-right" size={13} />
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* BLOCK-97 — 任务清单节：agent todo_write 快照，位于任务循环与任务进度之间 */}
        {todoList && todoList.length > 0 && <WorkspaceTodoSection items={todoList} />}

        {/* BLOCK-94 — 知识溯源节：本轮自动召回注入的知识块，位于任务清单之后 */}
        {citations && citations.length > 0 && <WorkspaceCitationsSection citations={citations} />}

        <section className={styles.workspacePinnedSummaryEnvironment} aria-label="运行环境">
          <div className={styles.workspacePinnedSummarySectionHeading}>
            <div className={styles.workspacePinnedSummarySectionTitle}>运行环境</div>
          </div>
          <div className={styles.workspacePinnedSummaryEnvironmentCard}>
            {isSshProject ? (
              <div className={styles.workspacePinnedSummaryEnvironmentRow}>
                <span className={styles.workspacePinnedSummaryEnvironmentLabel}>
                  <Icon name="cpu" size={15} /> 计算后端
                </span>
                <span className={styles.workspaceLoopMeta}>
                  远程执行 · {sshHostName}
                </span>
              </div>
            ) : (
              <div className={styles.workspacePinnedSummaryEnvironmentRow}>
                <span className={styles.workspacePinnedSummaryEnvironmentLabel}>
                  <Icon name="cpu" size={15} /> 计算后端
                </span>
                <span className={styles.workspacePinnedSummaryRuntimes} aria-label="后端运行状态">
                  {/* rRuntime/pyRuntime 可为 null（backend:status 查询失败 = 未知）；
                      状态芯片只做展示，未知按"未就绪"处理，用 === true 归一化。 */}
                  <RuntimeStatusChip
                    label="R"
                    runtimeReady={backendStatus.rRuntime === true}
                    serverUp={backendStatus.rServerUp}
                    downReason={backendStatus.downReason}
                  />
                  <RuntimeStatusChip
                    label="Py"
                    runtimeReady={backendStatus.pyRuntime === true}
                  />
                </span>
              </div>
            )}
            {terminalSessions.length > 0 && (
              <div className={styles.workspacePinnedSummaryEnvironmentRow}>
                <span className={styles.workspacePinnedSummaryEnvironmentLabel}>
                  <Icon name="terminal" size={15} /> 终端
                </span>
                <span className={styles.workspaceLoopMeta} aria-label="终端会话">
                  {terminalSessions.length} 个会话运行中
                </span>
              </div>
            )}
            {/* BLOCK-78 P2-①：资源行按快照 source 驱动——remote（mux 探测远程
                节点真值）显示「资源 · {host}」；ssh 项目探测不可得时诚实降级
                「指挥席本机」（P1.5 语义，仅剩过渡兜底）；local 项目原样。 */}
            <div
              className={styles.workspacePinnedSummaryEnvironmentRow}
              data-state={resources?.state || 'unknown'}
              title={isSshProject && !remoteLive ? '资源读数来自指挥席本机；远程快照暂不可达' : undefined}
            >
              <span className={styles.workspaceResourceSummaryState}>
                <i />
                {remoteLive
                  ? `资源 · ${resources?.host || sshHostName}`
                  : isSshProject
                    ? (resourceError ? `资源 · ${sshHostName}` : '资源 · 指挥席本机')
                    : resources
                      ? resources.state === 'ready' ? '资源正常' : resources.state === 'warning' ? '资源需注意' : '资源不足'
                      : resourceError ? '资源不可用' : '资源检查中'}
              </span>
              {remoteLive ? (
                <span className={styles.workspacePinnedSummaryResourceFacts}>
                  {`内存 ${formatBytes(resources?.memory.availableBytes ?? null)} · 磁盘 ${formatBytes(resources?.disk.availableBytes ?? null)} · ${resources?.cpu.logicalCores ?? '?'} 核${resources?.stale ? ` · 观测于 ${formatObservedAt(resources.observedAt)}` : ''}`}
                </span>
              ) : isSshProject ? (
                <span className={styles.workspacePinnedSummaryResourceFacts}>
                  {resources
                    ? `内存 ${formatBytes(resources.memory.availableBytes)} · 磁盘 ${formatBytes(resources.disk.availableBytes)} · ${resources.cpu.logicalCores} 核（指挥席读数，非 ${sshHostName}）`
                    : `${sshHostName} 远程资源快照待接入`}
                </span>
              ) : (
                resources && (
                  <span className={styles.workspacePinnedSummaryResourceFacts}>
                    内存 {formatBytes(resources.memory.availableBytes)} · 磁盘 {formatBytes(resources.disk.availableBytes)} · {resources.cpu.logicalCores} 核
                  </span>
                )
              )}
            </div>
          </div>
        </section>
        </details>
      </div>
    </aside>
  );
}); // BLOCK-161 W4-1：React.memo——父级重渲（流式 tick 等）时 props 不变即整卡 bail-out

