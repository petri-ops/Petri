export const HOST_SDK_API_VERSION: 1;
export const HOST_SDK_PROTOCOL_VERSIONS: readonly [1];
export const HOST_SDK_KERNEL_CONTRACTS: readonly [1];
export const HOST_SDK_COMPATIBILITY_MATRIX: readonly HostSdkCompatibilityRow[];

export interface HostSdkError extends Error {
  name: 'HostSdkError';
  code: string;
  details?: Record<string, unknown>;
  retryable?: boolean;
}

export interface HostSdkCompatibilityRow {
  hostSdkRange: string;
  hostApiVersion: number;
  protocolVersion: number;
  kernelContractVersion: number;
  stateSchemaVersion: number;
  status: 'preview' | 'current' | 'deprecated';
}

export interface HostSdkHostInfo {
  name: string;
  version?: string;
  platform?: string;
}

export interface HostSdkProtocolOptions {
  endpoint?: { host?: string; port: number; tls?: boolean; servername?: string; ca?: string | Buffer; rejectUnauthorized?: boolean };
  host?: string;
  port?: number;
  token?: string;
  tokenProvider?: () => string | Promise<string>;
  transport?: unknown;
  requestTimeoutMs?: number;
  reconnect?: { maxAttempts?: number; delayMs?: number };
  idempotencyStore?: { get(key: string): unknown | Promise<unknown>; set(key: string, value: unknown, meta?: Record<string, unknown>): void | Promise<void>; delete?(key: string): void | Promise<void> };
  toolTimeoutMs?: number;
  requiredFeatures?: readonly string[];
  requiredKernelContractVersion?: 1;
  protocolVersion?: 1;
  logger?: HostLogger;
  [key: string]: unknown;
}

export interface HostSqliteStatement {
  run(...params: unknown[]): { changes: number; lastInsertRowid?: number | bigint };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Array<Record<string, unknown>>;
}
export interface HostSqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): HostSqliteStatement;
  transaction<T>(fn: () => T): T;
  backup(destinationPath: string): Promise<void> | void;
  pragma?(statement: string): unknown;
  close(): void;
}
export interface HostSqliteDriver {
  open(databasePath: string, options?: { readOnly?: boolean; busyTimeoutMs?: number }): HostSqliteDatabase;
}
export interface HostRuntimeOptions {
  dataDir: string;
  driver: HostSqliteDriver;
  migrations?: readonly unknown[];
  databaseFileName?: string;
  clock?: () => Date;
  idGenerator?: (prefix: string) => string;
  redact?: (value: unknown) => unknown;
  eventRetentionDays?: number;
  logger?: HostLogger;
  [key: string]: unknown;
}

export interface HostLogger {
  debug?(message: string, meta?: Record<string, unknown>): void;
  info?(message: string, meta?: Record<string, unknown>): void;
  warn?(message: string, meta?: Record<string, unknown>): void;
  error?(message: string, meta?: Record<string, unknown>): void;
}

export interface HostSdkToolWorkspaceOptions {
  limits?: Record<string, unknown>;
  commandPolicy?: Record<string, unknown>;
  audit?: { append(entry: Record<string, unknown>): void | Promise<void> };
  onEvent?: (event: Record<string, unknown>) => void | Promise<void>;
  [key: string]: unknown;
}

export interface HostSdkPolicyOptions {
  rules?: readonly Record<string, unknown>[];
  defaultDecision?: 'allow' | 'approval' | 'deny';
  defaultApprovalTtlMs?: number;
  admission?: Record<string, unknown>;
  clock?: () => Date;
  onDecision?: (record: Record<string, unknown>) => void | Promise<void>;
  presenter?: { requestApproval(input: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> };
  onEvent?: (event: Record<string, unknown>) => void | Promise<void>;
  [key: string]: unknown;
}

export interface HostSdkApprovalOptions {
  presenter?: { requestApproval(input: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> };
  onEvent?: (event: Record<string, unknown>) => void | Promise<void>;
  clock?: () => Date;
  idGenerator?: (prefix: string) => string;
  defaultTtlMs?: number;
  defaultScope?: 'once' | 'task' | 'always';
  allowPersistentApproval?: boolean;
  redact?: (value: unknown) => unknown;
  logger?: HostLogger;
}

export interface HostSdkOptions {
  host: HostSdkHostInfo;
  protocol: HostSdkProtocolOptions;
  runtime: HostRuntimeOptions;
  policy?: HostSdkPolicyOptions;
  approval?: HostSdkApprovalOptions;
  tools?: {
    resolveWorkspace: (context: Record<string, unknown>) => unknown | Promise<unknown>;
    extraTools?: readonly unknown[];
    workspace?: HostSdkToolWorkspaceOptions;
  };
  requiredFeatures?: readonly string[];
  autoMigrate?: boolean;
  autoConnect?: boolean;
  logger?: HostLogger;
  clock?: () => Date;
  idGenerator?: (prefix: string) => string;
  redact?: (value: unknown) => unknown;
}

export interface ProtocolHandshake {
  protocolVersion: 1;
  kernelContractVersion: number;
  stateSchemaVersion: number | null;
  kernel: Record<string, unknown>;
  sdk: Record<string, unknown>;
  features: readonly string[];
  ports: readonly string[];
  requiredFeatures: readonly string[];
}

export interface MigrationReport {
  fromVersion: number;
  toVersion: number;
  applied: Array<{ version: number; name: string }>;
  backupPath: string | null;
}

export interface HostRunStateStore {
  readonly apiVersion: 1;
  apply(event: Record<string, unknown>): { ok: boolean; reason?: string };
  applyLocal(type: string, data: Record<string, unknown>, options?: { ts?: string; taskId?: string }): Record<string, unknown>;
  snapshot(): Record<string, unknown>;
  subscribe(listener: (snapshot: Record<string, unknown>) => void): () => void;
  reset(taskId?: string): void;
}

export interface HostRunEventBridge {
  start(): Promise<void>;
  stop(): void;
}

export interface HostSdk {
  readonly apiVersion: 1;
  readonly host: HostSdkOptions['host'];
  readonly protocol: Record<string, unknown>;
  readonly runtime: Record<string, unknown>;
  readonly policy: Record<string, unknown>;
  readonly tools: Record<string, unknown>;
  readonly approvals: Record<string, unknown>;
  readonly toolDispatcher: { dispatch(call: Record<string, unknown>, meta: Record<string, unknown>): Promise<Record<string, unknown>> };
  readonly state: {
    createStore(options?: Record<string, unknown>): HostRunStateStore;
    createEventBridge(input: Record<string, unknown>): HostRunEventBridge;
  };
  handshake(): ProtocolHandshake | null;
  start(): Promise<{ handshake: ProtocolHandshake | null; migration: MigrationReport | null }>;
  close(): Promise<void>;
}

export function createHostSdk(options: HostSdkOptions): HostSdk;
