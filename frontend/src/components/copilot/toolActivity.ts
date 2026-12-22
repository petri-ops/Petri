import type {
  ToolCallEvent,
  ToolOutputEvent,
  ToolResultEvent,
  ToolSideEffects,
  ToolApproval,
  UserQuestion,
} from './copilotClient';
import { dispatchPetriEvent, petriEvents } from '../../lib/events';

export type ToolActivityStatus = 'running' | 'awaiting_confirmation' | 'success' | 'error' | 'denied';

/** BLOCK-33 P3 — 流式输出尾部（内存态，不随会话持久化）。 */
interface ToolActivityOutput {
  tail: string;
  truncated: boolean;
}

/** UI-273 增补 — 写操作（workspace_write / workspace_replace）的逐行改动，随活动落库。 */
type ToolChangeDiffLineType = 'ctx' | 'add' | 'del';

interface ToolChangeDiffHunk {
  oldStart: number;
  newStart: number;
  lines: Array<{ type: ToolChangeDiffLineType; text: string }>;
}

interface ToolActivityChangeDiff {
  added: number;
  removed: number;
  truncated?: boolean;
  hunks: ToolChangeDiffHunk[];
}

function parseChangeDiff(value: unknown): ToolActivityChangeDiff | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const added = typeof raw.added === 'number' && Number.isFinite(raw.added) ? raw.added : 0;
  const removed = typeof raw.removed === 'number' && Number.isFinite(raw.removed) ? raw.removed : 0;
  const hunks = Array.isArray(raw.hunks)
    ? raw.hunks.flatMap((hunk) => {
        if (!hunk || typeof hunk !== 'object') return [];
        const h = hunk as Record<string, unknown>;
        const lines = Array.isArray(h.lines)
          ? h.lines.flatMap((line) => {
              if (!line || typeof line !== 'object') return [];
              const l = line as Record<string, unknown>;
              if (typeof l.text !== 'string' || typeof l.type !== 'string') return [];
              const type: ToolChangeDiffLineType = l.type === 'add' || l.type === 'del' ? l.type : 'ctx';
              return [{ type, text: l.text }];
            })
          : [];
        return [{
          oldStart: typeof h.oldStart === 'number' ? h.oldStart : 1,
          newStart: typeof h.newStart === 'number' ? h.newStart : 1,
          lines,
        }];
      })
    : [];
  return {
    added,
    removed,
    truncated: raw.truncated === true,
    hunks,
  };
}

export interface ToolActivityItem {
  key: string;
  toolJobId?: string;
  toolId?: string;
  callId?: string;
  traceId?: string;
  iteration?: number;
  name: string;
  status: ToolActivityStatus;
  durationMs?: number;
  sourceTruncated?: boolean;
  previewTruncated?: boolean;
  truncated?: boolean;
  terminationReason?: string;
  sideEffects?: ToolSideEffects;
  changeDiff?: ToolActivityChangeDiff;
  summary?: string;
  /** item83 第二轮：失败原因原文（有界），仅在失败活动展示。 */
  message?: string;
  actionLabel: string;
  actionDetail?: string;
  output?: ToolActivityOutput;
  /** UI-315 — exec 类工具的完整命令（bounded 400 字符），驱动对话流内
   *  终端块（$ 命令 + 输出）的渲染；历史消息经 meta.toolActivities 恢复。 */
  command?: string;
  /** UI-315 优化 — 实际使用的 shell（powershell/cmd/bash…），头行展示 */
  shellLabel?: string;
  /** BLOCK-59 P4 — agent 管理工具（spawn/wait/list）结果携带的子 agent
   *  任务 id；活动行据此提供「详情窗」入口（弹出 agent 独立窗）。 */
  agentRunId?: string;
  /** UI-437 v5.6 — 工具返回数据本体（后端 publicData 已界定的 bounded 版本）；
   *  活动行展开时渲染「返回」详情。 */
  resultData?: unknown;
  /** BLOCK-447 — MCP 工具结果携带 _meta.ui.resourceUri 时自动渲染交互页面。 */
  mcpApp?: { serverId: string; uri: string };
  /** BLOCK-243 — 审批卡载荷（toolResult 顶层，独立于 data 截断）。 */
  approval?: ToolApproval;
  /** BLOCK-244 — 结构化提问载荷（toolResult 顶层）。 */
  question?: UserQuestion;
  /** BLOCK-247（Q2b）— 联网结果的来源标签（域名/来源主机名）。
   *  治理透明：结论从哪个网来的必须一眼可见，不能只留一句「已检索」。 */
  sourceLabel?: string;
}

/** BLOCK-447 — 从工具结果（顶层 ui 或 data.ui）提取 MCP App 描述。 */
function parseMcpAppFromResult(result: unknown): ToolActivityItem['mcpApp'] {
  if (!result || typeof result !== 'object') return undefined;
  const row = result as Record<string, unknown>;
  const data = row.data && typeof row.data === 'object'
    ? (row.data as Record<string, unknown>).ui
    : undefined;
  for (const candidate of [row.ui, data]) {
    if (!candidate || typeof candidate !== 'object') continue;
    const item = candidate as Record<string, unknown>;
    if (typeof item.serverId === 'string' && item.serverId
      && typeof item.uri === 'string' && item.uri && item.uri.length <= 2048) {
      return { serverId: item.serverId, uri: item.uri };
    }
  }
  return undefined;
}

const ACTIVITY_STATUSES: ToolActivityStatus[] = [
  'running',
  'awaiting_confirmation',
  'success',
  'error',
  'denied',
];

function parseToolApproval(value: unknown): ToolApproval | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  if (typeof raw.guardKey !== 'string' || raw.guardKey === '') return undefined;
  // 后端单一构造（tool-events.approvalPayload），前端只做存在性边界检查。
  return { ...(value as ToolApproval), guardKey: raw.guardKey };
}

function parseUserQuestion(value: unknown): UserQuestion | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  if (typeof raw.questionId !== 'string' || raw.questionId === '') return undefined;
  return value;
}

/** Restore only the safe, bounded activity shape persisted with a message. */
export function restoreToolActivities(value: unknown): ToolActivityItem[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 100).flatMap((item, index) => {
    if (!item || typeof item !== 'object') return [];
    const raw = item as Record<string, unknown>;
    const name = typeof raw.name === 'string' ? raw.name : '';
    const status = typeof raw.status === 'string' && ACTIVITY_STATUSES.includes(raw.status as ToolActivityStatus)
      ? raw.status as ToolActivityStatus
      : null;
    if (!name || !status) return [];
    const durationMs = typeof raw.durationMs === 'number' && Number.isFinite(raw.durationMs)
      ? raw.durationMs
      : undefined;
    const sideEffects = raw.sideEffects && typeof raw.sideEffects === 'object'
      ? raw.sideEffects as ToolSideEffects
      : undefined;
    return [{
      key: typeof raw.key === 'string' ? raw.key : `restored:${index}:${name}`,
      toolJobId: typeof raw.toolJobId === 'string' ? raw.toolJobId : undefined,
      toolId: typeof raw.toolId === 'string' ? raw.toolId : undefined,
      callId: typeof raw.callId === 'string' ? raw.callId : undefined,
      traceId: typeof raw.traceId === 'string' ? raw.traceId : undefined,
      iteration: typeof raw.iteration === 'number' && Number.isFinite(raw.iteration)
        ? raw.iteration
        : undefined,
    name,
    status,
    durationMs,
    sourceTruncated: typeof raw.sourceTruncated === 'boolean' ? raw.sourceTruncated : undefined,
    previewTruncated: typeof raw.previewTruncated === 'boolean' ? raw.previewTruncated : undefined,
    truncated: typeof raw.truncated === 'boolean' ? raw.truncated : undefined,
    terminationReason: typeof raw.terminationReason === 'string' ? raw.terminationReason : undefined,
    sideEffects,
    changeDiff: parseChangeDiff(raw.changeDiff),
    summary: typeof raw.summary === 'string' ? raw.summary : undefined,
    message: typeof raw.message === 'string' ? raw.message : undefined,
    actionLabel: typeof raw.actionLabel === 'string' ? raw.actionLabel : '已调用',
    actionDetail: typeof raw.actionDetail === 'string' ? raw.actionDetail : undefined,
    // UI-315 — 终端块恢复：完整命令 + 流式输出尾部（均为有界形状）
    command: typeof raw.command === 'string' ? raw.command.slice(0, COMMAND_MAX_CHARS) : undefined,
    output: (() => {
      const out = raw.output;
      if (!out || typeof out !== 'object') return undefined;
      const tail = typeof (out as Record<string, unknown>).tail === 'string'
        ? (out as Record<string, unknown>).tail as string
        : '';
      if (!tail) return undefined;
      return {
        tail: tail.slice(0, OUTPUT_TAIL_CHARS),
        truncated: (out as Record<string, unknown>).truncated === true,
      };
    })(),
    shellLabel: typeof raw.shellLabel === 'string' ? raw.shellLabel.slice(0, 24) : undefined,
    // BLOCK-247（Q2b）— 联网结果的来源标签（历史恢复时随 meta 一起回来；
    // 旧记录没有该字段时按 resultData 重新派生，避免重载后来源标签消失）
    sourceLabel: (typeof raw.sourceLabel === 'string' ? raw.sourceLabel.slice(0, 160) : undefined)
      || deriveSourceLabel(name, 'resultData' in raw ? raw.resultData : undefined),
    agentRunId: typeof raw.agentRunId === 'string' ? raw.agentRunId : undefined,
    // UI-437 v5.6 — 结果数据本体（后端 publicData 已界定的有界形状）随 meta 恢复
    resultData: 'resultData' in raw ? raw.resultData : undefined,
    approval: parseToolApproval(raw.approval),
    question: parseUserQuestion(raw.question),
    }];
  });
}

function legacyKey(name: string, traceId?: string): string {
  return `${traceId || 'legacy'}:${name}`;
}

function callKey(event: ToolCallEvent): string {
  return event.callId || legacyKey(event.name, event.traceId);
}

function compactDetail(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (!normalized) return undefined;
  return normalized.length > 140 ? `${normalized.slice(0, 137)}…` : normalized;
}

/** UI-315 — exec 类工具名单（对话流内以终端块呈现：$ 命令 + 输出）。 */
export const EXEC_TOOL_NAMES: ReadonlySet<string> = new Set([
  'workspace_exec',
  'workspace_exec_background',
]);

const COMMAND_MAX_CHARS = 400;

function execCommand(name: string, args: Record<string, unknown> = {}): string | undefined {
  if (!EXEC_TOOL_NAMES.has(name)) return undefined;
  const command = typeof args.command === 'string' ? args.command.trim() : '';
  if (!command) return undefined;
  return command.length > COMMAND_MAX_CHARS ? `${command.slice(0, COMMAND_MAX_CHARS)}…` : command;
}

/** Convert tool arguments into a safe, user-facing Codex-style activity line. */
/** UI-437 v5.4 — 未登记工具的参数摘要兜底：key=值 · …（单键截 40 字，最多 3 键）。 */
function summarizeArgsDetail(args: Record<string, unknown> = {}): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(args)) {
    let rendered: string;
    if (typeof value === 'string') {
      rendered = value.replace(/\s+/g, ' ').trim();
    } else if (value == null) {
      rendered = '';
    } else {
      try {
        rendered = JSON.stringify(value).replace(/\s+/g, ' ');
      } catch {
        rendered = '';
      }
    }
    if (!rendered) continue;
    parts.push(`${key}=${rendered.slice(0, 40)}`);
    if (parts.length >= 3) break;
  }
  return parts.join(' · ');
}
/** 仅取自有可枚举键（外部输入键名不触发原型链读取）。 */
const ownValue = <T>(obj: Readonly<Record<string, T>>, key: string): T | undefined => Object.entries(obj).find(([k]) => k === key)?.[1];
import { TOOL_ACTIVITY_VERBS } from './toolActivityMaps';
export { TOOL_ACTIVITY_ICONS } from './toolActivityMaps';

export function summarizeToolCall(
  name: string,
  args: Record<string, unknown> = {}
): { actionLabel: string; actionDetail?: string } {
  const result = summarizeToolCallSwitch(name, args);
  // UI-437 v5.18 — 标签唯一真源 = TOOL_ACTIVITY_VERBS（与后端注册表同构）
  const verb = ownValue(TOOL_ACTIVITY_VERBS, name);
  return verb ? { ...result, actionLabel: verb } : result;
}

/**
 * BLOCK-247（Q2b）— 从工具结果派生来源标签（前端兜底；后端顶层 sourceLabel 优先）。
 * 只取主机名，不取正文：来源要可核，内容要看「返回」详情。
 */
export function deriveSourceLabel(name: string, data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const record = data as Record<string, unknown>;
  if (name === 'web_fetch') {
    const source = typeof record.source === 'string' ? record.source.trim() : '';
    return source ? source.slice(0, 120) : undefined;
  }
  if (name === 'web_search') {
    if (!Array.isArray(record.results)) return undefined;
    const hosts: string[] = [];
    for (const row of record.results) {
      const host = row && typeof row === 'object' && typeof (row as Record<string, unknown>).source === 'string'
        ? String((row as Record<string, unknown>).source).trim()
        : '';
      if (host && !hosts.includes(host)) hosts.push(host);
      if (hosts.length >= 3) break;
    }
    return hosts.length > 0 ? hosts.join('、').slice(0, 160) : undefined;
  }
  return undefined;
}

function summarizeToolCallSwitch(
  name: string,
  args: Record<string, unknown> = {}
): { actionLabel: string; actionDetail?: string } {
  switch (name) {
    case 'workspace_exec':
      return { actionLabel: '已运行', actionDetail: compactDetail(args.command) || '命令' };
    // UI-437 v5.18 — 高频工具定制宾语（参数摘要太噪的工具给固定宾语）：
    case 'knowledge_search':
      return { actionLabel: TOOL_ACTIVITY_VERBS.knowledge_search, actionDetail: compactDetail(args.query) || '知识空间' };
    case 'todo_write':
      return { actionLabel: TOOL_ACTIVITY_VERBS.todo_write, actionDetail: '任务清单' };
    case 'spawn_agent':
      return { actionLabel: TOOL_ACTIVITY_VERBS.spawn_agent, actionDetail: compactDetail(args.task) || '子智能体' };
    case 'followup_task':
      return { actionLabel: TOOL_ACTIVITY_VERBS.followup_task, actionDetail: compactDetail(args.task) || '后续任务' };
    case 'send_message':
      return { actionLabel: TOOL_ACTIVITY_VERBS.send_message, actionDetail: compactDetail(args.agentId) || '子智能体' };
    case 'wait_agent':
    case 'interrupt_agent':
      return { actionLabel: ownValue(TOOL_ACTIVITY_VERBS, name) || '', actionDetail: compactDetail(args.agentId) || '子智能体' };
    case 'list_agents':
      return { actionLabel: TOOL_ACTIVITY_VERBS.list_agents, actionDetail: '子智能体' };
    case 'resident_task_create':
      return { actionLabel: TOOL_ACTIVITY_VERBS.resident_task_create, actionDetail: compactDetail(args.command) || '常驻任务' };
    case 'search':
      return { actionLabel: TOOL_ACTIVITY_VERBS.search, actionDetail: compactDetail(args.q) || '网络' };
    case 'read_page':
      return { actionLabel: TOOL_ACTIVITY_VERBS.read_page, actionDetail: compactDetail(args.url) || '网页' };
    // BLOCK-247（Q2b）— 联网两件：宾语带来源线索（检索词 / 目标 URL）
    case 'web_search':
      return { actionLabel: TOOL_ACTIVITY_VERBS.web_search, actionDetail: compactDetail(args.query) || '网络' };
    case 'web_fetch':
      return { actionLabel: TOOL_ACTIVITY_VERBS.web_fetch, actionDetail: compactDetail(args.url) || '网页' };
    case 'read_image':
      return { actionLabel: TOOL_ACTIVITY_VERBS.read_image, actionDetail: compactDetail(args.filePath || args.toolJobId) || '图像' };
    case 'delegate_to_petri_node':
      return { actionLabel: TOOL_ACTIVITY_VERBS.delegate_to_petri_node, actionDetail: compactDetail(args.task) || '协作节点' };
      case 'federation_list_peers':
        return { actionLabel: TOOL_ACTIVITY_VERBS.federation_list_peers, actionDetail: '联邦节点' };
      case 'skill_discover':
        return { actionLabel: TOOL_ACTIVITY_VERBS.skill_discover, actionDetail: compactDetail(args?.categoryFilter) || '技能台' };
      case 'skill_get':
        return { actionLabel: TOOL_ACTIVITY_VERBS.skill_get, actionDetail: compactDetail(args?.name) || '技能手册' };
    case 'workspace_read': {
      const path = compactDetail(args.path) || '文件';
      const start = Number.isInteger(args.startLine) ? ` · 第 ${Number(args.startLine)} 行起` : '';
      return { actionLabel: '已读取', actionDetail: `${path}${start}` };
    }
    case 'workspace_list':
      return { actionLabel: '已读取', actionDetail: `目录 ${compactDetail(args.path) || '.'}` };
    case 'workspace_find':
      return { actionLabel: '已查找', actionDetail: compactDetail(args.pattern) || '文件' };
    case 'workspace_search':
      return { actionLabel: '已搜索', actionDetail: compactDetail(args.query) || '文本' };
    case 'workspace_write':
    case 'workspace_replace':
      return { actionLabel: '已修改', actionDetail: compactDetail(args.path) || '文件' };
    case 'run_tool':
      return { actionLabel: '已运行', actionDetail: compactDetail(args.toolId) || '分析工具' };
    case 'system_info':
      // BLOCK-33 P1 — 环境自省：只读、无参数
      return { actionLabel: '已查询', actionDetail: '系统环境' };
    default: {
      // UI-437 v5.18 — 已登记工具：动词取注册表、detail 用参数摘要（无工具名
      // 前缀，与登记工具同构）；未登记（MCP/插件动态工具）保持
      // 「已调用 name（参数摘要）」兜底。
      const verb = ownValue(TOOL_ACTIVITY_VERBS, name);
      const detail = summarizeArgsDetail(args);
      if (verb) return { actionLabel: verb, actionDetail: detail || name };
      return { actionLabel: '已调用', actionDetail: detail ? `${name}（${detail}）` : name };
    }
  }
}

function nextLegacyCallKey(current: ToolActivityItem[], event: ToolCallEvent): string {
  const base = callKey(event);
  const occurrence = current.filter((item) => item.key === base || item.key.startsWith(`${base}:`)).length + 1;
  return `${base}:${occurrence}`;
}

function resultKey(event: ToolResultEvent): string {
  const result = event.toolResult;
  return result?.callId || legacyKey(result?.tool || event.name, result?.traceId);
}

export function mergeToolCallActivity(
  current: ToolActivityItem[],
  event: ToolCallEvent
): ToolActivityItem[] {
  const baseKey = callKey(event);
  const index = current.findIndex((item) => item.key === baseKey);
  const currentItem = index >= 0 ? current.at(index) : undefined;
  if (currentItem) {
    // Structured task-mode SSE can replay a call after its result. Never
    // downgrade a terminal item back to running when that happens.
    if (event.callId && currentItem.status !== 'running') return current;
    if (currentItem.status === 'running') {
      const next = current.slice();
      next.splice(index, 1, {
        ...currentItem,
        callId: event.callId || currentItem.callId,
        traceId: event.traceId || currentItem.traceId,
        name: event.name,
        command: execCommand(event.name, event.args) || currentItem.command,
        ...summarizeToolCall(event.name, event.args),
      });
      return next;
    }
  }
  const key = event.callId ? baseKey : nextLegacyCallKey(current, event);
  return [
    ...current,
    {
      key,
      callId: event.callId,
      traceId: event.traceId,
      iteration: event.iteration,
      name: event.name,
      status: 'running',
      command: execCommand(event.name, event.args),
      ...summarizeToolCall(event.name, event.args),
    },
  ];
}

function inferLegacyStatus(event: ToolResultEvent): ToolActivityStatus {
  return /^错误[:：]/.test(event.summary || '') || Boolean(event.actError)
    ? 'error'
    : 'success';
}

// BLOCK-33 P3 — 活动条内保留的输出尾部上限；更早内容折叠为前导省略号。
const OUTPUT_TAIL_CHARS = 2000;

/**
 * 把 tool_output 增量并入对应工具活动项（按 callId 关联）。
 * 无匹配活动项时挂到最新的同工具 running 项；仍无则忽略（迟到/乱序输出）。
 */
export function mergeToolOutputActivity(
  current: ToolActivityItem[],
  event: ToolOutputEvent
): ToolActivityItem[] {
  if (!event.text) return current;
  const baseKey = event.callId || legacyKey(event.name, event.traceId);
  let index = current.findIndex((item) => item.key === baseKey);
  if (index < 0) {
    for (let i = current.length - 1; i >= 0; i -= 1) {
      const candidate = current.at(i);
      if (candidate && candidate.name === event.name && candidate.status === 'running') {
        index = i;
        break;
      }
    }
  }
  if (index < 0) return current;
  const existing = current.at(index);
  if (!existing) return current;
  const previous = existing.output?.tail || '';
  let tail = previous + event.text;
  if (tail.length > OUTPUT_TAIL_CHARS) {
    tail = `…${tail.slice(-(OUTPUT_TAIL_CHARS - 1))}`;
  }
  const next = current.slice();
  next.splice(index, 1, {
    ...existing,
    output: {
      tail,
      truncated: Boolean(existing.output?.truncated) || event.truncated === true,
    },
  });
  return next;
}
// BLOCK-342 切片6 交接 — svg_edit propose 实时结果 → 编辑器提案幽灵（petri:svg-proposal）。
// 仅实时 merge 路径派发（历史恢复走 restoreToolActivities 不经过此处——历史提案不自动弹 ghost）；
// callId 去重 FIFO 防重复派发/防膨胀。
const SVG_PROPOSAL_SENT = new Set<string>();

function maybeDispatchSvgProposal(
  name: string,
  callId: string | undefined,
  resultData: Record<string, unknown> | undefined,
): void {
  if (name !== 'svg_edit' || !resultData || resultData.propose !== true) return;
  const markup = resultData.previewMarkup;
  const ops = resultData.ops;
  if (typeof markup !== 'string' || markup === '' || !Array.isArray(ops) || ops.length === 0) return;
  const beforeSha = typeof resultData.beforeSha256 === 'string' ? resultData.beforeSha256 : '';
  const dedupKey = callId || `sha:${beforeSha.slice(0, 16)}`;
  if (SVG_PROPOSAL_SENT.has(dedupKey)) return;
  SVG_PROPOSAL_SENT.add(dedupKey);
  if (SVG_PROPOSAL_SENT.size > 200) {
    const oldest = SVG_PROPOSAL_SENT.values().next().value;
    if (oldest !== undefined) SVG_PROPOSAL_SENT.delete(oldest);
  }
  dispatchPetriEvent(petriEvents.svgProposal, {
    path: typeof resultData.filePath === 'string' ? resultData.filePath : '',
    previewMarkup: markup,
    ops: ops as Array<Record<string, unknown>>,
    source: 'chat:svg_edit',
  });
}

/** BLOCK-344 P3 — model3d_propose 实时结果 → 3D 工作台提案幽灵（同 svg 先例：仅实时路径+去重）。 */
const MODEL3D_PROPOSAL_SENT = new Set<string>();

function maybeDispatchModel3dProposal(
  name: string,
  callId: string | undefined,
  resultData: Record<string, unknown> | undefined,
): void {
  if (name !== 'model3d_propose' || !resultData || resultData.proposal !== true) return;
  const ops = resultData.operations;
  if (!Array.isArray(ops) || ops.length === 0) return;
  const scene = resultData.scene;
  if (!scene || typeof scene !== 'object') return;
  const dedupKey = callId || `sha:${typeof resultData.beforeHash === 'string' ? resultData.beforeHash.slice(0, 16) : ''}`;
  if (MODEL3D_PROPOSAL_SENT.has(dedupKey)) return;
  MODEL3D_PROPOSAL_SENT.add(dedupKey);
  if (MODEL3D_PROPOSAL_SENT.size > 200) {
    const oldest = MODEL3D_PROPOSAL_SENT.values().next().value;
    if (oldest !== undefined) MODEL3D_PROPOSAL_SENT.delete(oldest);
  }
  dispatchPetriEvent(petriEvents.model3dProposal, {
    path: typeof resultData.path === 'string' ? resultData.path : 'model3d/scene.scene3d.json',
    scene,
    operations: ops as Array<Record<string, unknown>>,
    beforeHash: typeof resultData.beforeHash === 'string' ? resultData.beforeHash : '',
    afterHash: typeof resultData.afterHash === 'string' ? resultData.afterHash : '',
    source: 'chat:model3d_propose',
  });
}

export function mergeToolResultActivity(
  current: ToolActivityItem[],
  event: ToolResultEvent
): ToolActivityItem[] {
  const result = event.toolResult;
  const name = result?.tool || event.name;
  const key = resultKey(event);
  let index = current.findIndex((item) => item.key === key);

  // Legacy events have no callId. Correlate them with the newest running call
  // of the same tool instead of creating duplicate rows.
  if (!result?.callId && index < 0) {
    for (let i = current.length - 1; i >= 0; i -= 1) {
      const candidate = current.at(i);
      if (candidate && candidate.name === name && candidate.status === 'running') {
        index = i;
        break;
      }
    }
  }

  const fallbackAction = summarizeToolCall(name);
  // BLOCK-59 P4 — agent 管理工具结果携带 agentId（子 agent 任务 id），
  // 提取供活动行「详情窗」入口；其余工具 / 既有值原样保留。
  const resultData = result?.data as Record<string, unknown> | undefined;
  maybeDispatchSvgProposal(name, result?.callId, resultData);
  maybeDispatchModel3dProposal(name, result?.callId, resultData);
  // UI-315 优化 — exec 结果携带实际使用的 shell 可执行路径，派生短标签
  const resultShellLabel = (() => {
    const shell = resultData && typeof resultData.shell === 'string' ? resultData.shell : '';
    if (!shell) return undefined;
    const base = shell.split(/[\\/|]/).pop() || shell;
    const lower = base.toLowerCase().replace(/\.exe$/, '');
    if (lower === 'cmd') return 'cmd';
    if (lower.startsWith('powershell') || lower === 'pwsh') return 'powershell';
    if (lower === 'wsl') return 'wsl';
    return lower.slice(0, 16);
  })();
  const resultAgentRunId =
    (name === 'spawn_agent' || name === 'wait_agent' || name === 'list_agents') &&
    resultData &&
    typeof resultData.agentId === 'string'
      ? resultData.agentId
      : undefined;
  const existingItem = index >= 0 ? current.at(index) : undefined;
  const item: ToolActivityItem = {
    key: existingItem ? existingItem.key : key,
    toolJobId: event.toolJobId || existingItem?.toolJobId,
    toolId: event.toolId || existingItem?.toolId,
    callId: result?.callId || existingItem?.callId,
    traceId: result?.traceId || existingItem?.traceId,
    iteration: event.iteration || existingItem?.iteration,
    name,
    status: result?.terminationReason === 'approval_required'
      ? 'awaiting_confirmation'
      : result?.status || inferLegacyStatus(event),
    durationMs: result?.durationMs,
    sourceTruncated: result?.sourceTruncated,
    previewTruncated: result?.previewTruncated,
    truncated: result?.truncated,
    terminationReason: result?.terminationReason,
    sideEffects: result?.sideEffects,
    changeDiff: parseChangeDiff(result?.changeDiff),
    summary: event.summary,
    message: typeof event.message === 'string' ? event.message : undefined,
    // BLOCK-33 P3 — tool_result 合并时保留运行期累积的流式输出尾部
    output: existingItem?.output,
    // UI-315 优化 — exec 终端块：完整命令 + shell 标签（result 事件 data.shell 派生）
    command: existingItem?.command,
    shellLabel: (result && result.shellLabel) || resultShellLabel || existingItem?.shellLabel,
    // BLOCK-247（Q2b）— 联网来源标签：后端顶层下发（结果多时被 publicData 换 preview 也不丢）
    sourceLabel: (result && typeof result.sourceLabel === 'string' ? result.sourceLabel : undefined)
      || deriveSourceLabel(name, result?.data)
      || existingItem?.sourceLabel,
    actionLabel: existingItem ? existingItem.actionLabel : fallbackAction.actionLabel,
    actionDetail: existingItem ? existingItem.actionDetail : fallbackAction.actionDetail,
    agentRunId: resultAgentRunId || existingItem?.agentRunId,
    // UI-437 v5.6 — 结果数据本体（后端 publicData 已界定的 bounded 版本），供展开详情
    // UI-437 v5.6 修复 — resultData 是本次结果新到的数据，不能走「保留旧值」分支
    resultData: result?.data,
    mcpApp: parseMcpAppFromResult(result),
    // BLOCK-243 — 审批卡载荷（顶层，独立于 data 截断）；旧事件无该字段时保留既有值
    approval: parseToolApproval(result?.approval) ?? existingItem?.approval,
    // BLOCK-244 — 结构化提问载荷（回答事件会用同一 callId 覆盖）
    question: parseUserQuestion(result?.question) ?? existingItem?.question,
  };

  if (!existingItem) return [...current, item];
  const next = current.slice();
  next.splice(index, 1, { ...existingItem, ...item });
  return next;
}
export function formatToolDuration(durationMs?: number): string | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) return null;
  if (durationMs < 1000) return `${Math.round(durationMs)} ms`;
  const seconds = durationMs / 1000;
  if (seconds < 60) return `${seconds.toFixed(durationMs < 10_000 ? 1 : 0)} s`;
  const roundedSeconds = Math.round(seconds);
  const minutes = Math.floor(roundedSeconds / 60);
  const remainingSeconds = roundedSeconds % 60;
  if (minutes < 60) return `${minutes}m ${remainingSeconds}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

export function formatToolSideEffects(sideEffects?: ToolSideEffects): string | null {
  if (!sideEffects || sideEffects.type === 'none') return null;
  const resources = sideEffects.resources.length > 0
    ? ` · ${sideEffects.resources.join(', ')}`
    : '';
  return `${sideEffects.type} · ${sideEffects.riskTier}${resources}`;
}

/** UI-383 — 常规只读工具：成功时折叠为汇总行（错误/运行中/等待确认仍独立可见）。 */
const ROUTINE_READ_TOOLS: ReadonlySet<string> = new Set([
  'workspace_read',
  'workspace_list',
  'workspace_find',
  'workspace_search',
  'system_info',
]);

function isRoutineReadActivity(activity: ToolActivityItem): boolean {
  return ROUTINE_READ_TOOLS.has(activity.name) && activity.status === 'success';
}

export interface ToolActivityGroup {
  kind: 'activity' | 'routine';
  items: ToolActivityItem[];
}

/**
 * UI-383 — 连续的常规只读成功项归并为一组（同迭代内；跨迭代/遇非常规项即断开）。
 * 折叠渲染阈值（≥3 项）由视图层决定。
 */
export function groupToolActivities(activities: ToolActivityItem[]): ToolActivityGroup[] {
  const groups: ToolActivityGroup[] = [];
  let current: ToolActivityGroup | null = null;
  let currentIteration: number | undefined;
  for (const activity of activities) {
    const routine = isRoutineReadActivity(activity);
    const iterChanged = activity.iteration !== currentIteration;
    if (routine && current && current.kind === 'routine' && !iterChanged) {
      current.items.push(activity);
      continue;
    }
    currentIteration = activity.iteration;
    current = { kind: routine ? 'routine' : 'activity', items: [activity] };
    groups.push(current);
  }
  return groups;
}

