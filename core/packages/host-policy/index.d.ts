export const HOST_POLICY_API_VERSION: 1;
export const POLICY_DECISIONS: readonly ['allow', 'approval', 'deny'];
export type PolicyDecisionValue = typeof POLICY_DECISIONS[number];
export const POLICY_RULE_ACTIONS: readonly ['allow', 'ask', 'deny', 'observe'];
export type PolicyRuleAction = typeof POLICY_RULE_ACTIONS[number];
export const APPROVAL_STATUSES: readonly ['pending', 'approved', 'denied', 'expired', 'cancelled'];
export type ApprovalStatus = typeof APPROVAL_STATUSES[number];
export const APPROVAL_SCOPES: readonly ['once', 'task', 'always'];
export type ApprovalScope = typeof APPROVAL_SCOPES[number];
export const TRUST_LEVELS: readonly ['inherit', 'trusted', 'untrusted'];
export type TrustLevel = typeof TRUST_LEVELS[number];
export const ACCESS_MODES: readonly ['read', 'plan', 'workspace-write', 'full'];
export type AccessMode = typeof ACCESS_MODES[number];

export type ToolRiskTier = 'R0' | 'R1' | 'R2' | 'R3';
export type ToolSideEffect = 'none' | 'state-write' | 'workspace-write' | 'execution' | 'external-request';

export interface HostSdkError extends Error {
  name: 'HostSdkError';
  code: string;
  details?: Record<string, unknown>;
  retryable?: boolean;
}
export interface HostLogger {
  debug?(message: string, meta?: Record<string, unknown>): void;
  info?(message: string, meta?: Record<string, unknown>): void;
  warn?(message: string, meta?: Record<string, unknown>): void;
  error?(message: string, meta?: Record<string, unknown>): void;
}

export interface PolicyRule {
  id: string;
  priority?: number;
  match: {
    toolName?: string | string[];
    capability?: string | string[];
    riskTier?: ToolRiskTier[];
    sideEffect?: ToolSideEffect[];
    readOnly?: boolean;
  };
  action: PolicyRuleAction;
  reason?: string;
  requireApprovalScope?: ApprovalScope;
  inputEditable?: boolean;
}
export interface PolicyInput {
  taskId?: string;
  tool: {
    name: string;
    manifest?: Record<string, unknown>;
    contract?: {
      capability?: string;
      readOnly?: boolean;
      destructive?: boolean;
      needsApproval?: boolean;
      riskTier?: ToolRiskTier;
      sideEffect?: ToolSideEffect;
    };
  };
  args: Record<string, unknown>;
  context?: {
    grantedPermissions?: readonly string[];
    accessMode?: AccessMode;
    trustLevel?: TrustLevel;
    workspaceId?: string;
    metadata?: Record<string, unknown>;
  };
}
export interface PolicyDecision {
  decision: PolicyDecisionValue;
  reason: string;
  code: string;
  observation?: boolean;
  matchedRuleId?: string;
  risk?: {
    capability: string;
    readOnly: boolean;
    destructive: boolean;
    riskTier: ToolRiskTier;
    sideEffect: ToolSideEffect;
  };
  approval?: {
    required: true;
    scope?: ApprovalScope;
    ttlMs?: number;
    editable?: boolean;
    guardKey?: string;
  };
}
export interface ExecutionAdmissionOptions {
  mode?: 'observe' | 'enforce';
  ttlMs?: number;
  clock?: () => Date | number;
}
export interface ExecutionToken {
  v: 1;
  taskId: string;
  fingerprint: string;
  ctxSnapshotHash: string;
  expiresAt: number;
  nonce: string;
}
export interface ExecutionAdmissionService {
  readonly mode: 'observe' | 'enforce';
  readonly ttlMs: number;
  issue(input: { taskId: string; fingerprint: string; ctxSnapshot?: Record<string, unknown>; ttlMs?: number }): { token: ExecutionToken; tokenHash: string };
  consume(input: {
    token: ExecutionToken;
    taskId?: string;
    fingerprint?: string;
    ctxSnapshot?: Record<string, unknown>;
    expect?: { taskId?: string; fingerprint?: string; ctxSnapshot?: unknown };
  }): { ok: boolean; mode: 'observe' | 'enforce'; verdict: boolean; reason: string; tokenHash?: string; detail?: Record<string, unknown> };
  inspect(input: { token: ExecutionToken; taskId?: string; fingerprint?: string; ctxSnapshot?: Record<string, unknown> }): { ok: boolean; reason: string; detail?: Record<string, unknown> };
}
export function createExecutionAdmissionService(options?: ExecutionAdmissionOptions): ExecutionAdmissionService;

export interface PolicyEngineOptions {
  rules?: readonly PolicyRule[];
  defaultDecision?: 'allow' | 'approval' | 'deny';
  defaultApprovalTtlMs?: number;
  admission?: ExecutionAdmissionOptions;
  clock?: () => Date | number;
  onDecision?: (record: { at: string; input: PolicyInput; decision: PolicyDecision }) => void | Promise<void>;
  logger?: HostLogger;
}
export interface HostPolicyEngine {
  readonly apiVersion: 1;
  decide(input: PolicyInput): PolicyDecision;
  evaluate(input: PolicyInput): { decision: PolicyDecisionValue; reason: string };
  readonly admission: ExecutionAdmissionService;
}
export function createPolicyEngine(options?: PolicyEngineOptions): HostPolicyEngine;
export function applyTrustCeiling(accessMode: AccessMode | string, level: TrustLevel | string): AccessMode | string;

export interface ApprovalRequestInput {
  taskId: string;
  toolName: string;
  args: Record<string, unknown>;
  fingerprint?: string;
  guardKey?: string;
  scope?: ApprovalScope;
  ttlMs?: number;
  inputEditable?: boolean;
  context?: Record<string, unknown>;
  capability?: string;
  riskTier?: ToolRiskTier;
  sideEffect?: ToolSideEffect;
}
export interface ApprovalRequest {
  requestId: string;
  taskId: string;
  toolName: string;
  fingerprint: string;
  effectiveFingerprint: string;
  originalArgs: Record<string, unknown>;
  effectiveArgs: Record<string, unknown>;
  guardKey: string | null;
  scope: ApprovalScope;
  status: ApprovalStatus;
  inputEditable: boolean;
  createdAt: string;
  expiresAt: string;
  decidedAt?: string;
  decision?: 'approved' | 'denied';
  decisionReason?: string;
  decidedBy?: string | null;
  context?: Record<string, unknown>;
  updatedInput?: Record<string, unknown>;
}
export interface ApprovalPresentation {
  requestId: string;
  taskId: string;
  toolName: string;
  argsPreview: Record<string, unknown> | string;
  argsTruncated?: boolean;
  reason: string;
  risk?: PolicyDecision['risk'];
  scope: ApprovalScope;
  inputEditable: boolean;
  expiresAt: string;
  pendingCount?: number;
}
export interface ApprovalPresenter {
  requestApproval(input: ApprovalPresentation, signal?: AbortSignal): Promise<{
    approved: boolean;
    reason?: string;
    actor?: string;
    updatedInput?: Record<string, unknown>;
  }>;
}
export interface ApprovalStore {
  save(request: ApprovalRequest): void | Promise<void>;
  get(requestId: string): ApprovalRequest | null | Promise<ApprovalRequest | null>;
  listPending(taskId?: string): ApprovalRequest[] | Promise<ApprovalRequest[]>;
  delete?(requestId: string): void | Promise<void>;
  clearTask?(taskId: string): void | Promise<void>;
}
export interface ApprovalEvent {
  type: 'approval_requested' | 'approval_resolved';
  taskId: string;
  request: ApprovalRequest;
  ts: string;
}
export interface ApprovalServiceOptions {
  store: ApprovalStore;
  presenter?: ApprovalPresenter;
  onEvent?: (event: ApprovalEvent) => void | Promise<void>;
  clock?: () => Date | number;
  idGenerator?: (prefix: string) => string;
  defaultTtlMs?: number;
  defaultScope?: ApprovalScope;
  allowPersistentApproval?: boolean;
  redact?: (value: unknown) => unknown;
  logger?: HostLogger;
}
export interface ApprovalResolution {
  requestId: string | null;
  ok: boolean;
  status: 'approved' | 'denied' | 'expired' | 'cancelled';
  approved: boolean;
  reason?: string;
  updatedInput?: Record<string, unknown>;
  effectiveFingerprint?: string;
  decidedAt?: string;
}
export interface HostApprovalService {
  create(input: ApprovalRequestInput): Promise<ApprovalRequest>;
  get(requestId: string): Promise<ApprovalRequest | null>;
  listPending(taskId?: string): Promise<ApprovalRequest[]>;
  decide(input: {
    requestId: string;
    decision: 'approved' | 'denied' | 'approve' | 'deny';
    scope?: ApprovalScope;
    reason?: string;
    actor?: string;
    updatedInput?: Record<string, unknown>;
  }): Promise<ApprovalRequest>;
  wait(requestId: string, options?: { signal?: AbortSignal; timeoutMs?: number }): Promise<ApprovalResolution>;
  requestAndWait(
    input: ApprovalRequestInput,
    options?: { signal?: AbortSignal; presenter?: ApprovalPresenter; timeoutMs?: number }
  ): Promise<ApprovalResolution>;
  cancel(requestId: string, reason?: string): Promise<ApprovalResolution>;
  cancelTask(taskId: string, reason?: string): Promise<void>;
  sweepExpired(now?: Date | number): Promise<number>;
  asApprovalHandler(): {
    requestApproval(input: {
      taskId?: string;
      step?: number;
      traceId?: string;
      tool?: { name?: string; contract?: Record<string, unknown> };
      args?: Record<string, unknown>;
      reason?: string;
    }): Promise<{ approved: boolean; reason: string }>;
  };
}
export function createApprovalService(options: ApprovalServiceOptions): HostApprovalService;
