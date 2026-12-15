export const HOST_TOOLS_API_VERSION: 1;
export const HOST_TOOL_MANIFEST_VERSION: 1;
export const TOOL_CONTRACT_VERSION: '2.0';

export type ToolSourceKind = 'host' | 'mcp' | 'skill' | 'pack';
export type ToolIdempotencyMode = 'pure' | 'keyed' | 'idempotent' | 'non-idempotent';
export type ToolRiskTier = 'R0' | 'R1' | 'R2' | 'R3';
export type ToolSideEffect = 'none' | 'state-write' | 'workspace-write' | 'execution' | 'external-request';
export type ToolErrorCode =
  | 'invalid_arguments'
  | 'unknown_tool'
  | 'permission_denied'
  | 'approval_required'
  | 'tool_cancelled'
  | 'tool_failed'
  | 'timeout'
  | 'external_error';

export const TOOL_IDEMPOTENCY_MODES: Readonly<Record<ToolIdempotencyMode, ToolIdempotencyMode>>;
export const TOOL_RISK_TIERS: readonly ToolRiskTier[];
export const TOOL_SIDE_EFFECTS: readonly ToolSideEffect[];
export const TOOL_ERROR_CODES: readonly ToolErrorCode[];
export const TOOL_SOURCE_KINDS: readonly ToolSourceKind[];
export const IDEMPOTENCY_KEY_STRATEGIES: readonly ['none', 'hash(name+args)', 'state-based', 'explicit-confirmation'];

export interface JsonSchema {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: unknown[];
  additionalProperties?: boolean | JsonSchema;
  [key: string]: unknown;
}

export interface ToolPermission {
  capability: string;
  readOnly: boolean;
  destructive: boolean;
  needsApproval: boolean;
  concurrentSafe?: boolean;
  riskTier: ToolRiskTier;
  sideEffect: ToolSideEffect;
  resources?: string[];
  timeoutMs?: number;
  cancellable?: boolean;
}

export interface ToolIdempotency {
  mode: ToolIdempotencyMode;
  keyStrategy?: 'none' | 'hash(name+args)' | 'state-based' | 'explicit-confirmation';
}

export interface ToolExecutionPolicy {
  timeoutMs: number;
  maxOutputBytes?: number;
  cancellable: boolean;
  concurrentSafe: boolean;
  maxConcurrency?: number;
}

export interface ToolAuditMeta {
  eventTypes: readonly ['tool_call', 'tool_result'];
  replayable: boolean;
  redaction?: 'default' | 'host';
}

export interface HostToolManifest {
  manifestVersion: 1;
  name: string;
  title?: string;
  description: string;
  inputSchema: JsonSchema;
  outputSchema?: JsonSchema;
  source: { kind: ToolSourceKind; id?: string; version?: string };
  permission: ToolPermission;
  idempotency: ToolIdempotency;
  execution: ToolExecutionPolicy;
  errorModel: 'tool-contract-v2';
  audit: ToolAuditMeta;
  metadata?: Record<string, unknown>;
}

export interface ToolContext {
  taskId: string;
  callId?: string;
  idempotencyKey?: string;
  step?: number;
  traceId?: string;
  workspaceId?: string;
  workspaceRoot?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  grantedPermissions?: readonly string[];
  metadata?: Record<string, unknown>;
}

export interface ToolArtifact {
  id?: string;
  path: string;
  mime?: string;
  sizeBytes?: number;
  sha256?: string;
  description?: string;
}

export interface ToolError {
  code: ToolErrorCode;
  message: string;
  retryable: boolean;
  details?: Record<string, unknown> | null;
}

export interface ToolResult<TData = unknown> {
  ok: boolean;
  data?: TData | null;
  error?: ToolError | null;
  artifacts?: ToolArtifact[];
  meta?: {
    durationMs?: number;
    truncated?: boolean;
    [key: string]: unknown;
  };
}

export interface HostTool<TArgs = Record<string, unknown>, TData = unknown> {
  manifest: HostToolManifest;
  execute(args: TArgs, context: ToolContext): Promise<ToolResult<TData>> | ToolResult<TData>;
}

export function defineTool<TArgs = Record<string, unknown>, TData = unknown>(
  manifest: HostToolManifest,
  execute: (args: TArgs, context: ToolContext) => Promise<ToolResult<TData>> | ToolResult<TData>
): HostTool<TArgs, TData>;

export function validateToolManifest(manifest: unknown): {
  ok: boolean;
  errors: string[];
  manifest?: HostToolManifest;
};

export function structuredToolError(input: {
  code: ToolErrorCode;
  message?: string;
  retryable?: boolean;
  details?: Record<string, unknown> | null;
}): ToolError;

export function normalizeToolResult(raw: unknown): ToolResult;

export function describeExternalToolContract(input: {
  name: string;
  kind?: 'mcp' | 'skill' | 'pack';
  schema?: JsonSchema;
  permission?: Partial<ToolPermission>;
}): HostToolManifest;

export interface ToolRegistryOptions {
  validate?: boolean;
}

export interface HostToolRegistry {
  readonly apiVersion: 1;
  listTools(): HostToolManifest[];
  getTool(name: string): HostTool | null;
  getManifest(name: string): HostToolManifest | null;
  execute<TData = unknown>(
    name: string,
    args: Record<string, unknown>,
    context: ToolContext
  ): Promise<ToolResult<TData>>;
}

export function createToolRegistry(tools: HostTool[], options?: ToolRegistryOptions): HostToolRegistry;

export function toKernelToolRegistry(registry: HostToolRegistry): {
  listTools(): Array<{ name: string; description: string; contract: Record<string, unknown> }>;
  getTool(name: string): { name: string; description: string; contract: Record<string, unknown> } | null;
  execute(name: string, args: Record<string, unknown>, meta?: Record<string, unknown>): Promise<ToolResult>;
};

export interface WorkspaceDescriptor {
  workspaceId: string;
  root: string;
  readOnly?: boolean;
  deniedPaths?: string[];
}

export type WorkspaceResolver = (
  context: ToolContext
) => WorkspaceDescriptor | null | undefined | Promise<WorkspaceDescriptor | null | undefined>;

export interface WorkspaceFsAdapter {
  readFile(path: string): Promise<Buffer>;
  writeFile(path: string, data: Buffer | string, options?: { encoding?: 'utf8' }): Promise<void>;
  readdir(path: string): Promise<Array<{ name: string; isFile: boolean; isDirectory: boolean; isSymbolicLink: boolean }>>;
  stat(path: string): Promise<{ size: number; mtimeMs: number; isFile: boolean; isDirectory: boolean }>;
  realpath(path: string): Promise<string>;
  rename?(from: string, to: string): Promise<void>;
  unlink?(path: string): Promise<void>;
  mkdir?(path: string, options?: { recursive?: boolean }): Promise<void>;
}

export interface HostProcessHandle {
  pid: number | undefined;
  readonly exited: boolean;
  onExit(listener: (info: { code: number | null; signal: string | null }) => void): () => void;
  stdout?: AsyncIterable<Uint8Array>;
  stderr?: AsyncIterable<Uint8Array>;
}

export interface HostProcessAdapter {
  readonly platform: 'posix' | 'win32';
  spawn(input: {
    executable: string;
    args: string[];
    cwd: string;
    env: Record<string, string>;
    detached?: boolean;
    windowsHide?: boolean;
  }): HostProcessHandle;
  kill(handle: HostProcessHandle, signal: 'SIGTERM' | 'SIGKILL'): Promise<boolean>;
}

export interface ToolRuntimeEvent {
  type: string;
  jobId?: string;
  status?: string;
  pid?: number;
  command?: string;
  [key: string]: unknown;
}

export interface ToolAuditSink {
  append(entry: Record<string, unknown>): void | Promise<void>;
}

export interface WorkspaceToolPackOptions {
  resolveWorkspace: WorkspaceResolver;
  fs?: WorkspaceFsAdapter;
  process?: HostProcessAdapter;
  limits?: {
    maxReadBytes?: number;
    maxReadLines?: number;
    maxWriteBytes?: number;
    maxCommandBytes?: number;
    maxOutputBytes?: number;
    defaultCommandTimeoutMs?: number;
    maxCommandTimeoutMs?: number;
    maxEntries?: number;
    maxFiles?: number;
  };
  commandPolicy?: {
    strictDenylist?: boolean;
    extraDeny?: Array<{ pattern: RegExp; reason: string }>;
  };
  audit?: ToolAuditSink;
  onEvent?: (event: ToolRuntimeEvent) => void | Promise<void>;
}

export function createWorkspaceToolPack(options: WorkspaceToolPackOptions): HostTool[];

export interface ToolPolicyLike {
  decide(input: {
    taskId: string;
    tool: { name: string; manifest: HostToolManifest };
    args: Record<string, unknown>;
    context: { grantedPermissions?: readonly string[]; timeoutMs?: number; metadata?: Record<string, unknown> };
  }): {
    decision: 'allow' | 'approval' | 'deny';
    reason?: string;
    code?: string;
    observation?: boolean;
    approval?: { scope?: 'once' | 'task' | 'always'; ttlMs?: number; editable?: boolean; guardKey?: string };
    risk?: { capability?: string; riskTier?: ToolRiskTier; sideEffect?: ToolSideEffect };
    matchedRuleId?: string;
  };
}

export interface ToolApprovalGateLike {
  requestAndWait(
    input: {
      taskId: string;
      toolName: string;
      args: Record<string, unknown>;
      guardKey?: string;
      scope?: 'once' | 'task' | 'always';
      ttlMs?: number;
      inputEditable?: boolean;
      context?: Record<string, unknown>;
    },
    options?: { signal?: AbortSignal; presenter?: unknown }
  ): Promise<{
    ok: boolean;
    status: 'approved' | 'denied' | 'expired' | 'cancelled';
    reason?: string;
    updatedInput?: Record<string, unknown>;
    effectiveFingerprint?: string;
    requestId?: string;
    approved?: boolean;
  }>;
}

export interface ToolDispatchEvent {
  type: 'tool_call' | 'tool_result' | 'tool_denied' | 'tool_job_updated';
  taskId: string;
  callId?: string;
  tool?: string;
  data?: Record<string, unknown>;
  ts: string;
}

export interface ToolIdempotencyStore {
  get?(key: string): Promise<unknown> | unknown;
  set?(key: string, value: unknown): Promise<void> | void;
  claim?(key: string, meta: { taskId: string; callId: string; tool: string }): Promise<{ claimed: boolean; value?: unknown }> | { claimed: boolean; value?: unknown };
  complete?(key: string, value: unknown): Promise<void> | void;
  fail?(key: string, error: unknown): Promise<void> | void;
}

export interface ToolDispatcherOptions {
  registry: HostToolRegistry;
  policy?: ToolPolicyLike;
  approval?: ToolApprovalGateLike;
  idempotencyStore?: ToolIdempotencyStore;
  audit?: ToolAuditSink;
  toolTimeoutCapMs?: number;
  maxOutputBytes?: number;
  redact?: (value: unknown) => unknown;
  onEvent?: (event: ToolDispatchEvent) => void | Promise<void>;
}

export interface ToolCallInput {
  callId: string;
  tool: string;
  arguments: Record<string, unknown>;
  idempotencyKey?: string;
  permissions?: { granted: string[]; required: string };
  timeoutMs?: number;
  expiresAt?: string;
}

export interface ProtocolToolDispatcher {
  dispatch(
    call: ToolCallInput,
    meta: {
      taskId: string;
      signal?: AbortSignal;
      step?: number;
      traceId?: string;
      workspaceId?: string;
      workspaceRoot?: string;
      metadata?: Record<string, unknown>;
      accessMode?: string;
      trustLevel?: string;
    }
  ): Promise<ToolResult>;
}

export function createProtocolToolDispatcher(options: ToolDispatcherOptions): ProtocolToolDispatcher;
