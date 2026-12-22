// Workspace summary hooks/helpers — extracted from WorkspaceSummaryCard.tsx (2026-12-22 LARGE-FILE-OPT)
import { useEffect, useState } from 'react';
import { petriEvents, dispatchPetriEvent } from '@/lib/events';
import type { ToolJob, Project, Dataset } from '@/lib/project-types';
import type { ConversationSummary } from '@/components/copilot/copilotConversationsClient';
import styles from '@/pages/project-workspace.module.css';
import { listAgentTasks, type AgentTaskOverviewItem } from '@/components/copilot/copilotClient';
import { fetchDraftPlansForConversation, fetchPlansWithPendingRevision } from '@/components/copilot/planApprovals';
import { listBackgroundProcesses } from '@/components/copilot/backgroundProcesses';
import { getBridge } from '@/lib/desktopBridge';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';

export function openAgentWindow(task: AgentTaskOverviewItem): void {
  // UI-385 — 子智能体详情改由右栏「智能体」tab 承载（独立窗退役）
  try {
    dispatchPetriEvent(petriEvents.agentOpenInRail, { runId: task.taskId });
  } catch {
    /* 事件通道不可用时静默——卡片是只读投影，不承担交互失败语义 */
  }
}

/** BLOCK-161 W4-1 止血：六路轮询共享单节拍——原 6 个独立 setInterval
 * （5s×4/30s×2/60s×1）各驱动各自 setState，每拍全卡重渲 ×6。现单 interval
 * 驱动 tick 计数，各 hook 按自身周期取模（30s=每 6 拍/60s=每 12 拍），
 * 行为等价（首次立即 load 不变）而定时器 6→1。 */
export function useSummaryHeartbeat(enabled: boolean, tickMs = 5000): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = window.setInterval(() => setTick((t) => t + 1), tickMs);
    return () => window.clearInterval(timer);
  }, [enabled, tickMs]);
  return tick;
}

/** L4-5（蓝图 L-32/BLOCK-408）：分档桶——floor(tick/N) 仅在跨档时变化，
 *  慢档 hook 依赖桶值即得「每 N 拍触发一次」；纯函数供契约测试。 */
export function tickBucket(tick: number, everyTicks: number): number {
  return Math.floor(tick / Math.max(1, everyTicks));
}

/** BLOCK-78 P1⑤：项目内子 agent 俯瞰（复用 listAgentTasks + projectId 过滤，
 *  同 BLOCK-65 语义；无内容返回空数组 → 卡片整节不渲染）。 */
export function useProjectAgentOverview(projectId: string | null, enabled: boolean, tick: number): AgentTaskOverviewItem[] {
  const [rows, setRows] = useState<AgentTaskOverviewItem[]>([]);
  useEffect(() => {
    if (!enabled || !projectId) return;
    let alive = true;
    const load = () => {
      listAgentTasks(50)
        .then((tasks) => {
          if (!alive) return;
          // UI-432（BLOCK-109 P4）— 孤儿任务（无 projectId，多为 API 直连调试产物）不再
          // 计入每个项目的智能体图标带：此前 !projectId 兜底使同一批孤儿泄漏进所有项目
          // （用户实测「18 个智能体」= 6 真实 + 12 孤儿）。
          setRows(tasks.filter((t) => t.projectId === projectId));
        })
        .catch(() => {
          if (alive) setRows([]);
        });
    };
    load();
    return () => {
      alive = false;
    };
  }, [enabled, projectId, tick]); // BLOCK-161 W4-1：节拍驱动（5s 档每拍）
  return rows;
}

/** BLOCK-78 P2-②：项目级成本/Token 汇总（/api/ai/usage-project，ai_usage
 *  conversation 归因项目口径的只读聚合）。获取失败按 null 处理 → 行不渲染，
 *  不伪造用量；30s 慢刷新（成本非实时关键面）。 */
export interface ProjectUsageSummary {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostCny: number;
  costStatus: 'partial' | 'estimated';
}

export function useProjectUsage(projectId: string | null, enabled: boolean, tick: number): ProjectUsageSummary | null {
  const [usage, setUsage] = useState<ProjectUsageSummary | null>(null);
  const tick6 = tickBucket(tick, 6); // L4-5（L-32）：30s 档
  useEffect(() => {
    if (!enabled || !projectId) return;
    let alive = true;
    const load = async () => {
      try {
        const token = getToken();
        const resp = await fetch(
          `${getPlatformApiPrefix()}/ai/usage-project?projectId=${encodeURIComponent(projectId)}`,
          { headers: token ? { Authorization: `Bearer ${token}` } : undefined }
        );
        const body = (await resp.json().catch(() => null)) as (ProjectUsageSummary & { status?: unknown }) | null;
        if (!alive) return;
        setUsage(body && body.status === 'ok' ? body : null);
      } catch {
        if (alive) setUsage(null);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [enabled, projectId, tick6]); // L4-5（L-32）：30s 档每 6 拍（桶值依赖，原 tick 直入=每 5s 误触发）
  return usage;
}

/** BLOCK-78 P2-③：结果库占用（done 作业数 + 产物字节；后端 60s TTL 合并
 *  缓存，local 遍历限深限文件、ssh 单次 du -sb）。获取失败 null → 行不渲染。 */
export interface ProjectStorageSummary {
  jobs: number;
  bytes: number;
  observedAt: string;
  stale?: boolean;
}

export function useProjectStorage(projectId: string | null, enabled: boolean, tick: number): ProjectStorageSummary | null {
  const [storage, setStorage] = useState<ProjectStorageSummary | null>(null);
  const tick12 = tickBucket(tick, 12); // L4-5（L-32）：60s 档
  useEffect(() => {
    if (!enabled || !projectId) return;
    let alive = true;
    const load = async () => {
      try {
        const token = getToken();
        const resp = await fetch(
          `${getPlatformApiPrefix()}/harness/project-storage?projectId=${encodeURIComponent(projectId)}`,
          { headers: token ? { Authorization: `Bearer ${token}` } : undefined }
        );
        const body = (await resp.json().catch(() => null)) as (ProjectStorageSummary & { ok?: unknown }) | null;
        if (!alive) return;
        setStorage(body && body.ok ? body : null);
      } catch {
        if (alive) setStorage(null);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [enabled, projectId, tick12]); // L4-5（L-32）：60s 档每 12 拍（桶值依赖）
  return storage;
}

/** BLOCK-78 P2-⑤：跨会话持久通知未读数（失败终态等事件的项目作用域留痕；
 *  重启/切项目后仍可读——这是它与投影型注意信号的本质区别）。30s 慢轮询 +
 *  标记已读后立刷。 */
export function useProjectNoticeUnread(projectId: string | null, enabled: boolean, refreshKey: number, tick: number): number {
  const [unread, setUnread] = useState(0);
  const tick6 = tickBucket(tick, 6); // L4-5（L-32）：30s 档
  useEffect(() => {
    if (!enabled || !projectId) return;
    let alive = true;
    const load = async () => {
      try {
        const token = getToken();
        const resp = await fetch(
          `${getPlatformApiPrefix()}/harness/notices?projectId=${encodeURIComponent(projectId)}&unread=1`,
          { headers: token ? { Authorization: `Bearer ${token}` } : undefined }
        );
        const body = (await resp.json().catch(() => null)) as { ok?: unknown; unread?: unknown } | null;
        if (alive) setUnread(body && body.ok ? Number(body.unread) || 0 : 0);
      } catch {
        if (alive) setUnread(0);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [enabled, projectId, refreshKey, tick6]); // L4-5（L-32）：30s 档每 6 拍（refreshKey 立刷保留）
  return unread;
}

export async function markNoticesSeen(projectId: string | null): Promise<void> {
  if (!projectId) return;
  try {
    const token = getToken();
    await fetch(`${getPlatformApiPrefix()}/harness/notices/seen`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ projectId }),
    });
  } catch { /* 已读标记失败不打扰用户 */ }
}

/** BLOCK-78 P2-④：会话级注意信号——待确认计划（draft + 待修订，BLOCK-55 链）
 *  与异常退出后台进程（BLOCK-34 表，failed/orphaned 两态算异常，exited 是
 *  正常终态）。信号源不可得按 0 处理，不伪造告警；零待办返回 0 → 不渲染。
 *  P2-④：listBackgroundProcesses 携带 projectId——后端按项目形态路由
 *  （ssh 项目读节点注册表，local 读本地表）。 */
export function useConversationAttention(
  conversationId: string | null,
  projectId: string | null,
  enabled: boolean,
  tick: number
): { pendingPlans: number; abnormalProcesses: number } {
  const [attention, setAttention] = useState({ pendingPlans: 0, abnormalProcesses: 0 });
  useEffect(() => {
    if (!enabled || !conversationId) return;
    let alive = true;
    const load = () => {
      void Promise.all([
        fetchDraftPlansForConversation(conversationId).catch(() => []),
        fetchPlansWithPendingRevision(conversationId).catch(() => []),
        listBackgroundProcesses(conversationId, projectId).catch(() => null),
      ]).then(([drafts, revisions, processes]) => {
        if (!alive) return;
        setAttention({
          pendingPlans: (Array.isArray(drafts) ? drafts.length : 0)
            + (Array.isArray(revisions) ? revisions.length : 0),
          abnormalProcesses: (processes ?? []).filter(
            (p) => p.status === 'failed' || p.status === 'orphaned'
          ).length,
        });
      });
    };
    void load();
    return () => {
      alive = false;
    };
  }, [enabled, conversationId, projectId, tick]); // BLOCK-161 W4-1：节拍驱动（5s 档每拍）
  return attention;
}

/** BLOCK-78 P1⑥：终端投影——读既有 terminal:listSessions IPC（BLOCK-54），
 *  只读计数；无会话返回空 → 不渲染。零状态上提。 */
export function useTerminalSessions(
  enabled: boolean,
  tick: number
): Array<{ sessionId: string; pid: number; cwd: string; running: boolean }> {
  const [sessions, setSessions] = useState<Array<{ sessionId: string; pid: number; cwd: string; running: boolean }>>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () => {
      try {
        const bridge = getBridge('terminal');
        void Promise.resolve(bridge?.listSessions?.())
          .then((body) => {
            if (!alive) return;
            setSessions(Array.isArray(body?.sessions) ? body.sessions : []);
          })
          .catch(() => {
            if (alive) setSessions([]);
          });
      } catch {
        if (alive) setSessions([]);
      }
    };
    load();
    return () => {
      alive = false;
    };
  }, [enabled, tick]); // BLOCK-161 W4-1：节拍驱动（5s 档每拍）
  return sessions;
}

/** BLOCK-78 P1④：执行位置标注——ssh 项目一律远程@host；local 项目带
 *  execution_target_id（BLOCK-57 语义）为远程执行，否则本机。 */
export function jobLocationLabel(project: Project | null | undefined, job: ToolJob): string {
  if (project?.workspaceKind === 'ssh') return `远程 · ${project.sshHost || 'SSH'}`;
  if (job.execution_target_id) return '远程执行';
  return '本机';
}

/** BLOCK-78 P1⑩：空任务态按项目资产状态给下一步指引（有数据没会话 → 发起
 *  对话；没数据 → 先上传；其余保持原话）。 */
export function emptyTaskHint(datasets: Dataset[], conversations: ConversationSummary[]): string {
  if (datasets.length === 0) return '还没有数据集——先上传数据，任务从这里开始';
  if (conversations.length === 0) return '发起第一条对话，或从「分析」选择工具开始';
  return '会话任务与后台任务会显示在这里';
}

export function modalityLabel(modality: string): string {
  // BLOCK-83 D1：不再内置领域标签表；仅 'general' 有核心语义，其余原样显示。
  return modality === 'general' ? '通用' : modality;
}

export function agentTaskStatusLabel(status: string): string {
  return {
    pending: '排队中',
    running: '运行中',
    completed: '已完成',
    failed: '失败',
    cancelled: '已取消',
  }[status] || status;
}

export function headText(text: string, max: number): string {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t || '（无描述）';
}

export function formatBytes(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return '未知';
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)} GB`;
  return `${(value / 1024 ** 2).toFixed(0)} MB`;
}

/** stale 读数的观测时间（HH:mm:ss）——诚实呈现「这是历史读数」。 */
export function formatObservedAt(observedAt?: string): string {
  const t = observedAt ? new Date(observedAt) : null;
  return t && !Number.isNaN(t.getTime())
    ? t.toLocaleTimeString('zh-CN', { hour12: false })
    : '未知时间';
}

export function RuntimeStatusChip({
  label,
  runtimeReady,
  serverUp,
  downReason,
}: {
  label: string;
  runtimeReady: boolean;
  /** 独立 HTTP 后端进程是否在线；Python 执行已并入 petri-server（BLOCK-30），
   *  Py chip 不传该 prop，仅展示运行时安装状态。 */
  serverUp?: boolean;
  downReason?: string | null;
}): React.ReactElement {
  const hasServer = serverUp !== undefined;
  const state = !hasServer
    ? runtimeReady ? 'online' : 'missing'
    : serverUp ? 'online' : runtimeReady ? 'offline' : 'missing';
  const stateLabel = !hasServer
    ? runtimeReady ? '运行时就绪' : '运行时未安装'
    : serverUp ? '后端运行中' : runtimeReady ? '后端未启动' : '运行时未安装';
  return (
    <span
      className={styles.workspacePinnedSummaryRuntimeChip}
      data-state={state}
      title={`${label} ${stateLabel}${downReason && serverUp === false ? `：${downReason}` : ''}`}
    >
      <i />
      {label}
    </span>
  );
}

export function workflowStageLabel(stage: string): string {
  return {
    inspect: '检查',
    infer: '识别',
    select: '选择',
    repair: '修复',
    confirm: '确认',
    run: '运行',
    verify: '校验',
    report: '报告',
  }[stage] || stage;
}

export function workflowStatusLabel(status: string): string {
  return {
    pending: '等待中',
    in_progress: '进行中',
    completed: '已完成',
    needs_review: '需检查',
    blocked: '已阻塞',
    failed: '失败',
    cancelled: '已取消',
  }[status] || status;
}

