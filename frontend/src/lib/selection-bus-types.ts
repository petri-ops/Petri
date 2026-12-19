import type { AgentSelectionSummary, ArtifactSelection } from '@/lib/artifact-selection';

/**
 * selectionBus 快照类型（独立类型模块）。
 *
 * events.ts 的 payload 表需要引用本类型；若从 selectionBus.ts 引类型，会与
 * selectionBus.ts → events.ts 的运行时依赖形成环（events ↔ selectionBus）。
 * 类型定义外置后：selectionBus → events（值）、events → selection-bus-types（仅类型），无环。
 */

/** 总线快照。`artifactId: ''` 表示尚未绑定活跃 artifact。 */
export interface SelectionBusState {
  artifactId: string;
  revisionId: string | null;
  selection: ArtifactSelection | null;
  /** 恒等 summarizeSelectionForAgent(selection)；selection 为 null 时亦为 null。 */
  agentProjection: AgentSelectionSummary | null;
  /**
   * BLOCK-139 P1 mark-to-entity：当前标记的实体 ID 源列（manifest.idField 词汇）。
   * 随选择写入（写入时经 context 携带）；entityType 不在此重复——沿用
   * selection.entityType 单一词汇。无选择 / 未带上下文的写入 / 换上下文时为 null。
   */
  idField: string | null;
}
