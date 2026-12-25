import { useEffect, useState } from 'react';
import { type ToolActivityItem } from '../toolActivity';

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

/** BLOCK-108 P3 — Qoder 行形态的类别图标与状态词。 */
const QODER_WRITE_TOOLS: ReadonlySet<string> = new Set(['workspace_write', 'workspace_replace']);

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

export { ANSI_CSI_RE, ACTIVITY_AGENT_TOOLS, RUNNING_STATUSES, QODER_WRITE_TOOLS, useSubAgentElapsed, useRunningElapsed };
