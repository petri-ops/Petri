import { useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import { EXEC_TOOL_NAMES, formatToolDuration, groupToolActivities, type ToolActivityItem } from './toolActivity';
import { reasoningPreview } from './conversationSegments';
import { ChatArtifactCard } from './ChatArtifactCard';
import { ChatArtifactGridCard } from './ChatArtifactGridCard';
import { groupGeneratedActivities } from '@/lib/generatedArtifactGroups';
import { ToolRowBoundary } from './TimelineBoundaries';
import { McpAppCard } from './gen-ui/McpAppCard';
import { ActivityRow, QoderRow, ReasoningRow, TerminalRow } from './tool-activity/rows';
import { RUNNING_STATUSES, useRunningElapsed } from './tool-activity/shared';
export { RowCopyButton } from './tool-activity/shared';

export function ToolActivityList({
  activities,
  processingDurationMs,
  reasoningByIteration,
  collapseWhenSettled = false,
  showRunningStopwatch = false,
  forceOpen = false,
  projectId,
}: {
  activities: ToolActivityItem[];
  projectId?: string | null;
  processingDurationMs?: number;
  /** UI-272 — 按迭代聚合的模型思考段，展开时展示每次工具调用前的衔接思路。 */
  reasoningByIteration?: Record<number, string>;
  /**
   * UI-437 v2（ZCode 纯流水，用户裁决「按照流水线走下去就好 总结的味道少一点」）：
   * 无簇头摘要——运行中=「工作中 · 已运行 Ns」头部 + 最新一条事件单行；
   * 完成=全部事件单行常驻（一行一事件，静音可扫读），失败以 error 行可见。
   * 默认 false = legacy 摘要条 + 手风琴（既有调用方契约零变化）。
   */
  collapseWhenSettled?: boolean;
  /** BLOCK-107 P2c — 运行中「已运行 Ns」秒表（时间线的「工作中」头部启用）。 */
  showRunningStopwatch?: boolean;
  /**
   * UI-437 v4 — 运行级展开托管：由 ConversationTimeline 的运行摘要行统管折叠，
   * 本簇无簇头、行常驻（点开运行摘要后才是每轮思考和执行的细节）。
   */
  forceOpen?: boolean;
}): React.ReactElement {
  const [manualExpanded, setManualExpanded] = useState<boolean | null>(null);
  // UI-383 — 常规只读组折叠状态（legacy 组键 = 首项 key；默认折叠，点击就地展开逐条）
  const [unfoldedRoutineGroups, setUnfoldedRoutineGroups] = useState<Set<string>>(new Set());
  const anyRunning = activities.some((activity) => RUNNING_STATUSES.has(activity.status));
  const hasExec = activities.some((activity) => EXEC_TOOL_NAMES.has(activity.name));
  // legacy（非时间线）展开态：含 exec 默认展开；手动态最优先。
  const expanded = manualExpanded !== null ? manualExpanded : hasExec;
  const runningElapsedMs = useRunningElapsed(showRunningStopwatch && anyRunning);

  const running = activities.filter((activity) => activity.status === 'running').length;
  // BLOCK-322 产品洞察 — model3d_export 完成后检测（供内嵌 3D 预览卡渲染）
  // BLOCK-322 产品洞察 — 完成的产出工具行下方渲染通用产物卡（不限 3D）
  const artifactWorthyJobs = activities.filter(
    (a) => a.status === 'success' && a.toolJobId && a.name,
  ).map((a) => ({ toolJobId: a.toolJobId!, name: a.name, durationMs: a.durationMs ?? null }));
  // 三个渲染分支（运行级展开 / 落定折叠 / legacy 手风琴）都要带上产物卡：
  // 此前只在 legacy 分支渲染，聊天时间线走 collapseWhenSettled 提前 return，
  // 卡永远不可达（BLOCK-322 P3-03 v2b 接线断裂）。
  const artifactCards = artifactWorthyJobs.map((job) => (
    <ChatArtifactCard key={job.toolJobId} toolJobId={job.toolJobId} expanded projectId={projectId} lightweight durationMs={job.durationMs} />
  ));
  // item83 追加④：同轮产物聚合一个网格卡，跨轮不合并（按 activity.iteration）。
  const generatedCards = (
    <ChatArtifactGridCard groups={groupGeneratedActivities(activities)} projectId={projectId} />
  );
  const awaiting = activities.filter((activity) => activity.status === 'awaiting_confirmation').length;
  const attention = activities.filter(
    (activity) => activity.status === 'error' || activity.status === 'denied'
  ).length;
  const totalDurationMs = activities.reduce(
    (total, activity) => total + (typeof activity.durationMs === 'number' ? activity.durationMs : 0),
    0
  );
  const totalDuration = formatToolDuration(processingDurationMs ?? totalDurationMs);
  const actionCounts = activities.reduce<Record<string, number>>((counts, activity) => {
    const action = activity.actionLabel.replace(/^已/, '') || '处理';
    counts[action] = (counts[action] || 0) + 1;
    return counts;
  }, {});
  const actionSummary = Object.entries(actionCounts)
    .slice(0, 3)
    .map(([action, count]) => `${action} ${count} 次`)
    .join(' · ');
  const summary = running > 0
    ? `正在处理 ${running}/${activities.length} 项${actionSummary ? ` · ${actionSummary}` : ''}${
      runningElapsedMs !== null ? ` · 已运行 ${formatToolDuration(runningElapsedMs)}` : ''}`
    : awaiting > 0
      ? `等待确认 ${awaiting} 项`
      : `已完成 ${activities.length} 项${attention ? ` · ${attention} 项需注意` : ''}${actionSummary ? ` · ${actionSummary}` : ''}${totalDuration ? ` · 耗时 ${totalDuration}` : ''}`;

  // UI-430 — 簇内按迭代交错：每轮「已思考行 → 该轮工具行」（ZCode 参考形态）。
  const groupOrder: number[] = [];
  const byIteration = new Map<number, ToolActivityItem[]>();
  for (const activity of activities) {
    const key = activity.iteration ?? 0;
    let list = byIteration.get(key);
    if (!list) { list = []; byIteration.set(key, list); groupOrder.push(key); }
    list.push(activity);
  }
  const reasoningMap = reasoningByIteration || {};
  const unmatchedReasoning = Object.entries(reasoningMap)
    .map(([iter, text]) => ({ iteration: Number(iter), text }))
    .filter((entry) => Number.isInteger(entry.iteration) && entry.text.trim() && !byIteration.has(entry.iteration))
    .sort((a, b) => a.iteration - b.iteration);
  const reasoningRows = unmatchedReasoning.map((entry) => (
    <ReasoningRow
      key={`qoder-reasoning-${entry.iteration}`}
      iteration={entry.iteration}
      text={entry.text}
      label="已思考"
      preview={reasoningPreview(entry.text)}
    />
  ));
  const renderedIterations = new Set<number>();

  // UI-437 v3/v4（用户裁决「每一轮所有任务都自动折叠 需要再点开」）：完成簇自动折叠
  // 为一行摘要（点簇头展开明细、再点收起）；运行簇=「工作中 · 已运行 Ns」+ 最新
  // 一条事件单行。所有轮次同一规则，无一例外。
  // v4 — forceOpen（运行摘要行已点开）：无簇头，行常驻，细节直接可见。
  if (collapseWhenSettled && forceOpen) {
    return (
      <div className="sc-tool-activity-list" aria-label="工具活动">
        <div className="sc-tool-activity-inline" data-testid="qoder-cluster-body">
          {reasoningRows}
          {groupOrder.map((iterationKey) => (
            <div key={`qoder-iter-${iterationKey}`}>
              {reasoningMap[iterationKey] ? (
                <ReasoningRow
                  iteration={iterationKey}
                  text={reasoningMap[iterationKey]}
                  label="已思考"
                  preview={reasoningPreview(reasoningMap[iterationKey])}
                />
              ) : null}
              {(byIteration.get(iterationKey) || []).map((activity) => (
                <ToolRowBoundary key={activity.key} resetKey={activity.key}>
                  <QoderRow activity={activity} />
                  {activity.mcpApp ? (
                    <McpAppCard app={activity.mcpApp} title={`${activity.name} · MCP App`} />
                  ) : null}
                </ToolRowBoundary>
              ))}
            </div>
          ))}
        </div>
        {artifactCards}
        {generatedCards}
      </div>
    );
  }
  if (collapseWhenSettled) {
    const last = activities[activities.length - 1];
    const runningTail = anyRunning && manualExpanded === null;
    const headOpen = runningTail ? false : (manualExpanded !== null ? manualExpanded : false);
    const singlePreview = activities.length === 1 && activities[0]
      ? `${activities[0].actionLabel}${activities[0].actionDetail ? ` ${activities[0].actionDetail}` : ''}`.slice(0, 64)
      : '';
    const attentionCount = activities.filter(
      (activity) => activity.status === 'error' || activity.status === 'denied'
    ).length;
    const settledDuration = (processingDurationMs ?? totalDurationMs) > 0 ? totalDuration : null;
    const headText = anyRunning
      ? `工作中 · 已运行 ${runningElapsedMs !== null ? formatToolDuration(runningElapsedMs) : '0 s'}`
      : `执行工具 ${activities.length} 次${attentionCount ? ` · ${attentionCount} 项需注意` : ''}${singlePreview ? ` · ${singlePreview}` : ''}${settledDuration ? ` · 耗时 ${settledDuration}` : ''}`;
    return (
      <div className="sc-tool-activity-list" aria-label="工具活动">
        <button
          type="button"
          className="sc-tool-activity-summary"
          data-expanded={headOpen || undefined}
          data-state={anyRunning ? 'running' : 'settled'}
          aria-expanded={headOpen}
          aria-label={headOpen ? '收起执行记录' : '展开执行记录'}
          title={headOpen ? '收起执行记录' : '展开执行记录'}
          onClick={() => setManualExpanded(!headOpen)}
        >
          {anyRunning && <span className="sc-tool-term-spinner" aria-hidden="true" />}
          <span className="sc-tool-activity-summary-label">{headText}</span>
          <Icon name={headOpen ? 'chevron-down' : 'chevron-right'} size={14} />
        </button>
        {(headOpen || runningTail) && (
          <div className="sc-tool-activity-inline" data-testid="qoder-cluster-body">
            {reasoningRows}
            {runningTail && last ? (
              <ToolRowBoundary key={last.key} resetKey={last.key}>
                <QoderRow activity={last} />
              </ToolRowBoundary>
            ) : groupOrder.map((iterationKey) => (
              <div key={`qoder-iter-${iterationKey}`}>
                {reasoningMap[iterationKey] ? (
                  <ReasoningRow
                    iteration={iterationKey}
                    text={reasoningMap[iterationKey]}
                    label="已思考"
                  />
                ) : null}
                {(byIteration.get(iterationKey) || []).map((activity) => (
                  <ToolRowBoundary key={activity.key} resetKey={activity.key}>
                    <QoderRow activity={activity} />
                  </ToolRowBoundary>
                ))}
              </div>
            ))}
          </div>
        )}
        {artifactCards}
        {generatedCards}
      </div>
    );
  }

  return (
    <div className="sc-tool-activity-list" aria-label="工具活动">
      <button
        type="button"
        className="sc-tool-activity-summary"
        data-expanded={expanded || undefined}
        aria-expanded={expanded}
        aria-label={expanded ? '收起执行记录' : '展开执行记录'}
        title={expanded ? '收起执行记录' : '展开执行记录'}
        onClick={() => setManualExpanded(!expanded)}
      >
        <span className="sc-tool-activity-summary-label">{summary}</span>
        <Icon name="chevron-right" size={14} />
      </button>
      {expanded && (
        <div className="sc-tool-activity-inline">
          {groupToolActivities(activities).map((group) => {
            const first = group.items[0];
            const firstIterationKey = first.iteration ?? -1;
            const firstIterReasoning =
              first.iteration != null ? reasoningByIteration?.[first.iteration] : undefined;
            const groupStartsIteration = !renderedIterations.has(firstIterationKey);
            if (groupStartsIteration) renderedIterations.add(firstIterationKey);
            const groupKey = `routine-group:${first.key}`;
            const folded = group.kind === 'routine' && group.items.length >= 3
              && !unfoldedRoutineGroups.has(groupKey);
            if (folded) {
              const labelCounts = group.items.reduce<Record<string, number>>((counts, item) => {
                const label = item.actionLabel.replace(/^已/, '') || '处理';
                counts[label] = (counts[label] || 0) + 1;
                return counts;
              }, {});
              const label = Object.entries(labelCounts)
                .map(([action, count]) => `${action} ${count}`)
                .join(' · ');
              return (
                <div key={groupKey}>
                  {groupStartsIteration && firstIterReasoning && (
                    <ReasoningRow iteration={first.iteration as number} text={firstIterReasoning} />
                  )}
                  <button
                    type="button"
                    className="sc-tool-routine-group"
                    title="常规读取已折叠；点击展开逐条记录"
                    onClick={() => setUnfoldedRoutineGroups((prev) => new Set(prev).add(groupKey))}
                  >
                    <Icon name="chevron-right" size={12} />
                    <span>常规读取：{label} · 全部成功</span>
                    <span className="sc-tool-routine-group-note">点击展开</span>
                  </button>
                </div>
              );
            }
            return (
              <div key={groupKey}>
                {groupStartsIteration && firstIterReasoning && (
                  <ReasoningRow iteration={first.iteration as number} text={firstIterReasoning} />
                )}
                {group.items.map((activity) => (
                  <div key={activity.key}>
                    {/* UI-315 — exec 类工具以原生终端块呈现（默认展开），其余保持行式 */}
                    {EXEC_TOOL_NAMES.has(activity.name) ? (
                      <TerminalRow activity={activity} />
                    ) : (
                      <ToolRowBoundary resetKey={activity.key}>
                        <ActivityRow activity={activity} />
                      </ToolRowBoundary>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
          {/* UI-272 — 未对应任何工具的思考段（如最终结论前的整理思考），按迭代序补在末尾 */}
          {(() => {
            const toolIterations = new Set(
              activities.map((a) => a.iteration).filter((it): it is number => it != null)
            );
            const leftovers = Object.entries(reasoningByIteration || {})
              .map(([iter, text]) => ({ iteration: Number(iter), text }))
              .filter((entry) => Number.isInteger(entry.iteration) && !toolIterations.has(entry.iteration))
              .sort((a, b) => a.iteration - b.iteration);
            if (leftovers.length === 0) return null;
            return leftovers.map((entry) => (
              <ReasoningRow key={`reasoning-${entry.iteration}`} iteration={entry.iteration} text={entry.text} />
            ));
          })()}
        </div>
      )}
      {artifactCards}
      {generatedCards}
    </div>
  );
}


