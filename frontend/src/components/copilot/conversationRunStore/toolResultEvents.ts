/**
 * HOST-REFACTOR-F3 — tool_result event side-effect helpers lifted verbatim out
 * of conversationRunStore.ts. Pure dispatch/record logic: no run-state Maps are
 * owned here, so there is exactly one source of truth in the parent module.
 */
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import { recordConversationFileChange } from '../conversationChangesStore';
import type { ToolResultEvent } from '../copilotClient';

/** BLOCK-31 P2 + BLOCK-34 P3 — workspace mutation / background process broadcasts. */
export function recordWorkspaceMutation(
  conversationId: string,
  projectId: string,
  event: ToolResultEvent,
): void {
  if (
    event.toolResult?.status === 'success' &&
    ['workspace_write', 'workspace_replace', 'workspace_exec'].includes(event.toolResult.tool || event.name)
  ) {
    const writeData = event.toolResult?.data as
      | { path?: unknown; created?: unknown; dryRun?: unknown }
      | undefined;
    if (
      (event.toolResult?.tool === 'workspace_write' || event.toolResult?.tool === 'workspace_replace') &&
      writeData &&
      typeof writeData.path === 'string' &&
      writeData.dryRun !== true
    ) {
      recordConversationFileChange(
        conversationId,
        writeData.path,
        writeData.created === true ? 'created' : 'modified',
        // UI-273 — 执行步骤归属：tool_result 事件携带迭代号与工具名
        {
          iteration: typeof event.iteration === 'number' ? event.iteration : undefined,
          tool: event.toolResult?.tool,
        }
      );
    }
    dispatchPetriEvent(petriEvents.projectWorkspaceChanged, {
      projectId,
      source: 'agent',
    });
  }
}

export function broadcastRunToolResult(
  projectId: string,
  event: ToolResultEvent,
): void {
  if (
    event.name === 'run_tool' &&
    event.toolResult?.status === 'success' &&
    !event.needApproval &&
    event.toolJobId
  ) {
    dispatchPetriEvent(petriEvents.projectOpenResult, {
      toolJobId: event.toolJobId,
      projectId,
    });
  }
}

export function broadcastBackgroundProcess(
  conversationId: string,
  event: ToolResultEvent,
): void {
  // BLOCK-34 P3: 后台进程启动成功 → 通知浮窗自动弹出并轮询日志
  if (
    event.toolResult?.tool === 'workspace_exec_background' &&
    event.toolResult?.status === 'success'
  ) {
    const bgData = event.toolResult?.data as { processId?: unknown } | undefined;
    const processId =
      bgData && typeof bgData.processId === 'string' ? bgData.processId : null;
    if (processId) {
      try {
        dispatchPetriEvent(petriEvents.agentBackgroundProcess, {
          processId,
          conversationId,
        });
      } catch {
        // 事件总线失败不阻塞工具结果处理
      }
    }
  }
}
