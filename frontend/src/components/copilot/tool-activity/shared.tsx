import { useEffect, useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import { EXEC_TOOL_NAMES, type ToolActivityItem } from '../toolActivity';

// ANSI CSI 序列（ESC=0x1b 开头）——预编译供输出尾逐行剥离
const ANSI_CSI_RE = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*[A-Za-z]', 'g');

/** UI-316 — agent 管理类工具（子智能体独立标识 + 行内实时状态）。 */
const ACTIVITY_AGENT_TOOLS: ReadonlySet<string> = new Set([
  'spawn_agent',
  'wait_agent',
  'list_agents',
  'interrupt_agent',
  'send_message',
  'followup_task',
]);

/** BLOCK-107 P2b（D4）— 未终结状态：运行中 / 待确认。 */
const RUNNING_STATUSES: ReadonlySet<ToolActivityItem['status']> = new Set([
  'running',
  'awaiting_confirmation',
]);

/** UI-437 v5.16 — 行级复制钮（共享组件）：工具行/簇内思考行/独立思考节点同款。
 *  行尾右侧、悬停显现（is-copied 常显 1.5s）、stopPropagation 不触发行展开；
 *  剪贴板不可用静默失败（内容仍可见可手动选择）。v5.13 布局语义：行头
 *  flex-basis 0 让本钮恒落行尾（不掉行首）。 */
export function RowCopyButton({ text, ariaLabel }: { text: string; ariaLabel?: string }) {
  const [copied, setCopied] = useState(false);
  const label = ariaLabel || '复制该行内容';
  return (
    <button
      type="button"
      className={`sc-tool-row-copy${copied ? ' is-copied' : ''}`}
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        if (!text) return;
        navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }).catch(() => { /* 静默 */ });
      }}
    >
      <Icon name={copied ? 'check' : 'copy'} size={11} />
    </button>
  );
}

/** BLOCK-108 P3 — Qoder 行形态的类别图标与状态词。 */
const QODER_WRITE_TOOLS: ReadonlySet<string> = new Set(['workspace_write', 'workspace_replace']);
const QODER_STATUS_WORD: Record<ToolActivityItem['status'], string> = {
  running: '运行中',
  awaiting_confirmation: '等待确认',
  success: '已运行',
  error: '未果',
  denied: '已拒绝',
};

/** UI-431 P2 — 派发行运行计时：running 时每秒步进（impure Date.now 收进 effect）。 */
function useSubAgentElapsed(startedAt: number | undefined, active: boolean): number | null {
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  useEffect(() => {
    if (!active || !startedAt) return undefined;
    const timer = setInterval(() => setElapsedMs(Date.now() - startedAt), 1000);
    return () => {
      clearInterval(timer);
      setElapsedMs(null);
    };
  }, [startedAt, active]);
  return elapsedMs;
}

/**
 * BLOCK-108 P3 — Qoder 统一单行行式（时间线模式专属）预览源派发。
 */
function previewSourceOf(activity: ToolActivityItem): string {
  const isExec = EXEC_TOOL_NAMES.has(activity.name);
  if (isExec) return (activity.command || activity.actionDetail || '').split('\n')[0] || '';
  return activity.actionDetail || activity.summary || '';
}

/**
 * BLOCK-107 P2c（D4 配套）— 运行中秒表：自「本簇首次被观察到有未终结项」起累计墙钟。
 */
function useRunningElapsed(active: boolean): number | null {
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return undefined;
    // 锚点留在 effect 闭包里：既不在 render 读 ref，也不在 effect 体内同步 setState
    // （两条 react-hooks 编译规则各拦一头）。起点即本次激活，天然不带上一簇的残余。
    const startedAt = Date.now();
    const timer = setInterval(() => setElapsedMs(Date.now() - startedAt), 1000);
    return () => {
      clearInterval(timer);
      setElapsedMs(null);
    };
  }, [active]);
  return elapsedMs;
}

export { ANSI_CSI_RE, ACTIVITY_AGENT_TOOLS, RUNNING_STATUSES, QODER_WRITE_TOOLS, QODER_STATUS_WORD, previewSourceOf, useSubAgentElapsed, useRunningElapsed };
