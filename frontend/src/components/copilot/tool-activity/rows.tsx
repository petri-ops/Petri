import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Icon } from '@/components/icons/Icon';
import { petriEvents, dispatchPetriEvent } from '@/lib/events';
import { getSubAgentTaskSnapshot, stopSubAgentTask, subscribeSubAgentTask } from '@/components/copilot/conversationRunStore';
import { resolveAgentCategory } from '@/lib/agentCategories';
import { EXEC_TOOL_NAMES, formatToolDuration, formatToolSideEffects, TOOL_ACTIVITY_ICONS, type ToolActivityItem } from '../toolActivity';
import { projectExecutionAxis } from '@/lib/statusProjection';
import { parseAnsiToSpans } from '../ansi';
import { ANSI_CSI_RE, ACTIVITY_AGENT_TOOLS, QODER_WRITE_TOOLS, QODER_STATUS_WORD, RowCopyButton, previewSourceOf, useSubAgentElapsed } from './shared';

const CodeMirrorDiffView = lazy(() =>
  import('@/components/desktop/WorkingTreeReview/CodeMirrorDiffView').then((m) => ({ default: m.CodeMirrorDiffView }))
);

/** UI-272 — 单条思考段：默认收起，点击展开全文（限高滚动）。
 *  BLOCK-108 P3 — 支持 Qoder 行形态覆写：`label`（如「已思考」）与折叠态
 *  `preview`（首行预览，折叠即可看出这一轮在琢磨什么）。
 *  UI-437 v5.16 — 行级复制钮与工具行同款（行尾右侧、悬停显现、复制全文）：
 *  思考行此前无复制钮且行尾结构少一个槽位，与工具行并排像两部分。 */
export function ReasoningRow({ text, label, preview }: {
  iteration: number;
  text: string;
  label?: string;
  preview?: string;
}) {
  const [open, setOpen] = useState(false);
  // UI-437 v4 加映 — 与工具行同款骨架（brain 图标 + 标签 + 箭头）；
  // 默认标签去轮次号（内部迭代细节不外露，对齐 ZCode「思考」）。
  const resolvedLabel = label || '思考';
  const ariaName = `${open ? '收起' : '展开'} ${resolvedLabel}`;
  return (
    <div className="sc-tool-activity sc-tool-qoder-row">
      <button
        type="button"
        className="sc-tool-row-head sc-tool-qoder-head"
        aria-expanded={open}
        aria-label={ariaName}
        title={open ? '收起思考' : '展开思考'}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="sc-tool-qoder-glyph sc-tool-qoder-glyph-success" aria-hidden="true">✓</span>
        <span className="sc-tool-qoder-kind" aria-hidden="true">
          <Icon name="brain" size={12} />
        </span>
        <span className="sc-tool-qoder-label">{resolvedLabel}</span>
        {!open && preview && <span className="sc-timeline-reasoning-preview">{preview}</span>}
        <span className="sc-tool-row-chevron" aria-hidden="true">
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
        </span>
      </button>
      {!open && <RowCopyButton text={text} />}
      {open && <p className="sc-tool-reasoning-text">{text}</p>}
    </div>
  );
}

/**
 * UI-315 — exec 类工具（workspace_exec / workspace_exec_background）的
 * 原生终端块：`$ 命令` + 流式输出尾部，等宽深色、默认展开、限高滚动。
 * 输出增量来自既有 tool_output SSE（BLOCK-33 P3），运行中自动滚底；
 * 命令随 meta.toolActivities 持久化，历史消息仍可回看命令。
 *
 * UI-315 优化包 — 解析强化 + 视觉精修：
 *   - 输出 ANSI SGR 解析着色（其余转义剥除）
 *   - 头行显示实际使用的 shell（powershell / cmd / bash…）
 *   - 运行中 spinner；复制命令/输出按钮
 *   - 滚动跟随：手动上滚暂停自动滚底 + 「回到底部」悬浮按钮
 */
/**
 * BLOCK-108 P3 — 终端展开体（命令全量 + 流式输出 + 复制/滚随）。
 * 从 TerminalRow 抽出供两处复用：legacy TerminalRow（UI-315）与 Qoder 统一
 * 单行行式（时间线模式）。挂载即展开态，滚随/复制状态随挂载生命周期。
 */
function TerminalBody({ activity }: { activity: ToolActivityItem }) {
  const [copied, setCopied] = useState('');
  const command = activity.command || activity.actionDetail || '';
  const outputTail = activity.output?.tail || '';
  const running = activity.status === 'running';
  const outputRef = useRef<HTMLPreElement | null>(null);
  const outputSpans = parseAnsiToSpans(outputTail);
  const followRef = useRef(true);
  const [showJump, setShowJump] = useState(false);

  // 滚动跟随：运行中输出增长时自动滚到底；用户上滚即暂停跟随
  useEffect(() => {
    if (!running || !followRef.current || !outputRef.current) return;
    outputRef.current.scrollTop = outputRef.current.scrollHeight;
  }, [outputTail, running]);

  const handleOutputScroll = () => {
    const el = outputRef.current;
    if (!el) return;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 24;
    followRef.current = atBottom;
    setShowJump(!atBottom);
  };

  const jumpToBottom = () => {
    const el = outputRef.current;
    if (!el) return;
    followRef.current = true;
    el.scrollTop = el.scrollHeight;
    setShowJump(false);
  };

  const copyText = async (text: string, what: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      window.setTimeout(() => setCopied(''), 1200);
    } catch {
      setCopied('');
    }
  };

  return (
    <div className="sc-tool-term-body">
      <div className="sc-tool-term-command">
        <span className="sc-tool-term-prompt">$ </span>
        <span className="sc-tool-term-command-text">{command}</span>
        <button
          type="button"
          className={`sc-tool-term-copy${copied === 'cmd' ? ' is-copied' : ''}`}
          title="复制命令"
          aria-label="复制命令"
          onClick={() => void copyText(command, 'cmd')}
        >
          <Icon name={copied === 'cmd' ? 'check' : 'copy'} size={11} />
        </button>
      </div>
      {(outputTail || running) && (
        <div className="sc-tool-term-output-wrap">
          <pre
            ref={outputRef}
            className="sc-tool-term-output"
            data-testid="tool-term-output"
            onScroll={handleOutputScroll}
          >
            {outputSpans.length > 0
              ? outputSpans.map((span, index) =>
                  span.cls ? (
                    <span key={index} className={span.cls}>{span.text}</span>
                  ) : (
                    <span key={index}>{span.text}</span>
                  )
                )
              : outputTail}
            {running && !outputTail ? '…' : ''}
            {activity.output?.truncated ? '\n…（输出已截断）' : ''}
          </pre>
          <button
            type="button"
            className={`sc-tool-term-copy sc-tool-term-copy-out${copied === 'out' ? ' is-copied' : ''}`}
            title="复制输出"
            aria-label="复制输出"
            onClick={() => void copyText(outputTail, 'out')}
          >
            <Icon name={copied === 'out' ? 'check' : 'copy'} size={11} />
          </button>
          {showJump && (
            <button
              type="button"
              className="sc-tool-term-jump"
              onClick={jumpToBottom}
              title="回到底部（恢复自动跟随）"
            >
              ↓ 回到底部
            </button>
          )}
        </div>
      )}
      {activity.status === 'error' && activity.message ? (
        <div className="sc-tool-term-err" data-testid="tool-failure-reason" title={activity.message}>失败原因：{activity.message}</div>
      ) : activity.status === 'error' && activity.terminationReason ? (
        <div className="sc-tool-term-err">原因：{activity.terminationReason}</div>
      ) : null}
    </div>
  );
}

export function TerminalRow({ activity }: { activity: ToolActivityItem }) {
  // UI-315 优化二 — 命令即身份：折叠行以等宽命令为主体（一眼看出跑了什么），
  // 展开后是完整输出；柔和主题底色分组，无左右边框线。
  const [open, setOpen] = useState(false);
  const duration = formatToolDuration(activity.durationMs);
  const command = activity.command || activity.actionDetail || '';
  const running = activity.status === 'running';

  const firstLine = (command.split('\n')[0] || '').slice(0, 120);
  const statusGlyph = running
    ? null
    : activity.status === 'success'
      ? '✓'
      : activity.status === 'error' || activity.status === 'denied'
        ? '✕'
        : '···';

  return (
    <div className={`sc-tool-term sc-tool-term-${activity.status}`} data-status={activity.status} data-testid="tool-term">
      <button
        type="button"
        className="sc-tool-term-head"
        data-expanded={open || undefined}
        aria-expanded={open}
        aria-label={open ? '收起终端' : '展开终端'}
        title={open ? '收起终端' : '展开终端'}
        onClick={() => setOpen((v) => !v)}
      >
        {running ? (
          <span className="sc-tool-term-spinner" aria-hidden="true" />
        ) : (
          <span className="sc-tool-term-badge" aria-hidden="true">
            <Icon name="terminal" size={12} />
          </span>
        )}
        <code className="sc-tool-term-cmd-preview" title={command}>
          <span className="sc-tool-term-prompt">$ </span>
          {firstLine}
        </code>
        <span className="sc-tool-term-status" data-status={activity.status}>
          {statusGlyph || '···'}
        </span>
        {duration && <span className="sc-tool-term-duration">{duration}</span>}
        <span className="sc-tool-row-chevron" aria-hidden="true">
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
        </span>
      </button>
      {open && <TerminalBody activity={activity} />}
    </div>
  );
}

/** UI-272 增补 — 单条工具执行记录：头部一行摘要，点击展开命令输出等详情。 */
function ActivityBody({ activity, subSnap }: {
  activity: ToolActivityItem;
  subSnap: ReturnType<typeof getSubAgentTaskSnapshot>;
}) {
  const sideEffects = formatToolSideEffects(activity.sideEffects);
  // UI-437 v5.7 — 「返回」详情块复制（与终端块复制同模式：写剪贴板 + is-copied 反馈）
  const [resultCopied, setResultCopied] = useState(false);
  const resultDataText = (() => {
    if (activity.resultData === undefined) return '';
    try {
      return JSON.stringify(activity.resultData, null, 2);
    } catch {
      return '';
    }
  })();
  const copyResultData = async () => {
    if (!resultDataText) return;
    try {
      await navigator.clipboard.writeText(resultDataText);
      setResultCopied(true);
      setTimeout(() => setResultCopied(false), 1500);
    } catch {
      // 剪贴板不可用（非安全上下文/权限拒绝）：静默失败，正文本身仍可见可手动选择
    }
  };
  const showReason = activity.status === 'error' || activity.status === 'denied';
  // UI-385 — 子 agent 详情改由右栏「智能体」tab 承载（独立窗退役）：派发
  // agentOpenInRail 事件，project-workspace 切 tab 并把面板指到该 runId。
  const openAgentDetail = () => {
    if (!activity.agentRunId) return;
    dispatchPetriEvent(petriEvents.agentOpenInRail, { runId: activity.agentRunId });
  };
  return (
    <div className="sc-tool-activity-body sc-tool-activity-detail">
      {/* UI-437 v5.11 — 展开体不再重复工具名行（行头已有同信息），有返回体时
          首个元素直接就是 JSON 框（复制钮悬浮框内右上角），无样板标签 */}
      {activity.agentRunId && subSnap && (
        // UI-382 — 子智能体实况卡内联到派发源头（工具调用时间线），
        // 不再只沉在底部聚合条；详情窗/中断动作随卡就地可达。
        <div className="sc-tool-subagent-inline" data-status={subSnap.status}>
          <div className="sc-tool-subagent-line">
            {/* UI-387 + BLOCK-93 P2 — emoji=职能（显式 spawn role 优先，文本推断兜底），形状回答「它是谁」 */}
            <span aria-hidden="true">{resolveAgentCategory(subSnap.agentRole, subSnap.userContent).emoji}</span>
            <span className="sc-tool-subagent-desc" title={subSnap.userContent}>
              {(subSnap.userContent || '').replace(/\s+/g, ' ').trim().slice(0, 80) || '（无描述）'}
            </span>
            <span className="sc-tool-agent-status" data-status={subSnap.status}>
              <Icon name="bot" size={10} />
              {projectExecutionAxis(subSnap.status)?.label || subSnap.status}
            </span>
          </div>
          <div className="sc-tool-subagent-actions">
            <button
              type="button"
              className="petri-btn petri-btn--ghost petri-btn--sm"
              onClick={openAgentDetail}
              title="在右侧栏「智能体」面板查看实时工作流 + 终态摘要"
            >
              详情
            </button>
            {subSnap.status === 'running' && (
              <button
                type="button"
                className="petri-btn petri-btn--ghost petri-btn--sm"
                onClick={() => stopSubAgentTask(activity.agentRunId)}
                title="中断该子智能体"
              >
                中断
              </button>
            )}
          </div>
        </div>
      )}
      {activity.agentRunId && !subSnap && (
        <button
          type="button"
          className="petri-btn petri-btn--ghost petri-btn--sm"
          onClick={openAgentDetail}
          title="在右侧栏「智能体」面板查看实时工作流 + 终态摘要"
        >
          详情
        </button>
      )}
      {activity.truncated && activity.status === 'success' && <span>仅显示摘要</span>}
      {/* UI-273 增补 — 写操作展开显示本次操作的实际改动：文件行（点击跳审阅）+ diff 预览，
          与审阅文件行同构呈现 */}
      {activity.changeDiff ? (
        <div className="sc-tool-changediff">
          <button
            type="button"
            className="sc-tool-changediff-file"
            title={`${activity.actionDetail || activity.name} — 点击在审阅中查看`}
            onClick={() =>
              dispatchPetriEvent(petriEvents.reviewOpenFile, {
                filePath: activity.actionDetail || activity.name,
              })
            }
          >
            <Icon name="file" size={12} />
            <span className="sc-tool-changediff-path">
              {activity.actionDetail || activity.name}
            </span>
            <span className="sc-changes-add">+{activity.changeDiff.added}</span>
            <span className="sc-changes-del">−{activity.changeDiff.removed}</span>
          </button>
          {activity.changeDiff.truncated && (
            <span className="sc-tool-changediff-truncated">差异已截断</span>
          )}
          {activity.changeDiff.hunks.length > 0 ? (
            <div className="sc-tool-changediff-preview">
              <Suspense fallback={<code className="sc-tool-changediff-loading">差异加载中…</code>}>
              {activity.changeDiff.hunks.map((hunk, hunkIndex) => (
                <CodeMirrorDiffView
                  key={`${activity.key}:${hunkIndex}`}
                  filePath={activity.actionDetail || activity.name}
                  isBinary={false}
                  hunks={[hunk]}
                />
              ))}
              </Suspense>
            </div>
          ) : (
            <div className="sc-tool-changediff-empty">差异较大，仅显示行数统计。</div>
          )}
        </div>
      ) : QODER_WRITE_TOOLS.has(activity.name) ? (
        // BLOCK-248（Q3）— 诚实态：写工具没有逐行改动记录时明说，不留空白
        <span className="sc-tool-changediff-absent" data-testid="tool-diff-absent">
          未记录逐行改动（本次没有上报 diff）{sideEffects ? ` · 影响：${sideEffects}` : ''}
        </span>
      ) : (
        sideEffects && <span>影响：{sideEffects}</span>
      )}
      {showReason && activity.message ? (
        <span className="sc-tool-activity-reason" data-testid="tool-failure-reason" title={activity.message}>
          {activity.status === 'denied' ? '已按安全边界拦截：' : '失败原因：'}{activity.message}
        </span>
      ) : showReason && activity.terminationReason ? (
        <span className="sc-tool-activity-reason">原因：{activity.terminationReason}</span>
      ) : null}
      {activity.output?.tail && (
        <pre
          className={`sc-tool-activity-output${activity.output.truncated ? ' sc-tool-activity-output-truncated' : ''}`}
        >
          {activity.output.tail}
          {activity.output.truncated ? '\n…（输出已截断）' : ''}
        </pre>
      )}
      {/* UI-437 v5.6/v5.11 — 工具返回数据本体（后端 publicData bounded）：展开即见
          JSON 本体；v5.11 去掉「返回」标题栏，框即全部（复制钮悬浮框内右上角） */}
      {activity.resultData !== undefined && (() => {
        let rendered = '';
        try {
          rendered = JSON.stringify(activity.resultData, null, 2);
        } catch {
          rendered = '';
        }
        return (
          <div className="sc-tool-resultdata">
            {/* UI-437 v5.10 — 复制钮悬浮于 JSON 框内右上角（GitHub 代码块同款） */}
            <div className="sc-tool-resultdata-frame">
              <pre className="sc-tool-resultdata-json">{rendered}</pre>
              <button
                type="button"
                className={`sc-tool-resultdata-copy${resultCopied ? ' is-copied' : ''}`}
                title="复制返回 JSON"
                aria-label="复制返回 JSON"
                onClick={() => { void copyResultData(); }}
              >
                <Icon name={resultCopied ? 'check' : 'copy'} size={12} />
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export function ActivityRow({ activity }: { activity: ToolActivityItem }) {
  const [open, setOpen] = useState(false);
  const duration = formatToolDuration(activity.durationMs);
  // UI-316 — agent 管理类工具用 bot 图标（独立智能体标识），spawn 行内联
  // 显示该子 agent 的实时状态（订阅会话 store 自动更新）。
  const isAgentTool = ACTIVITY_AGENT_TOOLS.has(activity.name);
  const subSnap = useSyncExternalStore(
    activity.agentRunId
      ? (cb) => subscribeSubAgentTask(activity.agentRunId, cb)
      : () => () => {},
    () => (activity.agentRunId ? getSubAgentTaskSnapshot(activity.agentRunId) : null)
  );
  return (
    <div className={`sc-tool-activity sc-tool-activity-${activity.status}`}>
      <button
        type="button"
        className="sc-tool-row-head sc-tool-activity-row-head"
        data-expanded={open || undefined}
        aria-expanded={open}
        aria-label={open ? `收起执行详情 ${activity.actionLabel}` : `展开执行详情 ${activity.actionLabel}`}
        title={open ? '收起执行详情' : '展开执行详情'}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="sc-tool-activity-icon" aria-hidden="true">
          <Icon
            name={isAgentTool || activity.agentRunId ? 'bot' : activity.status === 'success' ? 'check' : 'wrench'}
            size={14}
          />
        </span>
        <span className="sc-tool-activity-action">{activity.actionLabel}</span>
        {activity.actionDetail && (
          <code className="sc-tool-activity-command">{activity.actionDetail}</code>
        )}
        {/* BLOCK-247（Q2b）— 来源标签：联网结论从哪个网来的，头行一眼可见 */}
        {activity.sourceLabel && (
          <span className="sc-tool-activity-source" title={`来源：${activity.sourceLabel}`}>
            <Icon name="globe" size={11} />
            {activity.sourceLabel}
          </span>
        )}
        {subSnap && (
          <span className="sc-tool-agent-status" data-status={subSnap.status} title="子智能体实时状态">
            <Icon name="bot" size={10} />
            {projectExecutionAxis(subSnap.status)?.label || subSnap.status}
          </span>
        )}
        <span className="sc-tool-activity-status">{projectExecutionAxis(activity.status)?.label || activity.status}</span>
        {duration && <span className="sc-tool-activity-duration">{duration}</span>}
        <span className="sc-tool-row-chevron" aria-hidden="true">
          <Icon name="chevron-right" size={12} />
        </span>
      </button>
      {open && <ActivityBody activity={activity} subSnap={subSnap} />}
    </div>
  );
}

export function QoderRow({ activity }: { activity: ToolActivityItem }) {
  const [open, setOpen] = useState(false);
  const duration = formatToolDuration(activity.durationMs);
  const running = activity.status === 'running';
  const isExec = EXEC_TOOL_NAMES.has(activity.name);
  const isAgent = ACTIVITY_AGENT_TOOLS.has(activity.name) || Boolean(activity.agentRunId);
  const command = activity.command || activity.actionDetail || '';
  // UI-437 v5.3 加映（用户反馈「已调用 工具名 后面都是空白」）——actionDetail/summary
  // 为空时兜底输出尾首个非空行（query/todo_write 等调用行不再空白）。
  // output 为内存态不随会话持久化：历史消息无输出时维持原状（点击展开仍看全量）。
  // 预览剥离 ANSI 转义避免乱码。
  const outputPreview = (() => {
    const tail = activity.output && typeof activity.output.tail === 'string' ? activity.output.tail : '';
    for (const raw of tail.split('\n')) {
      const line = raw
        .replace(ANSI_CSI_RE, '')
        .replace(/\r/g, '')
        .replace(/^[\s>*\-+#]+/, '')
        .trim();
      if (line) return line.slice(0, 120);
    }
    return '';
  })();
  // UI-437 v5.5 — 预览组合：参数摘要 → 结果摘要（后端 digest）；'ok' 样板过滤
  const summaryText = activity.summary && activity.summary !== 'ok' ? activity.summary : '';
  const previewSource = isExec
    ? (command.split('\n')[0] || '').slice(0, 120)
    : [
        activity.actionDetail || summaryText || outputPreview,
        summaryText && summaryText !== (activity.actionDetail || '') ? `→ ${summaryText}` : '',
      ].filter(Boolean).join(' ');
  const subSnap = useSyncExternalStore(
    activity.agentRunId
      ? (cb) => subscribeSubAgentTask(activity.agentRunId, cb)
      : () => () => {},
    () => (activity.agentRunId ? getSubAgentTaskSnapshot(activity.agentRunId) : null)
  );
  // UI-437 v5.8 — 行级复制：折叠态悬停即现，复制该行可见内容（不触发行展开）
  const rowCopyText = (() => {
    const parts = [activity.actionDetail, activity.summary && activity.summary !== 'ok' ? activity.summary : '']
      .filter(Boolean);
    return parts.length ? parts.join(' → ') : previewSourceOf(activity);
  })();
  const spawnElapsedMs = useSubAgentElapsed(subSnap?.startedAt, subSnap?.status === 'running');
  // UI-437 — ZCode 形态：写入/编辑行带 +N -N 差异角标（changeDiff 为预计算聚合值）。
  const isWrite = QODER_WRITE_TOOLS.has(activity.name);
  const diffStat = activity.changeDiff && (activity.changeDiff.added > 0 || activity.changeDiff.removed > 0)
    ? { added: activity.changeDiff.added, removed: activity.changeDiff.removed }
    : null;
  // UI-437 v5.18 — 图标走工具注册表（域感知：检索/知识空间/清单/系统/结果/网络/
  // 屏幕操作…），terminal/子智能体/写入三类行为集合仍优先。
  const kindIcon = isExec
    ? 'terminal'
    : isAgent
      ? 'bot'
      : isWrite
        ? 'pencil'
        : (TOOL_ACTIVITY_ICONS[activity.name] || 'file');
  const label = isExec
    ? `终端命令 ${QODER_STATUS_WORD[activity.status]}`
    : activity.status === 'denied'
      ? `${activity.actionLabel.replace(/^已/, '')}已拦截`
      : activity.status === 'error'
        ? `${activity.actionLabel.replace(/^已/, '')}未果`
        : activity.actionLabel;
  return (
    <div className={`sc-tool-activity sc-tool-qoder-row sc-tool-qoder-row-${activity.status}`} data-status={activity.status}>
      <button
        type="button"
        className="sc-tool-row-head sc-tool-qoder-head"
        data-expanded={open || undefined}
        data-testid="qoder-row-head"
        aria-expanded={open}
        aria-label={open ? `收起 ${label}` : `展开 ${label}`}
        title={open ? '收起' : '展开'}
        onClick={() => setOpen((v) => !v)}
      >
        {running ? (
          <span className="sc-tool-term-spinner" aria-hidden="true" />
        ) : (
          <span className={`sc-tool-qoder-glyph sc-tool-qoder-glyph-${activity.status}`} aria-hidden="true">
            {activity.status === 'success' ? '✓' : activity.status === 'denied' ? <Icon name="shield" size={11} /> : activity.status === 'error' ? '✕' : '···'}
          </span>
        )}
        <span className="sc-tool-qoder-kind" aria-hidden="true">
          <Icon name={kindIcon} size={12} />
        </span>
        <span className="sc-tool-qoder-label">{label}</span>
        {previewSource && (
          <span className="sc-tool-qoder-preview" title={previewSource}>{previewSource}</span>
        )}
        {/* BLOCK-247（Q2b）— 联网来源标签：时间线单行也带出来源主机名，
            「这段结论从哪来」不用先展开详情 */}
        {activity.sourceLabel && (
          <span className="sc-tool-activity-source sc-tool-qoder-source" title={`来源：${activity.sourceLabel}`}>
            <Icon name="globe" size={11} />
            {activity.sourceLabel}
          </span>
        )}
        {diffStat && (
          <span className="sc-tool-qoder-diffstat" aria-label={`变更 +${diffStat.added} -${diffStat.removed}`}>
            {diffStat.added > 0 && <span className="sc-tool-qoder-diffstat-add">+{diffStat.added}</span>}
            {diffStat.removed > 0 && <span className="sc-tool-qoder-diffstat-del">-{diffStat.removed}</span>}
          </span>
        )}
        {subSnap && (
          <span className="sc-tool-agent-status" data-status={subSnap.status} title="子智能体实时状态">
            <Icon name="bot" size={10} />
            {projectExecutionAxis(subSnap.status)?.label || subSnap.status}
            {/* UI-431 P2 — 派发行运行计时：收缩态也有信息量 */}
            {subSnap.status === 'running' && spawnElapsedMs !== null
              ? ` · ${formatToolDuration(spawnElapsedMs) ?? ''}`
              : typeof subSnap.processingDurationMs === 'number' && subSnap.processingDurationMs > 0
                ? ` · ${formatToolDuration(subSnap.processingDurationMs) ?? ''}`
                : ''}
          </span>
        )}
        {/* UI-437 v5.14 — 行级耗时只显示慢调用（≥1s）：毫秒级读数（0/76 ms）无
            差异感属噪声，任务总耗时已在运行摘要行；≥1s 才有「哪步慢了」诊断价值 */}
        {duration && (activity.durationMs ?? 0) >= 1000 && <span className="sc-tool-activity-duration">{duration}</span>}
        <span className="sc-tool-row-chevron" aria-hidden="true">
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
        </span>
      </button>
      {/* UI-437 v5.8/v5.11 — 行级复制钮只服务折叠态（悬停显现）；展开态隐藏：
          展开体的复制 affordance 归属内容本体（JSON 框内右上角钮/终端块钮），
          行级钮在展开后会成为掉行首的游离图标（用户实测反馈） */}
      {!open && <RowCopyButton text={rowCopyText} />}
      {open && (isExec
        ? <TerminalBody activity={activity} />
        : <ActivityBody activity={activity} subSnap={subSnap} />)}
    </div>
  );
}
