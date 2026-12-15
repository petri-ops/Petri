export const HOST_RUN_STATE_API_VERSION: 1;
export const RUN_PHASES: readonly [
  'Idle', 'AwaitingModel', 'Streaming', 'SchedulingTools', 'ExecutingTools',
  'Aggregating', 'AwaitingPermission', 'Completing', 'Error', 'Cancelled'
];
export type RunPhase = typeof RUN_PHASES[number];
export const RUN_STATUSES: readonly [
  'idle', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled', 'stalled'
];
export type RunStatus = typeof RUN_STATUSES[number];
export const TERMINAL_RUN_STATUSES: readonly ['completed', 'failed', 'cancelled'];

export interface HostSdkError extends Error {
  name: 'HostSdkError';
  code: string;
  details?: Record<string, unknown>;
  retryable?: boolean;
}

export interface KernelRunEvent {
  source: 'kernel';
  protocolVersion: 1;
  taskId: string;
  seq: number;
  type: string;
  data: Record<string, unknown>;
  ts?: string;
}

export interface HostLocalEventTypeMap {
  approval_requested: { request: Record<string, unknown> };
  approval_resolved: { requestId: string; status: string; reason?: string };
  question_asked: { questionId: string; question: string; options?: unknown[] };
  question_answered: { questionId: string; answer: unknown };
  tool_job_updated: { callId: string; jobId?: string; status: string; [key: string]: unknown };
  artifact_updated: { path: string; [key: string]: unknown };
  stream_disconnected: { reason?: string; lastSeq?: number };
  stream_resumed: { afterSeq: number; lastSeq: number };
  snapshot_required: { reason: 'events_unavailable' | 'cursor_pruned' | 'protocol_gap'; [key: string]: unknown };
}

export type HostLocalEventType = keyof HostLocalEventTypeMap;

export interface HostLocalEvent<K extends HostLocalEventType = HostLocalEventType> {
  source: 'host';
  taskId: string;
  localSeq: number;
  type: K;
  data: HostLocalEventTypeMap[K];
  ts: string;
}

export type RunEvent = KernelRunEvent | HostLocalEvent;

export interface ToolActivityView {
  callId: string;
  tool: string;
  status: 'requested' | 'awaiting_approval' | 'running' | 'succeeded' | 'failed' | 'denied' | 'cancelled' | 'unknown';
  argumentsPreview?: unknown;
  approvalRequestId?: string;
  error?: { code: string; message: string } | null;
  startedAt?: string;
  finishedAt?: string;
  jobId?: string;
}

export interface PendingApprovalView {
  requestId: string;
  toolName: string;
  argsPreview?: unknown;
  reason?: string;
  scope?: string;
  expiresAt?: string;
}

export interface UsageView {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costCNY: number;
  steps?: number;
}

export interface RunSnapshot {
  apiVersion: 1;
  taskId: string;
  phase: RunPhase;
  status: RunStatus;
  terminal: boolean;
  lastKernelSeq: number;
  lastLocalSeq: number;
  pendingApproval: PendingApprovalView | null;
  toolActivities: ToolActivityView[];
  artifacts: Array<{ path: string; [key: string]: unknown }>;
  usage: UsageView;
  output: unknown;
  error: { code: string; message: string; details?: Record<string, unknown> } | null;
  requiresSnapshot?: boolean;
  updatedAt: string;
}

export interface RunStateStoreOptions {
  taskId?: string;
  maxToolActivities?: number;
  clock?: () => Date;
  initialSnapshot?: RunSnapshot;
}

export interface RunStateApplyResult {
  ok: boolean;
  reason?: 'invalid_event' | 'task_mismatch' | 'sequence_gap' | 'stale_seq' | 'terminal';
}

export interface RunStateStore {
  readonly apiVersion: 1;
  apply(event: RunEvent): RunStateApplyResult;
  applyLocal<K extends HostLocalEventType>(
    type: K,
    data: HostLocalEventTypeMap[K],
    options?: { ts?: string; taskId?: string }
  ): HostLocalEvent<K>;
  snapshot(): RunSnapshot;
  subscribe(listener: (snapshot: RunSnapshot) => void): () => void;
  reset(taskId?: string): void;
}

export function createRunStateStore(options?: RunStateStoreOptions): RunStateStore;

export interface RunEventBridgeOptions {
  client: {
    streamTaskEvents(
      taskId: string,
      options: {
        afterSeq?: number;
        onEvent?: (event: { protocolVersion: 1; taskId: string; seq: number; type: string; data: Record<string, unknown>; ts?: string }) => void | Promise<void>;
        signal?: AbortSignal;
        dispatcher?: unknown;
        tools?: Record<string, unknown>;
        reconnect?: { maxAttempts?: number; delayMs?: number };
      }
    ): Promise<unknown>;
  };
  taskId: string;
  store: RunStateStore;
  afterSeq?: number;
  dispatcher?: unknown;
  tools?: Record<string, unknown>;
  signal?: AbortSignal;
  reconnect?: { maxAttempts?: number; delayMs?: number };
  onError?: (error: HostSdkError) => void;
}

export interface RunEventBridge {
  start(): Promise<void>;
  stop(): void;
}

export function createEventBridge(options: RunEventBridgeOptions): RunEventBridge;
