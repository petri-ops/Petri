// ============================================================
// OrchestrationGraph — BLOCK-173 CP-9 编排 DAG 可视化（W3）。
//
// 数据源 = useSubAgentTasksForConversation 的运行快照（单一真相零第二账本）：
//   节点 = 主任务（root）+ 子/孙 agent 任务；边 = parentTaskId 父子链。
// @xyflow/react 只读三 props（不可拖/不可连/不可选），自上而下 fitView。
// 诚实纪律：无子任务 → null（不渲染空画布）；节点文案截断 60 字符。
// ============================================================
import React from 'react';
import { Background, ReactFlow } from '@xyflow/react';
import type { Edge, Node } from '@xyflow/react';
import styles from './OrchestrationGraph.module.css';

export interface OrchestrationTask {
  taskId?: string;
  parentTaskId?: string;
  status: string;
  userContent: string;
}

// BLOCK-521 W1 — 颜色一律走 --petri-* token（BLOCK-413 L-67 棘轮：零内联字面量）。
const STATUS_COLOR: Record<string, string> = {
  running: 'var(--petri-info)',
  done: 'var(--petri-status-success)',
  stopped: 'var(--petri-text-muted)',
  cancelled: 'var(--petri-text-muted)',
  error: 'var(--petri-danger)',
  // item 88 第三波 — wb 状态机五态（§4.4 状态色）：accepted 成功绿 / running 信息蓝 /
  // blocked 阻塞红 / needs-user 等人琥珀 / queued 排队灰。
  accepted: 'var(--petri-status-success)',
  blocked: 'var(--petri-danger)',
  'needs-user': 'var(--petri-warning)',
  queued: 'var(--petri-text-muted)',
};

/** 图例单一真相：与 STATUS_COLOR 共用色表，不再另写一份 hex fallback。 */
const STATUS_LEGEND: ReadonlyArray<{ status: string; label: string }> = [
  { status: 'running', label: '运行中' },
  { status: 'accepted', label: '已验收' },
  { status: 'needs-user', label: '待确认' },
  { status: 'queued', label: '排队中' },
  { status: 'blocked', label: '阻塞·失败' },
];

function shortLabel(content: string): string {
  const firstLine = (content || '').split('\n')[0].trim();
  return firstLine.length > 60 ? firstLine.slice(0, 60) + '…' : firstLine || '(空任务)';
}

/** 把 tasks 快照投影为只读 DAG 节点/边（父→子方向）。 */
export function projectOrchestration(tasks: OrchestrationTask[], rootTaskId: string | null): {
  nodes: Node[];
  edges: Edge[];
} {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  // 无 taskId 的快照无法成节点（防御性过滤；run 快照正常都有 id）
  const knownTasks = tasks.filter((t) => typeof t.taskId === 'string' && t.taskId.length > 0) as Array<
    OrchestrationTask & { taskId: string }
  >;
  const known = new Set(knownTasks.map((t) => t.taskId));

  if (rootTaskId) {
    nodes.push({
      id: rootTaskId,
      position: { x: 0, y: 0 },
      data: { label: '主任务 · root' },
      style: {
        padding: '6px 10px',
        borderRadius: 'var(--petri-radius-md, 6px)',
        border: `1px solid ${STATUS_COLOR.done || 'var(--petri-border)'}`,
        background: 'var(--petri-bg, #fff)',
        color: 'var(--petri-text, #111)',
        fontSize: 'var(--petri-font-size-xs, 11px)',
      },
    });
  }

  // 自上而下简单分层：按父链深度排 y，同层按序排 x。
  const depthOf = new Map<string, number>();
  for (const task of knownTasks) {
    let depth = 1;
    let cursor: string | undefined = task.parentTaskId;
    let guard = 0;
    while (cursor && known.has(cursor) && guard < 8) {
      depth += 1;
      cursor = tasks.find((t) => t.taskId === cursor)?.parentTaskId;
      guard += 1;
    }
    depthOf.set(task.taskId, depth);
  }
  const maxDepth = Math.max(1, ...[...depthOf.values()]);
  const layerWidth = 260;
  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const layer = knownTasks.filter((t) => (depthOf.get(t.taskId) ?? 1) === depth);
    layer.forEach((task, index) => {
      nodes.push({
        id: task.taskId,
        position: { x: index * layerWidth, y: depth * 90 },
        data: { label: shortLabel(task.userContent) },
        style: {
          padding: '6px 10px',
          borderRadius: 'var(--petri-radius-md, 6px)',
          border: `1px solid ${STATUS_COLOR[task.status] || 'var(--petri-border)'}`,
          background: 'var(--petri-bg, #fff)',
          color: 'var(--petri-text, #111)',
          fontSize: 'var(--petri-font-size-xs, 11px)',
          maxWidth: 240,
        },
      });
    });
  }

  for (const task of knownTasks) {
    if (task.parentTaskId && known.has(task.parentTaskId)) {
      edges.push({
        id: `e:${task.parentTaskId}->${task.taskId}`,
        source: task.parentTaskId,
        target: task.taskId,
        animated: task.status === 'running',
        style: { stroke: 'var(--petri-border)' },
      });
    } else if (rootTaskId && !task.parentTaskId) {
      edges.push({ id: `e:${rootTaskId}->${task.taskId}`, source: rootTaskId, target: task.taskId });
    }
  }
  return { nodes, edges };
}

export function OrchestrationGraph({ tasks, rootTaskId }: {
  tasks: OrchestrationTask[];
  rootTaskId: string | null;
}): React.ReactElement | null {
  if (tasks.length === 0) return null;
  const { nodes, edges } = projectOrchestration(tasks, rootTaskId);
  return (
    <div className={styles.orchestrationGraph} data-testid="orchestration-graph">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        fitViewOptions={{ padding: 0.16 }}
        proOptions={{ hideAttribution: true }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
      >
        <Background gap={16} />
      </ReactFlow>
      <div className={styles.legend} data-testid="orchestration-legend">
        {STATUS_LEGEND.map((entry) => (
          <span className={styles.legendItem} key={entry.status}>
            <i style={{ background: STATUS_COLOR[entry.status] }} />
            {entry.label}
          </span>
        ))}
      </div>
    </div>
  );
}
