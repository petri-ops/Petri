/**
 * @petri/kernel-sdk — protocol v1 薄 TS client（零依赖，transport 可由宿主注入）。
 * 对外发布 / 独立仓 / npm publish 待 owner 单独发令（当前 private）。
 */
export interface KernelProtocolRequest {
  protocolVersion: number;
  id: string;
  kind: string;
  payload: Record<string, unknown>;
}

export interface KernelProtocolError {
  code: string;
  message: string;
}

export interface KernelProtocolResponse<T = unknown> {
  protocolVersion: number;
  requestId: string;
  ok: boolean;
  result?: T;
  error?: KernelProtocolError;
}

export interface KernelTransport {
  request(message: KernelProtocolRequest): Promise<KernelProtocolResponse | string> | KernelProtocolResponse | string;
}

/** Protocol v1 传输层事件帧（SSE task_event；不改变冻结 schema）。 */
export interface KernelProtocolEvent {
  protocolVersion: number;
  taskId: string;
  seq: number;
  type: string;
  data: Record<string, unknown>;
  ts?: string;
}

/** 宿主 side tool_call 回调请求（event.type === 'tool_call' 的 data 形状）。 */
export interface KernelToolCallRequest {
  callId: string;
  tool: string;
  arguments: Record<string, unknown>;
}

export type KernelToolCallback = (
  args: Record<string, unknown>,
  meta: { taskId: string; callId: string },
) => unknown | Promise<unknown>;

export interface KernelRunTaskStreamOptions {
  tools?: Record<string, KernelToolCallback>;
  onEvent?: (event: KernelProtocolEvent) => void | Promise<void>;
  reconnect?: { maxAttempts?: number; delayMs?: number };
  context?: Record<string, unknown>;
}

export interface KernelClientOptions {
  transport: KernelTransport;
  protocolVersion?: number;
}

export interface KernelTask {
  id?: string;
  goal?: string;
  [key: string]: unknown;
}

export interface RunTaskResult {
  status: string;
  output: string | null;
  steps?: number;
  usage?: Record<string, unknown>;
  trace?: unknown[];
  artifacts?: unknown[];
  [key: string]: unknown;
}

export interface KernelClient {
  protocolVersion: number;
  describe(): Promise<Record<string, unknown>>;
  capabilities(): Promise<Record<string, unknown>>;
  runTask(task: KernelTask, context?: Record<string, unknown>): Promise<RunTaskResult>;
  exportState(data?: Record<string, unknown>): Promise<Record<string, unknown>>;
  importState(envelope: Record<string, unknown>): Promise<Record<string, unknown>>;
  request<T = unknown>(kind: string, payload?: Record<string, unknown>): Promise<T>;
}

interface ProtocolClientError extends Error {
  code?: string;
}

const PROTOCOL_KINDS = ['describe', 'capabilities', 'run_task', 'export_state', 'import_state'];

function clientError(code: string, message: string): ProtocolClientError {
  const error = new Error(message) as ProtocolClientError;
  error.code = code;
  return error;
}

export function createKernelClient(options: KernelClientOptions): KernelClient {
  if (!options || !options.transport || typeof options.transport.request !== 'function') {
    throw clientError('invalid_transport', 'Kernel client requires transport.request function');
  }
  const transport = options.transport;
  const protocolVersion = options.protocolVersion ?? 1;
  let sequence = 0;

  async function send<T = unknown>(kind: string, payload: Record<string, unknown> = {}): Promise<T> {
    if (!PROTOCOL_KINDS.includes(kind)) {
      throw clientError('invalid_protocol_kind', `Unsupported protocol kind: ${kind}`);
    }
    sequence += 1;
    const id = `ts_req_${sequence}`;
    const raw = await transport.request({ protocolVersion, id, kind, payload });
    let response: KernelProtocolResponse<T>;
    if (typeof raw === 'string') {
      try {
        response = JSON.parse(raw) as KernelProtocolResponse<T>;
      } catch {
        throw clientError('invalid_protocol_json', 'Protocol response is not valid JSON');
      }
    } else {
      response = raw as KernelProtocolResponse<T>;
    }
    if (!response || typeof response !== 'object') {
      throw clientError('invalid_protocol_response', 'Protocol response must be an object');
    }
    if (response.protocolVersion !== protocolVersion) {
      throw clientError('protocol_version_mismatch', `Response protocolVersion ${String(response.protocolVersion)} != ${protocolVersion}`);
    }
    if (response.requestId !== id) {
      throw clientError('protocol_request_mismatch', `Response requestId ${String(response.requestId)} != ${id}`);
    }
    if (response.ok !== true) {
      const errorInfo = response.error ?? { code: 'protocol_error', message: 'request failed' };
      throw clientError(errorInfo.code || 'protocol_error', errorInfo.message || 'request failed');
    }
    return response.result as T;
  }

  return {
    protocolVersion,
    describe: () => send<Record<string, unknown>>('describe', {}),
    capabilities: () => send<Record<string, unknown>>('capabilities', {}),
    runTask: (task, context = {}) => send<RunTaskResult>('run_task', { task, context }),
    exportState: (data = {}) => send<Record<string, unknown>>('export_state', { data }),
    importState: (envelope) => send<Record<string, unknown>>('import_state', { envelope }),
    request: <T = unknown>(kind: string, payload: Record<string, unknown> = {}) => send<T>(kind, payload),
  };
}
