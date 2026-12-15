export const PROTOCOL_VERSION: 1;
export const PROTOCOL_KINDS: readonly ['describe', 'capabilities', 'run_task', 'export_state', 'import_state'];
export const TERMINAL_EVENT_TYPES: readonly ['task_completed', 'task_failed', 'task_cancelled'];
export const HOST_PROTOCOL_ERROR_CODES: Readonly<Record<string, string>>;

export interface ProtocolErrorShape extends Error {
  name: 'HostSdkError';
  code: string;
  details: Record<string, unknown>;
  retryable?: boolean;
}

export interface ProtocolRequestEnvelope {
  protocolVersion: number;
  id: string;
  kind: string;
  payload: Record<string, unknown>;
}

export interface ProtocolResponseEnvelope<T = unknown> {
  protocolVersion: number;
  requestId: string;
  ok: boolean;
  result?: T;
  error?: { code?: string; message?: string };
}

export interface ProtocolEventEnvelopeLike {
  protocolVersion: number;
  taskId: string;
  seq: number;
  type: string;
  data?: Record<string, unknown>;
  ts?: string;
}

export function createProtocolError(code: string, message?: string, details?: Record<string, unknown>): ProtocolErrorShape;
export function isProtocolKind(kind: unknown): kind is string;
export function assertProtocolKind(kind: unknown): string;
export function createRequestEnvelope(input: {
  kind: string;
  payload?: Record<string, unknown>;
  id: string;
  protocolVersion?: number;
}): ProtocolRequestEnvelope;
export function validateResponseEnvelope<T = unknown>(
  rawResponse: unknown,
  options?: { requestId?: string; protocolVersion?: number }
): T;
export function validateEventEnvelope<T extends ProtocolEventEnvelopeLike = ProtocolEventEnvelopeLike>(
  event: unknown,
  options?: { protocolVersion?: number; taskId?: string | null }
): T;
export function normalizeReconnectOptions(
  input?: { maxAttempts?: number; delayMs?: number },
  defaults?: { maxAttempts: number; delayMs: number }
): { maxAttempts: number; delayMs: number };
