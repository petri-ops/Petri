export const HOST_RUNTIME_API_VERSION: 1;
export const HOST_RUNTIME_SCHEMA_VERSION: 1;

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

export interface HostMigration {
  version: number;
  name: string;
  sql?: string;
  up?: (context: { db: HostSqliteDatabase; now: Date }) => void | Promise<void>;
  checksum?: string;
}
export interface MigrationReport {
  fromVersion: number;
  toVersion: number;
  applied: Array<{ version: number; name: string }>;
  backupPath: string | null;
}
export interface HostBackupInfo {
  path: string;
  sha256: string;
  bytes: number;
  schemaVersion: number;
  createdAt: string;
  label?: string;
}

export type HostRunStatus =
  | 'created' | 'running' | 'awaiting_approval' | 'completed' | 'failed' | 'cancelled' | 'stalled';
export interface HostRunRecord {
  taskId: string;
  status: HostRunStatus;
  phase?: string;
  workspaceId?: string;
  createdAt: string;
  updatedAt: string;
  finishedAt?: string | null;
  error?: { code: string; message: string } | null;
  metadata?: Record<string, unknown>;
}
export interface HostToolJobRecord {
  taskId: string;
  callId: string;
  tool: string;
  status: 'created' | 'running' | 'completed' | 'failed' | 'cancelled' | 'timed_out';
  pid?: number | null;
  startedAt?: string;
  finishedAt?: string | null;
  error?: { code: string; message: string } | null;
  metadata?: Record<string, unknown>;
}
export interface HostLocalEvent {
  taskId: string;
  localSeq: number;
  type: string;
  data: Record<string, unknown>;
  ts: string;
}
export interface HostLocalEventAppendInput {
  taskId: string;
  type: string;
  data?: Record<string, unknown>;
  ts?: string;
  localSeq?: number;
}
export interface DurableIdempotencyStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, meta?: { taskId?: string; callId?: string; state?: string }): Promise<void>;
  delete?(key: string): Promise<void>;
  claim(key: string, meta: { taskId: string; callId: string; tool: string }): Promise<{ claimed: boolean; value?: unknown }>;
  complete(key: string, value: unknown): Promise<void>;
  fail?(key: string, error: unknown): Promise<void>;
}
export interface HostAuditEntry {
  kind: string;
  taskId?: string;
  actor?: string;
  payload?: Record<string, unknown>;
  at?: string;
}
export interface HostAuditRecord {
  id: string;
  seq: number;
  at: string;
  kind: string;
  taskId: string | null;
  actor: string | null;
  payload: Record<string, unknown>;
  prevHash: string | null;
  hash: string;
}

export interface HostRunStore {
  upsert(record: HostRunRecord): Promise<HostRunRecord>;
  get(taskId: string): Promise<HostRunRecord | null>;
  list(filter?: { status?: HostRunStatus; limit?: number }): Promise<HostRunRecord[]>;
}
export interface HostToolJobStore {
  upsert(record: HostToolJobRecord): Promise<HostToolJobRecord>;
  get(taskId: string, callId: string): Promise<HostToolJobRecord | null>;
  listByTask(taskId: string): Promise<HostToolJobRecord[]>;
}
export interface HostLocalEventStore {
  append(input: HostLocalEventAppendInput): Promise<HostLocalEvent>;
  listAfter(taskId: string, afterLocalSeq: number, options?: { limit?: number }): Promise<HostLocalEvent[]>;
  latest(taskId: string): Promise<HostLocalEvent | null>;
  prune(options?: {
    retentionDays?: number;
    terminalOnly?: boolean;
    before?: string;
    now?: Date;
  }): Promise<{ removed: number }>;
}

export interface ApprovalRequestLike {
  requestId: string;
  taskId: string;
  toolName?: string;
  fingerprint?: string;
  effectiveFingerprint?: string;
  originalArgs?: Record<string, unknown>;
  effectiveArgs?: Record<string, unknown>;
  guardKey?: string | null;
  scope?: string;
  status?: string;
  inputEditable?: boolean;
  createdAt?: string;
  expiresAt?: string;
  decidedAt?: string;
  decision?: 'approved' | 'denied';
  decisionReason?: string;
  decidedBy?: string | null;
  context?: Record<string, unknown>;
  updatedInput?: Record<string, unknown>;
  [key: string]: unknown;
}
export interface HostApprovalStore {
  save(request: ApprovalRequestLike): Promise<void>;
  get(requestId: string): Promise<ApprovalRequestLike | null>;
  listPending(taskId?: string): Promise<ApprovalRequestLike[]>;
  delete?(requestId: string): Promise<void>;
  clearTask?(taskId: string): Promise<void>;
}
export type HostApprovalStoreShape = HostApprovalStore;

export interface HostArtifactStore {
  record(input: {
    taskId: string;
    path: string;
    sha256?: string;
    sizeBytes?: number;
    metadata?: Record<string, unknown>;
  }): Promise<{ id: string; taskId: string; path: string; sha256: string | null }>;
  listByTask(taskId: string): Promise<Array<{
    id: string; taskId: string; path: string; sha256: string | null; sizeBytes: number | null; metadata: Record<string, unknown>;
  }>>;
}

export interface HostAuditStore {
  append(entry: HostAuditEntry): Promise<HostAuditRecord>;
  query(filter?: { kind?: string; taskId?: string; since?: string; limit?: number }): Promise<HostAuditRecord[]>;
  export(options?: { format?: 'jsonl' | 'json' }): Promise<string>;
  verifyChain(): Promise<{ ok: boolean; brokenAtSeq?: number | null; checked: number }>;
}

export interface HostLogger {
  debug?(message: string, meta?: Record<string, unknown>): void;
  info?(message: string, meta?: Record<string, unknown>): void;
  warn?(message: string, meta?: Record<string, unknown>): void;
  error?(message: string, meta?: Record<string, unknown>): void;
}

export interface HostRuntimeOptions {
  dataDir: string;
  driver: HostSqliteDriver;
  migrations?: readonly HostMigration[];
  databaseFileName?: string;
  clock?: () => Date;
  idGenerator?: (prefix: string) => string;
  redact?: (value: unknown) => unknown;
  eventRetentionDays?: number;
  logger?: HostLogger;
}

export interface HostRuntime {
  readonly apiVersion: 1;
  readonly dataDir: string;
  readonly runs: HostRunStore;
  readonly toolJobs: HostToolJobStore;
  readonly localEvents: HostLocalEventStore;
  readonly approvals: HostApprovalStoreShape;
  readonly idempotency: DurableIdempotencyStore;
  readonly artifacts: HostArtifactStore;
  readonly audit: HostAuditStore;
  migrate(options?: { backup?: boolean; now?: Date }): Promise<MigrationReport>;
  backup(options?: { label?: string; now?: Date }): Promise<HostBackupInfo>;
  listBackups(): Promise<HostBackupInfo[]>;
  restoreBackup(input: { backupPath: string; confirmReplace: true }): Promise<void>;
  close(): Promise<void>;
}

export function createHostRuntime(options: HostRuntimeOptions): HostRuntime;
