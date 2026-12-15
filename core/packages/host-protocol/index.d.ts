export const HOST_PROTOCOL_API_VERSION: 1;
export const HOST_PROTOCOL_VERSION: 1;
export const HOST_PROTOCOL_KINDS: readonly ['describe', 'capabilities', 'run_task', 'export_state', 'import_state'];
export const TERMINAL_EVENT_TYPES: readonly ['task_completed', 'task_failed', 'task_cancelled'];
export const HOST_PROTOCOL_ERROR_CODES: Readonly<Record<string, string>>;

export interface HostProtocolErrorShape extends Error {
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

export type TokenProvider = () => string | Promise<string>;

export interface HostProtocolEndpoint {
  host?: string;
  port: number;
  tls?: boolean;
  servername?: string;
  ca?: string | Buffer;
  rejectUnauthorized?: boolean;
}

export interface ReconnectOptions {
  maxAttempts?: number;
  delayMs?: number;
}

export interface IdempotencyStore {
  get(key: string): unknown | Promise<unknown>;
  set(
    key: string,
    value: unknown,
    meta?: { taskId?: string; callId?: string; state?: 'started' | 'completed' | 'failed' }
  ): void | Promise<void>;
  delete?(key: string): void | Promise<void>;
}

export interface HostTransportRequest {
  method: 'GET' | 'POST';
  path: string;
  headers: Record<string, string>;
  body?: string | Uint8Array;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface HostTransportResponse {
  status: number;
  headers?: Record<string, string | string[] | undefined>;
  text: string;
}

export interface HostSseConnection {
  status: number;
  headers?: Record<string, string | string[] | undefined>;
  frames: AsyncIterable<string>;
  readText(): Promise<string>;
  close(): void;
}

export interface HostProtocolTransport {
  requestJson(request: HostTransportRequest): Promise<HostTransportResponse>;
  openSse(request: HostTransportRequest): Promise<HostSseConnection>;
}

export function createNodeHttpTransport(
  endpoint: HostProtocolEndpoint,
  options?: { logger?: HostLogger }
): HostProtocolTransport;

export interface ProtocolHandshake {
  protocolVersion: 1;
  kernelContractVersion: 1;
  stateSchemaVersion: number | null;
  kernel: KernelDescription;
  sdk: SdkDescription;
  features: readonly string[];
  ports: readonly string[];
  requiredFeatures: readonly string[];
}

export interface KernelDescription {
  name: string;
  version: string;
  contractVersion: number;
  layers?: string[];
  ports?: string[];
  hostDependencyFree?: boolean;
}

export interface SdkDescription {
  name: string;
  version: string;
  apiVersion: number;
  protocolVersion: number;
  descriptionSchemaVersion?: number;
  kernelName?: string;
  compatibilityMatrix?: Array<{
    sdkRange: string;
    status: string;
    kernelContractVersion: number;
    stateSchemaVersion: number;
    protocolVersion: number;
  }>;
  deprecationPolicy?: Record<string, unknown>;
}

export interface DescribeResult {
  protocolVersion: 1;
  kernel: KernelDescription;
  ports: string[];
  sdk: SdkDescription;
}

export interface CapabilitiesResult {
  protocolVersion: 1;
  features: string[];
  ports: string[];
}

export interface ProtocolToolPermissions {
  granted: string[];
  required: string;
}

export interface ProtocolToolCall {
  callId: string;
  tool: string;
  arguments: Record<string, unknown>;
  idempotencyKey?: string;
  permissions?: ProtocolToolPermissions;
  timeoutMs?: number;
  expiresAt?: string;
}

export interface ProtocolToolResult {
  ok: boolean;
  data?: unknown;
  error?: string | { code: string; message: string };
  artifacts?: unknown[];
  [key: string]: unknown;
}

export interface ProtocolToolDispatcher {
  dispatch(
    call: ProtocolToolCall,
    meta: { taskId: string; signal?: AbortSignal }
  ): Promise<ProtocolToolResult>;
}

export type ProtocolToolCallback = (
  args: Record<string, unknown>,
  meta: {
    taskId: string;
    callId: string;
    idempotencyKey: string;
    permissions?: ProtocolToolPermissions;
    timeoutMs: number;
    signal: AbortSignal;
  }
) => unknown | Promise<unknown>;

export interface RunTaskStreamOptions {
  orchestration?: Record<string, unknown>;
  dispatcher?: ProtocolToolDispatcher;
  tools?: Record<string, ProtocolToolCallback>;
  onEvent?: (event: ProtocolEventEnvelope) => void | Promise<void>;
  context?: Record<string, unknown>;
  signal?: AbortSignal;
  reconnect?: ReconnectOptions;
  autoReconnect?: boolean;
  toolTimeoutMs?: number;
}

export interface StreamTaskEventsOptions {
  afterSeq?: number;
  dispatcher?: ProtocolToolDispatcher;
  tools?: Record<string, ProtocolToolCallback>;
  onEvent?: (event: ProtocolEventEnvelope) => void | Promise<void>;
  signal?: AbortSignal;
  reconnect?: ReconnectOptions;
  autoReconnect?: boolean;
  toolTimeoutMs?: number;
}

export interface ProtocolEventEnvelope {
  protocolVersion: 1;
  taskId: string;
  seq: number;
  type: string;
  data: Record<string, unknown>;
  ts?: string;
}

export interface RunTaskStreamResult {
  taskId: string;
  status: 'completed' | 'failed' | 'cancelled' | string;
  output: unknown;
  error: unknown | null;
  events: ProtocolEventEnvelope[];
  lastSeq: number;
  reconnectAttempts: number;
}

export interface HostProtocolClientOptions {
  endpoint: HostProtocolEndpoint;
  token?: string;
  tokenProvider?: TokenProvider;
  transport?: HostProtocolTransport;
  requestTimeoutMs?: number;
  reconnect?: ReconnectOptions;
  idempotencyStore?: IdempotencyStore;
  toolTimeoutMs?: number;
  requiredFeatures?: readonly string[];
  requiredKernelContractVersion?: 1;
  protocolVersion?: 1;
  logger?: HostLogger;
}

export interface HostProtocolClient {
  readonly apiVersion: 1;
  readonly protocolVersion: 1;
  connect(): Promise<ProtocolHandshake>;
  handshake(): ProtocolHandshake | null;
  describe(): Promise<DescribeResult>;
  capabilities(): Promise<CapabilitiesResult>;
  request<T = unknown>(kind: string, payload?: Record<string, unknown>): Promise<T>;
  runTask(task: Record<string, unknown>, context?: Record<string, unknown>, options?: { orchestration?: Record<string, unknown> }): Promise<unknown>;
  runTaskStream(task: Record<string, unknown>, options?: RunTaskStreamOptions): Promise<RunTaskStreamResult>;
  streamTaskEvents(taskId: string, options?: StreamTaskEventsOptions): Promise<RunTaskStreamResult>;
  exportState(): Promise<{
    schemaVersion: number;
    kernelVersion?: string;
    checksum: string;
    data: Record<string, unknown>;
  }>;
  importState(envelope: Record<string, unknown>): Promise<unknown>;
  close(): Promise<void>;
}

export function createHostProtocolClient(options: HostProtocolClientOptions): HostProtocolClient;
