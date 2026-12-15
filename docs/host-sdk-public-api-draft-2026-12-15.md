# Petri Host SDK Public API 草案（5+1 包 · v0.1 draft）

> **历史状态（2026-12-15 更新）**：本草案记录 H1 前的 public API 设计与 0.x→1.0 计划（历史设计语境）。H1–H5 已全部收口：5+1 包已按 `core/packages/host-sdk/host-sdk.v1.freeze.json` 冻结为 `1.0.0`（兼容矩阵 `^1.0.0` current），现行契约以冻结记录、各包 README/CHANGELOG 与 `docs/host-sdk-h5-1.0-pure-petri-2026-12-15.md` 为准。旧 `core/petri-server/kernel-protocol/client.js` 薄 shim 已在 H5 删除，Petri 直接使用 `core/packages/host-protocol/index.js`。

- **文档 ID**：`HOST-SDK-PUBLIC-API-DRAFT-2026-12-15`
- **状态**：`reference / 历史 API 草案（已被 HOST-SDK-H5 1.0 冻结取代）`（方向已由用户确认；草案期只定义公共 API，不实现包、不改产品代码、不 npm publish、不建独立仓）
- **日期**：2026-12-15
- **上游基线**：
  - 规划：`docs/agent-kernel-sdk-plan-2026-12-15.md`、`docs/general-agent-sdk-notes-2026-12-15.md`
  - 协议：`core/packages/kernel/sdk/protocol.v1.schema.json`、`core/packages/kernel/sdk/protocol.v1.freeze.json`（protocol v1 仓内冻结，envelope 不可破坏）
  - 现有实现参考：`core/packages/host-protocol/index.js`（旧 `core/petri-server/kernel-protocol/client.js` 薄 shim 已于 H5 删除）、`core/packages/kernel-sdk-ts/index.ts`、`core/packages/kernel/sdk/protocol.js`、`core/packages/kernel/sdk/compat.js`
- **范围**：`@petri/host-protocol`、`@petri/host-tools`、`@petri/host-policy`、`@petri/host-runtime`、`@petri/host-run-state`、`@petri/host-sdk` 的 public exports、TypeScript 签名、生命周期、配置/注入、错误模型、版本兼容与 0.x→1.0 计划。
- **规范用词**：**必须** = 冻结前不可省略的约束；**应当** = 默认遵守、偏离需在实现 PR 说明；**可以** = 可选能力。

---

## 0. 总则

### 0.1 包清单与依赖方向

| 包 | 职责一句话 | 允许依赖（运行时） | 禁止依赖 |
| --- | --- | --- | --- |
| `@petri/host-protocol` | protocol v1 网络客户端、SSE 事件流、`tool_call` 回调桥接、握手/能力协商 | `@petri/kernel-sdk`（协议 schema/类型）、`@petri/std`、Node 内置（仅默认 Node transport） | `@petri/kernel` 运行时、`petri-server`、`shared-backend`、Electron、DB |
| `@petri/host-tools` | 工具 manifest v1、注册表、workspace/进程工具包、协议 tool dispatcher | `@petri/kernel`（仅 ports/contract 校验）、`@petri/std` | `host-policy`/`host-runtime` 运行时（用结构接口注入）、`petri-server`、领域工具 |
| `@petri/host-policy` | 规则判定、信任天花板、审批服务、一次性执行准入 | `@petri/kernel`（Policy port 契约与纯规则）、`@petri/std` | Express、Petri 用户/模块权限、UI、`host-tools`/`host-runtime` 运行时 |
| `@petri/host-runtime` | 本地 SQLite schema/migration/backup、run/tool-job/event/approval/idempotency/artifact/audit 存储 | `@petri/std`、注入的 SQLite driver；仅类型引用 host-policy/host-tools/host-protocol 公共契约 | `@petri/kernel`、`petri-server` 产品表、`PETRI_*` 环境变量、其他 host 包运行时实现 |
| `@petri/host-run-state` | 无框架的 run 状态机/reducer/事件桥 | 协议事件类型（仅 type-only 引用 host-protocol）、`@petri/std` | React/DOM、网络实现、`host-runtime`、`host-policy` |
| `@petri/host-sdk` | 仅组合装配、默认 preset、精确版本 pin | 上述五个能力包 | 业务逻辑、领域包、UI |

```text
@petri/std            @petri/kernel（ports/policy 纯契约）      @petri/kernel-sdk（protocol 类型/schema）
   │                         │                                           │
   ├── host-runtime          ├── host-tools                            ├── host-protocol
   │                         └── host-policy                           └── host-run-state（type-only）
   │                                │                                           │
   └──────────────────────┬─────────┴───────────────────────────────────────────┘
                          ▼
                    @petri/host-sdk（组合装配）
```

- 五个能力包**不得**互相 require 运行时实现；通过构造参数接收结构接口（如 `resolveWorkspace`、`approvalStore`、`idempotencyStore`、`audit`），由 `host-sdk` 或宿主自行装配。
- `host-protocol` **不得** require `@petri/kernel` 运行时，延续本地回环验证过的“网络 client 不回落进程内 kernel”边界。
- `host-policy` **不得**复用 `core/packages/kernel/policy/permissions-contract.js` 作为通用权限模型：该文件是 Petri 产品模块权限（`docs/blog/figcode/tools/skills/data/single-cell/spatial/copilot`），属于 Petri 私有；通用模型是 `manifest.permission.capability` + `assertChildPermission` 的收紧关系。
- 所有包对外 `private: true`、不发布；公共入口只经 `exports`，不暴露内部文件深路径。

### 0.2 通用约定

**模块格式（待拍板 D1）。** 建议 0.x 运行时以 CommonJS 为主，随包提供 `.d.ts` 类型声明（与现有 `@petri/kernel` / `@petri/kernel-adapters` 一致）；1.0 前再评估是否补 ESM 入口。本文的 TypeScript 签名是公共类型契约，不要求 0.x 立即发布 npm。

**错误模型。** 每个包导出自己的错误工厂/错误常量，但所有跨包错误必须满足同一结构，调用方按 `code` 判断而不是 `instanceof`：

```ts
export interface HostSdkError extends Error {
  name: 'HostSdkError';
  code: string;
  details?: Record<string, unknown>;
  retryable: boolean;
  cause?: unknown;
}

export interface HostLogger {
  debug?(message: string, meta?: Record<string, unknown>): void;
  info?(message: string, meta?: Record<string, unknown>): void;
  warn?(message: string, meta?: Record<string, unknown>): void;
  error?(message: string, meta?: Record<string, unknown>): void;
}
```

- 错误消息、`details`、日志**必须**经过密钥脱敏；token、API key、凭据值不得进入错误文本、事件或持久化数据。
- 跨包透传错误时必须保留 `code`、`details`、`retryable`；包装错误用 `cause` 保留原始错误。
- 同步校验错误直接 throw；异步 I/O 错误 reject；**工具执行层的可预期失败**以 `ToolResult{ok:false,error}` 返回，不 throw 到协议层（见 §2）。

**ID/时间/随机数。** 所有时间、ID 生成、随机源通过可选注入接口（`clock?: () => Date`、`idGenerator?: (prefix: string) => string`）；默认实现不得读取 `PETRI_*` 环境变量。

**取消。** 所有长操作接受 `signal?: AbortSignal`；中止时的错误 `code` 为 `aborted`，`retryable: false`。取消是本地放弃等待/关闭连接；protocol v1 没有服务端取消 RPC，不得声称已取消远端任务（见 §1.3）。

---

## 1. `@petri/host-protocol`

### 1.1 职责与非目标

**职责**：实现 protocol v1 的宿主侧网络客户端：

- `POST /protocol/v1/rpc`：`describe` / `capabilities` / `run_task` / `export_state` / `import_state`
- `GET /protocol/v1/events?taskId=&after=`：SSE 事件流、`after` 游标重连、seq 连续性校验、心跳注释帧忽略
- `POST /protocol/v1/tool-result`：宿主 `tool_call` 回调结果回传
- 握手与能力协商、Bearer token 经 `tokenProvider` 注入、TLS/SNI/CA、错误结构与脱敏

**非目标**：内核/服务端实现、状态机与 UI 投影（归 `host-run-state`）、策略/审批判定（归 `host-policy` / `host-tools`）、本地持久化（归 `host-runtime`）、环境变量解析（`createKernelProtocolClientFromEnv` 留在 Petri 适配层，不进公共 API）。

### 1.2 Public exports 与 TypeScript 签名

```ts
export const HOST_PROTOCOL_API_VERSION = 1 as const;
export const HOST_PROTOCOL_VERSION = 1 as const;
export const HOST_PROTOCOL_KINDS: readonly [
  'describe', 'capabilities', 'run_task', 'export_state', 'import_state'
];
export const TERMINAL_EVENT_TYPES: readonly [
  'task_completed', 'task_failed', 'task_cancelled'
];
export const HOST_PROTOCOL_ERROR_CODES: Readonly<Record<string, string>>;
```

```ts
export type ProtocolVersion = 1;
export type ProtocolKind = 'describe' | 'capabilities' | 'run_task' | 'export_state' | 'import_state';

export interface ProtocolRequest {
  protocolVersion: 1;
  id: string;
  kind: ProtocolKind;
  payload: Record<string, unknown>;
}

export interface ProtocolErrorPayload {
  code: string;
  message: string;
}

export interface ProtocolResponse<T = unknown> {
  protocolVersion: 1;
  requestId: string;
  ok: boolean;
  result?: T;
  error?: ProtocolErrorPayload;
}

/** 传输层 SSE 事件帧（protocol v1 冻结 schema 之外的开放 data 形状）。 */
export interface ProtocolEventEnvelope {
  protocolVersion: 1;
  taskId: string;
  seq: number;
  type: string;
  data: Record<string, unknown>;
  ts?: string;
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
```

#### 配置与注入

```ts
export type TokenProvider = () => string | Promise<string>;

export interface HostProtocolEndpoint {
  host?: string;              // 默认 '127.0.0.1'
  port: number;               // 1..65535，必填
  tls?: boolean;              // true 时使用 https，并启用下面 TLS 选项
  servername?: string;        // TLS SNI 与 Host 头
  ca?: string | Buffer;       // 自定义 CA（内部 CA 等）
  rejectUnauthorized?: boolean; // 默认 true
}

export interface ReconnectOptions {
  maxAttempts?: number;       // 默认 3
  delayMs?: number;           // 默认 50（线性退避 delayMs * attempt）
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
  path: string;               // 以 /protocol/v1/... 开头
  headers: Record<string, string>;
  body?: string | Uint8Array;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface HostTransportResponse {
  status: number;
  headers?: Record<string, string>;
  text: string;
}

export interface HostSseConnection {
  status: number;
  /** 逐个产出 SSE frame 文本（以空行分隔前的单帧，已去掉分隔符；注释帧由 client 忽略）。 */
  frames: AsyncIterable<string>;
  close(): void;
}

/** 传输抽象：默认由 createNodeHttpTransport 实现；浏览器/测试可注入自己的实现。 */
export interface HostProtocolTransport {
  requestJson(request: HostTransportRequest): Promise<HostTransportResponse>;
  openSse(request: HostTransportRequest): Promise<HostSseConnection>;
}

export function createNodeHttpTransport(
  endpoint: HostProtocolEndpoint,
  options?: { logger?: HostLogger }
): HostProtocolTransport;

export interface HostProtocolClientOptions {
  endpoint: HostProtocolEndpoint;
  token?: string;             // 便捷入参（只驻内存）；与 tokenProvider 同时给出时以 tokenProvider 为准
  tokenProvider?: TokenProvider;
  transport?: HostProtocolTransport; // 省略时用 createNodeHttpTransport(endpoint)
  requestTimeoutMs?: number;  // 默认 60000
  reconnect?: ReconnectOptions;
  idempotencyStore?: IdempotencyStore;
  toolTimeoutMs?: number;     // 宿主侧 tool 回调硬上限（收紧事件里的 timeoutMs）
  requiredFeatures?: readonly string[];
  requiredKernelContractVersion?: 1;
  logger?: HostLogger;
}
```

#### 握手、任务与事件流

```ts
export interface ProtocolHandshake {
  protocolVersion: 1;
  kernelContractVersion: 1;
  stateSchemaVersion: number | null; // 从 sdk.compatibilityMatrix 推导；未知为 null
  kernel: KernelDescription;
  sdk: SdkDescription;
  features: readonly string[];
  ports: readonly string[];
  requiredFeatures: readonly string[];
}

export interface ProtocolToolPermissions {
  granted: string[];
  required: string;
}

export interface ProtocolToolCall {
  callId: string;
  tool: string;
  arguments: Record<string, unknown>;
  idempotencyKey?: string;       // 服务端 v1 生成：sha256("v1:<taskId>:<callId>")
  permissions?: ProtocolToolPermissions;
  timeoutMs?: number;
  expiresAt?: string;
}

/** 结构化工具结果；error 允许字符串形态以兼容现有宿主回调。 */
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
  dispatcher?: ProtocolToolDispatcher;
  tools?: Record<string, ProtocolToolCallback>; // 旧式回调映射，优先级低于 dispatcher
  onEvent?: (event: ProtocolEventEnvelope) => void | Promise<void>;
  context?: Record<string, unknown>;            // 会被合并 context.async=true
  signal?: AbortSignal;
  reconnect?: ReconnectOptions;
  autoReconnect?: boolean;                      // 默认 true
  toolTimeoutMs?: number;
}

export interface StreamTaskEventsOptions {
  afterSeq?: number;                            // 默认 0；通常填上次 lastSeq
  dispatcher?: ProtocolToolDispatcher;
  tools?: Record<string, ProtocolToolCallback>;
  onEvent?: (event: ProtocolEventEnvelope) => void | Promise<void>;
  signal?: AbortSignal;
  reconnect?: ReconnectOptions;
  autoReconnect?: boolean;
  toolTimeoutMs?: number;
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

export interface HostProtocolClient {
  readonly apiVersion: 1;
  readonly protocolVersion: 1;
  connect(): Promise<ProtocolHandshake>;
  handshake(): ProtocolHandshake | null;
  describe(): Promise<DescribeResult>;
  capabilities(): Promise<CapabilitiesResult>;
  request<T = unknown>(kind: ProtocolKind, payload?: Record<string, unknown>): Promise<T>;
  runTask(task: Record<string, unknown>, context?: Record<string, unknown>): Promise<unknown>;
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
```

### 1.3 生命周期与调用顺序

**A. 构造与握手 `connect()`**

1. `createHostProtocolClient` 只做参数校验（port、transport、endpoint），不做 I/O、不发请求。
2. 首次需要连接的操作（显式 `connect()`，或 `runTaskStream` / `streamTaskEvents` 前的隐式连接）调用 `connect()`；**single-flight**，并发调用共享同一个 Promise。
3. `connect()` 依次或并发调用：
   - `POST /protocol/v1/rpc` `kind: 'describe'` → 校验 `protocolVersion === 1`、`kernel.contractVersion === requiredKernelContractVersion`（默认 1）；不满足抛 `protocol_version_mismatch` / `compat_mismatch`。
   - `POST /protocol/v1/rpc` `kind: 'capabilities'` → 记录 `features`、`ports`；校验调用方声明的 `requiredFeatures`（默认空数组，不强制 `task_events`，以便仅用同步 RPC 的宿主也能 connect）；缺项抛 `capability_missing`（`details.missingFeatures`）。
4. 每次 HTTP 请求前调用 `tokenProvider()`（若配置）获取 token；token 仅驻内存，不写入日志、错误消息或持久化；请求失败文本做 token 脱敏。响应 401 → `unauthorized`，不重试。
5. 握手结果缓存在 `handshake()`；失败不缓存成功态，再次 `connect()` 可重试。

**B. `runTaskStream(task, options)`（含本地工具回调）**

```text
runTaskStream(task, opts)
  1. 确保 connect() 成功；流式路径隐式要求 capabilities.features 含 task_events；
     若提供 dispatcher/tools 且缺 tool_call_callbacks → capability_missing
  2. POST /protocol/v1/rpc  { protocolVersion:1, id, kind:'run_task',
       payload:{ task, context:{ ...opts.context, async:true } } }
  3. 校验响应 envelope: protocolVersion/requestId/ok
     - result.taskId 不存在 → invalid_task_response
     - task.id 存在且 != result.taskId → task_id_mismatch
     - result.status 不是 accepted/running → 直接返回该结果（events:[], lastSeq:0）
  4. 打开 SSE: GET /protocol/v1/events?taskId=<id>&after=0
     headers: Authorization, Accept: text/event-stream
  5. 逐帧处理:
     - 忽略空行/注释帧（`: heartbeat ...`）
     - data: 行拼 JSON；校验 protocolVersion=1 / taskId / seq(整数) / type(字符串)
     - seq <= lastSeq: 忽略（重放幂等）
     - seq !== lastSeq + 1: 抛 event_sequence_gap（不自动跳过，不伪造连续性）
     - type === 'tool_call':
         a) 校验 callId；已 postedCalls 则跳过
         b) 权限复核: permissions.required 不在 granted（且 granted 不含 '*'）→ 本地结果
            { ok:false, error:{ code:'permission_denied', message:'Host callback lacks permission: <required>' } }
         c) 通过 dispatcher 或 tools[name] 调用；无 dispatcher 且无回调 → { ok:false, error:{ code:'tool_not_available', ... } }
         d) timeout = min(event.timeoutMs ?? toolTimeoutMs ?? 60000, opts.toolTimeoutMs?)
         e) 以 AbortController + 定时器中止；超时返回 { ok:false, error:{ code:'timeout', ... } }
         f) 结果规范化，按 callId 与 idempotencyKey 记入内存；有 idempotencyStore 时先查后写
            key = `${taskId}:${idempotencyKey}`
         g) POST /protocol/v1/tool-result { protocolVersion:1, taskId, callId, idempotencyKey?, result }
            最多 3 次重试（30ms/60ms 退避）；unauthorized / tool_call_not_found /
            tool_call_task_mismatch / tool_call_idempotency_mismatch 不重试
         h) lastSeq = event.seq；push event；await onEvent(event)
     - 其他事件: lastSeq = event.seq；push event；await onEvent(event)
     - type ∈ TERMINAL_EVENT_TYPES: 以该事件终止
  6. 连接提前关闭或网络错误:
     - non-retryable: unauthorized, task_not_found, events_unavailable(410), invalid_event_cursor,
       invalid_event_frame, invalid_event_envelope, event_task_mismatch, event_sequence_gap
       → 立即抛对应错误
     - 其他错误: 若 autoReconnect=false → 抛；否则以 after=lastSeq 重建 SSE，
       最多 reconnect.maxAttempts 次（默认 3，delayMs * attempt 退避）；
       重试耗尽抛 event_stream_disconnected（details.lastSeq）
  7. 终态映射 task_completed→completed / task_failed→failed / task_cancelled→cancelled，
     返回 { taskId, status, output, error, events, lastSeq, reconnectAttempts }
```

- **顺序语义**：与 `@petri/host-protocol`（`core/packages/host-protocol/index.js`；旧 `core/petri-server/kernel-protocol/client.js` 已于 H5 删除）保持一致——`tool_call` 先 dispatch/回传 `tool-result`，再 `push` 事件并调用 `onEvent`；seq 在完成后推进。需要“开始执行”反馈的宿主可通过 `dispatcher.dispatch` / `audit` 自行观测。
- **游标错误**：服务端 `after` 超出范围返回 HTTP 410 `events_unavailable`；客户端**必须**原样抛 `events_unavailable`（`details.status=410`），不得静默重置 `after=0`。宿主应改为从 `export_state` 或 host-runtime 快照恢复。
- **取消**：`signal` 中止仅关闭本地 SSE/中止本地工具回调并 reject `aborted`；protocol v1 无取消 RPC，远端任务可能继续运行（`host-run-state` 应显示为本地已知中止，不伪造服务端终态）。
- `streamTaskEvents(taskId, options)` 复用同一 SSE/回调/重连逻辑，但不调用 `run_task`；用于事件桥重连或跟跑已存在任务。它同样隐式要求 `task_events`（有 dispatcher/tools 时要求 `tool_call_callbacks`）。`runTaskStream` 等价于 `run_task(async)` + `streamTaskEvents`。SSE 的 `after=0` 重放会重新收到历史 `tool_call`，由本实例的 `postedCalls` 与 `idempotencyStore` 防重复执行；跨进程/重启场景必须注入持久 `idempotencyStore`，否则回调侧仍需按 `taskId/callId` 做幂等保护。

**C. `exportState()` / `importState(envelope)`**

- 通过 `rpc('export_state')` / `rpc('import_state')` 原样转发开放 payload；客户端只校验 envelope 与错误，不解析/重写状态数据。状态 schema 版本兼容在宿主导入前由 `host-runtime` 或调用方检查（`unsupported_state_schema_version` 等服务端错误原样透传）。
- `close()`：中止进行中的 SSE 与重试定时器、拒绝未完成请求（`aborted`），幂等；不改变服务端状态。

### 1.4 错误模型与兼容协商

| 阶段 | 错误码（`HostSdkError.code`） | 说明 / retryable |
| --- | --- | --- |
| 构造 | `invalid_protocol_endpoint`、`invalid_protocol_kind`、`invalid_task_payload`、`invalid_transport` | 参数错误；`false` |
| 握手/版本 | `protocol_version_mismatch`、`unsupported_protocol_version`、`compat_mismatch`、`capability_missing` | 不可兼容 fail-closed；`false` |
| 鉴权 | `unauthorized` | 401 或 `error.code='unauthorized'`；`false`，不重试、不回显 token |
| 传输 | `network_error`、`request_timeout`、`event_stream_timeout`、`event_stream_error`、`invalid_protocol_json`、`protocol_request_mismatch`、`invalid_protocol_response` | timeout/network 可按策略重试；协议不匹配不重试 |
| 任务/事件 | `invalid_task_response`、`task_id_mismatch`、`task_already_exists`、`resume_task_not_found`、`event_task_mismatch`、`invalid_event_frame`、`invalid_event_envelope`、`event_sequence_gap`、`event_stream_closed`、`event_stream_disconnected`、`events_unavailable`、`invalid_event_cursor`、`task_not_found` | 缺口/410/非法信封一律不自动重连；断流可按 `autoReconnect` 重试后抛 `event_stream_disconnected` |
| 工具回调 | `tool_permission_denied`（兼容别名；新结构化结果用 `permission_denied`）、`tool_not_available`（旧回调路径）、`tool_timeout`/`timeout`、`tool_execution_failed`/`tool_failed`、`invalid_tool_result`、`tool_result_failed`、`tool_call_not_found`、`tool_call_task_mismatch`、`tool_call_idempotency_mismatch` | 工具结果回传失败最多 3 次重试；四个确定性错误不重试 |
| 本地取消 | `aborted` | 宿主主动取消；`false` |

**版本兼容协商**

- `protocolVersion` 必须严格等于 1；`kernelContractVersion` 必须为 1（可通过 `requiredKernelContractVersion` 显式声明）。不满足即 fail-closed：抛错、不降级、不回落到进程内 kernel、不尝试猜测兼容。
- `capabilities.features` 是新增能力的唯一协商面：未知 feature 必须忽略；调用方通过 `requiredFeatures` 或工具存在性要求必需 feature（如 `tool_call_callbacks`、`state_persistence`）；缺失必需项返回 `capability_missing`。
- `sdk.compatibilityMatrix` 存在且含 `protocolVersion = 1` 的 `current` 行时，用于推导 `stateSchemaVersion`；结式为 `null` 表示未知，涉及状态导入导出时由调用方校验 envelope 的 `schemaVersion`。
- 冻结基线位于 `core/packages/kernel/sdk/protocol.v1.freeze.json`；任何 envelope 字段/语义破坏只能进入 protocol major，`host-protocol` 不自行扩展必填字段。

### 1.5 调用示例（伪代码）

```ts
import { createHostProtocolClient } from '@petri/host-protocol';

const client = createHostProtocolClient({
  endpoint: { host: '127.0.0.1', port: 47890, tls: false },
  tokenProvider: async () => readTokenFromHostSecretStore(),
  reconnect: { maxAttempts: 3, delayMs: 50 },
  idempotencyStore: durableStore, // 可由 @petri/host-runtime 提供
  requiredFeatures: ['task_events'],
});

const handshake = await client.connect();
console.log(handshake.protocolVersion, handshake.kernelContractVersion, handshake.features);

const result = await client.runTaskStream(
  { id: 't1', goal: 'summarize workspace', tools: ['workspace_read'], permissions: ['workspace.read'] },
  {
    dispatcher,
    onEvent: (event) => console.log(event.seq, event.type),
    context: { host: 'my-host', workspaceId: 'w1' },
  }
);
console.log(result.status, result.output, result.lastSeq);
await client.close();
```

---

## 2. `@petri/host-tools`

### 2.1 职责与非目标

**职责**：定义宿主工具 manifest v1（对应现有 `core/petri-server/agent-tools/tool-contract-v2.js` 的字段语义）、工具注册表、通用本地工具包、协议 `tool_call` 分发器（权限复核、审批门、幂等、审计、超时/取消、结果规范化）。

**首批工具包**：`workspace_list`、`workspace_find`、`workspace_search`、`workspace_read`、`workspace_write`、`workspace_replace`、`workspace_exec`、`workspace_exec_background`、`process_status`、`process_stop`。实现素材参考 `core/petri-server/agent-tools/workspace-tools.js`（1629 行）与 `workspace-tools/internals.js`，但必须剥离 `projects` 表查询、`authorizeProject`、G0 基线校验等 Petri 私有耦合，改为 `resolveWorkspace(ctx)` 注入。

**非目标**：Petri 124 个工具目录（53 golden-core 中仍含领域工具）、知识/3D/媒体/结果域工具、MCP/skill/pack 目录、UI 摘要文案、项目权限系统、定时任务、数据库 schema。`ask_user_question` 等 HITL 工具 0.1 不放进核心工具包（见待拍板 D6）。

### 2.2 Public exports 与 TypeScript 签名

```ts
export const HOST_TOOLS_API_VERSION = 1 as const;
export const HOST_TOOL_MANIFEST_VERSION = 1 as const;
export const TOOL_CONTRACT_VERSION = '2.0' as const;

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
```

```ts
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
  capability: string;          // 如 workspace.read / workspace.write / workspace.exec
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
  timeoutMs: number;           // 正数；实际执行取 min(manifest, 调用方上限, 事件 timeoutMs)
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
  name: string;                // ^[A-Za-z0-9_.:-]{1,128}$；provider 投影名由宿主适配层映射
  title?: string;              // 仅供宿主 UI 使用，SDK 不解释
  description: string;
  inputSchema: JsonSchema;
  outputSchema?: JsonSchema;
  source: { kind: ToolSourceKind; id?: string; version?: string };
  permission: ToolPermission;
  idempotency: ToolIdempotency;
  execution: ToolExecutionPolicy;
  errorModel: 'tool-contract-v2'; // 对应 tool-contract-v2 的 2.0 错误语义
  audit: ToolAuditMeta;
  metadata?: Record<string, unknown>; // 宿主私有透传，SDK 不解释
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
```

#### 注册表与工具包

```ts
export interface ToolRegistryOptions {
  validate?: boolean;          // 默认 true：加载时逐项 validateToolManifest，失败 fail-closed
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

export function createToolRegistry(
  tools: HostTool[],
  options?: ToolRegistryOptions
): HostToolRegistry;

/** 转为 kernel ToolRegistry port 形状（仅 in-process 内核宿主使用；见 §2.3 双模式说明）。 */
export function toKernelToolRegistry(registry: HostToolRegistry): {
  listTools(): Array<{ name: string; description: string; contract: Record<string, unknown> }>;
  getTool(name: string): { name: string; description: string; contract: Record<string, unknown> } | null;
  execute(name: string, args: Record<string, unknown>, meta?: Record<string, unknown>): Promise<ToolResult>;
};
```

```ts
export interface WorkspaceDescriptor {
  workspaceId: string;
  root: string;                // 绝对路径；host-tools 负责 realpath 规范化与包含校验
  readOnly?: boolean;
  deniedPaths?: string[];      // 追加敏感/禁止段（相对 workspace root）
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

export interface WorkspaceToolPackOptions {
  resolveWorkspace: WorkspaceResolver;
  fs?: WorkspaceFsAdapter;     // 默认 Node fs 适配器
  process?: HostProcessAdapter; // 默认 Node child_process 适配器（POSIX/Windows 分支）
  limits?: {
    maxReadBytes?: number;     // 默认 2 * 1024 * 1024
    maxReadLines?: number;     // 默认 240，最大 1000
    maxWriteBytes?: number;    // 默认 1024 * 1024
    maxCommandBytes?: number;  // 默认 64 * 1024
    maxOutputBytes?: number;   // 默认 1024 * 1024
    defaultCommandTimeoutMs?: number; // 默认 120000
    maxCommandTimeoutMs?: number;     // 默认 30 * 60 * 1000
    maxEntries?: number;       // 默认 200
    maxFiles?: number;         // 默认 5000
  };
  /** 宿主追加的命令策略；默认只做通用路径/敏感段/命令风险可见化，不含 Petri 专属规则。 */
  commandPolicy?: {
    strictDenylist?: boolean;
    extraDeny?: Array<{ pattern: RegExp; reason: string }>;
  };
  audit?: ToolAuditSink;
  onEvent?: (event: ToolRuntimeEvent) => void | Promise<void>;
}

export function createWorkspaceToolPack(
  options: WorkspaceToolPackOptions
): HostTool[];
```

#### 协议分发器

```ts
/** 由 @petri/host-policy 的结构化决策对象满足；避免 host-tools 运行时依赖 host-policy。决定函数必须同步。 */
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
    approval?: { scope?: 'once' | 'task' | 'always'; ttlMs?: number; editable?: boolean };
    risk?: { capability?: string; riskTier?: ToolRiskTier; sideEffect?: ToolSideEffect };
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
  }>;
}

export interface ToolAuditSink {
  append(entry: Record<string, unknown>): void | Promise<void>;
}

export interface ToolDispatchEvent {
  type: 'tool_call' | 'tool_result' | 'tool_denied' | 'tool_job_updated';
  taskId: string;
  callId?: string;
  tool?: string;
  data?: Record<string, unknown>;
  ts: string;
}

export interface ToolIdempotencyStore extends IdempotencyStore { // IdempotencyStore 来自 @petri/host-protocol（仅 type-only）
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
  toolTimeoutCapMs?: number;   // 默认 60000
  maxOutputBytes?: number;     // 默认 1024 * 1024（超出截断并标 meta.truncated）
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
    meta: { taskId: string; signal?: AbortSignal }
  ): Promise<ToolResult>;
}

export function createProtocolToolDispatcher(
  options: ToolDispatcherOptions
): ProtocolToolDispatcher;
```

### 2.3 生命周期与调用顺序

**A. 工具加载与校验**

1. `defineTool(manifest, execute)` 只构造对象，不注册全局状态；`createToolRegistry` 默认逐项 `validateToolManifest`，任何不合法 manifest 立即抛 `invalid_tool_manifest`（fail-closed，不静默跳过）。
2. 校验规则：`manifestVersion === 1`；name 匹配 `^[A-Za-z0-9_.:-]{1,128}$`；`inputSchema` 是对象；`permission.capability` 非空；`riskTier/sideEffect/idempotency.mode` 在枚举内；`execution.timeoutMs` 为正整数；`errorModel === 'tool-contract-v2'`；`audit.eventTypes` 合理；未知顶层字段忽略（前向兼容），未知枚举值报错。
3. 外部工具（MCP/skill/pack）用 `describeExternalToolContract` 保守缺省：`needsApproval: true`、非只读时 `non-idempotent`、`riskTier: 'R2'`、`timeoutMs` 由宿主给默认值。

**B. 协议 `tool_call` → dispatcher 执行顺序**

```text
dispatch(call, { taskId, signal })
  1. 校验 callId / tool / arguments(object)；不合法 → ToolResult{ok:false,error:{code:'invalid_arguments'}}
  2. 查 registry.getTool(tool)；不存在 → ToolResult{ok:false,error:{code:'unknown_tool'}}
  3. 记录 callId → 幂等键（缺省 sha256(name+canonical(args))，若给了 event.idempotencyKey 用它）
     - 若 idempotencyStore 有 claim()：先 claim；已被占用且已完成 → 直接返回缓存结果；
       占用中且非幂等 → 返回 {ok:false,error:{code:'tool_failed',details:{reason:'in_progress_or_indeterminate'},retryable:false}}
     - 仅 get/set 的 store：get 命中即返回（pure/keyed/idempotent 允许自动回放；non-idempotent 命中需视为显式确认结果，不得盲目复用失败态）
  4. 权限复核：若 call.permissions 给出且 required 不在 granted（且无 '*'）→
     {ok:false,error:{code:'permission_denied', message:'Host callback lacks permission: <required>'}}
     （host-protocol 已先复核；这里是纵深防御）
  5. 策略判定（若注入 policy）：拖入 taskId/tool manifest/args/grantedPermissions：
     - deny → {ok:false,error:{code:'permission_denied', details:{reason}}}
     - approval → 调用 approval.requestAndWait({ taskId, toolName, args, guardKey, scope, ttlMs, inputEditable:true })
         * 无 approval 服务/无 presenter/等待被中断 → fail-closed：permission_denied（details.reason='approval_unavailable'）
         * status='approved' → 若提供 updatedInput 则替换 args（使用 effectiveFingerprint 记录审计）
         * status='denied' → permission_denied（details.reason='approval_denied'）
         * status='expired'/'cancelled' → permission_denied（details.reason='approval_expired'/'approval_cancelled'）
         * observation=true 的 allow 仅记录，不阻断
     - allow → 继续
     - 无 policy → 视为 allow（兼容旧式纯回调路径；生产宿主应当注入 policy）
  6. 执行 execute(args, { taskId, callId, idempotencyKey, signal, timeoutMs, grantedPermissions })
     实际超时 = min(manifest.execution.timeoutMs, call.timeoutMs ?? cap, cap)
     - 超时/中止：中止 signal，返回 {ok:false,error:{code:'timeout'|'tool_cancelled', retryable:...}}
     - 抛出异常：规范化为 {ok:false,error:{code:'tool_failed' 或 error.code∈ToolErrorCode, message, retryable}}
  7. normalizeToolResult（缺省 data:null, artifacts:[], error:null）；输出超 maxOutputBytes 时截断 data/preview 并置 meta.truncated=true
  8. 审计 append（脱敏）：call 记录（工具名/参数摘要/策略/审批 requestId/时间）与 result 记录（ok/错误/耗时/产物摘要）
  9. idempotencyStore 写完成结果；onEvent 发 tool_result/tool_denied（若注入）
 10. 返回结构化 ToolResult（绝不把宿主异常直接抛给协议层；协议层只看到 result）
```

- **双模式权限说明**：in-process 内核宿主把 `policyEngine.evaluate` 作为 kernel `Policy` port、把 `createApprovalHandler(approvalService)` 作为 kernel `ApprovalHandler`，内核负责 `approval` 决策；协议模式下服务端只检查 task 的能力上限，本地副作用前的**最终门**在 `host-tools` dispatcher（调用 `host-policy`）。两种模式都必须保证“策略只能收紧，不能超出 granted capability / trust ceiling”。
- **非幂等工具**：`non-idempotent` 且无持久幂等状态时，重连重放不得自动重复执行；dispatcher 必须在 `claim`/`get` 上 fail-closed 或要求重新审批。持久幂等默认由 `host-runtime.idempotency` 提供。
- **后台进程**：`workspace_exec_background` / `process_status` / `process_stop` 的进程句柄由进程适配器管理；宿主经 `onEvent`/`audit` 把 `jobId/pid/status` 写入 `host-runtime.toolJobs`，`host-tools` 不直接持有数据库。
- **路径安全**：`resolveWorkspace` 返回 root 后，所有路径先做相对路径规范化、realpath 包含校验、敏感段拒绝（`.git/.ssh/.env` 等默认拒绝，允许注入追加），符号链接逃逸 fail-closed；`workspace_exec` 的 cwd 同样限制在 root 内。平台 shell 选择（auto/posix/powershell/cmd）与进程树终止由进程适配器负责，需在 H2 做 macOS/Linux/Windows 定向测试。

### 2.4 配置/注入与错误模型

- 必需注入：`resolveWorkspace`。可选注入：`fs`、`process`、`limits`、`commandPolicy`、`audit`、`onEvent`、`policy`、`approval`、`idempotencyStore`、`redact`。
- 不读取 `PETRI_*` 环境变量；不查询 `projects` 表；不引用 G0 基线或 Petri 用户身份。
- 错误归一化：manifest/schema 校验错误 `invalid_tool_manifest`；分发错误映射到 `ToolErrorCode` 八值；权限/审批拒绝统一 `permission_denied` 并在 `details.reason` 区分子因；`unknown_tool` 可由 `host-protocol` 旧回调路径映射为 `tool_not_available`。

### 2.5 调用示例（伪代码）

```ts
import { defineTool, createToolRegistry, createWorkspaceToolPack, createProtocolToolDispatcher } from '@petri/host-tools';

const extraTool = defineTool(
  {
    manifestVersion: 1,
    name: 'workspace_read',
    description: 'Read a UTF-8 text file inside the current workspace.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    source: { kind: 'host', id: 'local-workspace' },
    permission: { capability: 'workspace.read', readOnly: true, destructive: false, needsApproval: false, riskTier: 'R0', sideEffect: 'none' },
    idempotency: { mode: 'pure', keyStrategy: 'none' },
    execution: { timeoutMs: 30000, cancellable: true, concurrentSafe: true },
    errorModel: 'tool-contract-v2',
    audit: { eventTypes: ['tool_call', 'tool_result'], replayable: true },
  },
  async (args, ctx) => ({ ok: true, data: { path: args.path } })
);

const pack = createWorkspaceToolPack({
  resolveWorkspace: (ctx) => myHost.resolveWorkspace(ctx.workspaceId),
});

const registry = createToolRegistry(pack);
const dispatcher = createProtocolToolDispatcher({
  registry,
  policy: policyEngine,      // @petri/host-policy
  approval: approvalService,
  idempotencyStore: runtime.idempotency,
  audit: runtime.audit,
});

const result = await dispatcher.dispatch(
  { callId: 'call_1', tool: 'workspace_read', arguments: { path: 'README.md' }, permissions: { granted: ['workspace.read'], required: 'workspace.read' } },
  { taskId: 't1' }
);
```

---

## 3. `@petri/host-policy`

### 3.1 职责与非目标

**职责**：宿主侧的权限/审批策略实现：

- 规则引擎（`allow / ask / deny / observe`）→ kernel `Policy` 三值决策 `allow | approval | deny`
- 信任天花板（`untrusted` 只能收紧到只读；`trusted/inherit` 原样）
- 审批请求生命周期（创建、去重、等待、决定、过期、取消、参数编辑后的生效指纹、持久化接口）
- 一次性执行准入（issue / consume，防重放与参数篡改）
- 审批展示回调的宿主无关适配（CLI/Web/桌面/IM 各自实现 presenter）

**非目标**：账号/管理员模块权限、Petri 的 `projects`/用户表、Express 中间件、UI 弹窗组件、审批后的工具执行本身（归 `host-tools`）、持久化实现（归 `host-runtime`）。`kernel/harness/approval-tiers.js` 的三档 `read/write/destructive` 语义可作为默认规则配置参考，但不硬编码进核心。

### 3.2 Public exports 与 TypeScript 签名

```ts
export const HOST_POLICY_API_VERSION = 1 as const;

export const POLICY_DECISIONS = ['allow', 'approval', 'deny'] as const;
export type PolicyDecisionValue = typeof POLICY_DECISIONS[number];

export const POLICY_RULE_ACTIONS = ['allow', 'ask', 'deny', 'observe'] as const;
export type PolicyRuleAction = typeof POLICY_RULE_ACTIONS[number];

export const APPROVAL_STATUSES = ['pending', 'approved', 'denied', 'expired', 'cancelled'] as const;
export type ApprovalStatus = typeof APPROVAL_STATUSES[number];
export const APPROVAL_SCOPES = ['once', 'task', 'always'] as const;
export type ApprovalScope = typeof APPROVAL_SCOPES[number];

export const TRUST_LEVELS = ['inherit', 'trusted', 'untrusted'] as const;
export type TrustLevel = typeof TRUST_LEVELS[number];

export const ACCESS_MODES = ['read', 'plan', 'workspace-write', 'full'] as const;
export type AccessMode = typeof ACCESS_MODES[number];
```

```ts
// 仅类型引用（import type）：ToolRiskTier、ToolSideEffect、HostToolManifest 来自 @petri/host-tools；运行时不依赖。
export interface PolicyRule {
  id: string;
  priority?: number;           // 数值越大越先匹配；缺省 0；同优先级按声明顺序，先匹配先赢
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
    manifest?: HostToolManifest;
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
  code: string;                // 如 policy_allow / policy_rule_denied / policy_ask / trust_ceiling_read_only / policy_observe
  observation?: boolean;       // observe 规则命中时为 true；decision 仍为 allow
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

export interface PolicyEngineOptions {
  rules?: readonly PolicyRule[];
  /** 默认策略：未命中任何规则时使用。建议 defaultDecision='approval'（写类默认需确认），readOnly 缺省放行。 */
  defaultDecision?: 'allow' | 'approval' | 'deny';
  defaultApprovalTtlMs?: number;   // 默认 10 * 60 * 1000
  admission?: ExecutionAdmissionOptions;
  clock?: () => Date;
  onDecision?: (record: {
    at: string;
    input: PolicyInput;
    decision: PolicyDecision;
  }) => void | Promise<void>;
  logger?: HostLogger;
}

export interface HostPolicyEngine {
  readonly apiVersion: 1;
  /** 完整决策面（含 risk/approval/observation 等宿主字段）。 */
  decide(input: PolicyInput): PolicyDecision;
  /** kernel Policy port 兼容面：只返回三值与 reason。 */
  evaluate(input: PolicyInput): { decision: PolicyDecisionValue; reason: string };
  /** 一次性执行准入服务（若 options.admission 配置）。 */
  readonly admission: ExecutionAdmissionService;
}

export function createPolicyEngine(options?: PolicyEngineOptions): HostPolicyEngine;

export function applyTrustCeiling(accessMode: AccessMode | string, level: TrustLevel | string): AccessMode | string;
```

#### 审批服务

```ts
export interface ApprovalRequestInput {
  taskId: string;
  toolName: string;
  args: Record<string, unknown>;
  fingerprint?: string;        // 缺省：sha256(canonicalStringify({name,args})) 的 hex（32 位前缀，对齐 helpers/approval-request-store.js 的 callFingerprint；实现可用注入覆盖）
  guardKey?: string;
  scope?: ApprovalScope;       // 默认 'once'
  ttlMs?: number;              // 默认 10 分钟
  inputEditable?: boolean;
  context?: Record<string, unknown>;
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
  presenter?: ApprovalPresenter; // 可选；UI 宿主通常不用，由 UI 调 decide()
  onEvent?: (event: ApprovalEvent) => void | Promise<void>;
  clock?: () => Date;
  idGenerator?: (prefix: string) => string;
  defaultTtlMs?: number;
  defaultScope?: ApprovalScope;
  redact?: (value: unknown) => unknown;
  logger?: HostLogger;
}

export interface ApprovalResolution {
  requestId: string;
  ok: boolean;                 // status === 'approved'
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
    decision: 'approved' | 'denied';
    scope?: ApprovalScope;
    reason?: string;
    actor?: string;
    updatedInput?: Record<string, unknown>;
  }): Promise<ApprovalRequest>;
  wait(requestId: string, options?: { signal?: AbortSignal; timeoutMs?: number }): Promise<ApprovalResolution>;
  /** 创建 + 等待决定；若 options.presenter 或构造时 presenter 存在则自动驱动展示。 */
  requestAndWait(
    input: ApprovalRequestInput,
    options?: { signal?: AbortSignal; presenter?: ApprovalPresenter; timeoutMs?: number }
  ): Promise<ApprovalResolution>;
  cancel(requestId: string, reason?: string): Promise<ApprovalResolution>;
  cancelTask(taskId: string, reason?: string): Promise<void>;
  sweepExpired(now?: Date): Promise<number>;
  /** kernel ApprovalHandler 适配：requestApproval(input) → {approved, reason} */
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
```

#### 一次性执行准入

```ts
export interface ExecutionAdmissionOptions {
  mode?: 'observe' | 'enforce'; // 默认 'observe'（与现有 execution-admission 一致）
  ttlMs?: number;               // 默认 5 分钟
  clock?: () => Date;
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
  issue(input: { taskId: string; fingerprint: string; ctxSnapshot?: Record<string, unknown>; ttlMs?: number }): {
    token: ExecutionToken;
    tokenHash: string;
  };
  consume(input: {
    token: ExecutionToken;
    taskId?: string;
    fingerprint?: string;
    ctxSnapshot?: Record<string, unknown>;
    expect?: { taskId?: string; fingerprint?: string; ctxSnapshot?: unknown };
  }): {
    ok: boolean;
    mode: 'observe' | 'enforce';
    verdict: boolean;
    reason: string;
    tokenHash?: string;
    detail?: Record<string, unknown>;
  };
  inspect(input: {
    token: ExecutionToken;
    taskId?: string;
    fingerprint?: string;
    ctxSnapshot?: Record<string, unknown>;
  }): { ok: boolean; reason: string; detail?: Record<string, unknown> };
}

export function createExecutionAdmissionService(options?: ExecutionAdmissionOptions): ExecutionAdmissionService;
```

### 3.3 生命周期与调用顺序

**A. 策略判定 `decide(input)`**

1. 归一化输入：由 `tool.manifest` 或 `tool.contract` 取能力/风险；缺 `riskTier` 默认 `'R2'`，缺 `capability` 默认 `'read'`；缺 `context.accessMode` 视为 `'full'` 仅在策略层判断（不改变内核契约）。
2. 信任天花板：`trustLevel === 'untrusted'` 且 `accessMode ∈ {workspace-write, full}` → 生效档位降为 `read`，记录 `trust_ceiling`；只收紧不放宽。`applyTrustCeiling` 纯函数可单独用。
3. 能力上限：若 `context.grantedPermissions` 已给出且不含所需 capability（且不含 `'*'`）→ 决策 `deny`（`code: 'capability_not_granted'`），任何规则都不得越过该上限。
4. 应用 `accessMode`：`read`/`plan` 档位下，副作用非 `none` 且非只读工具 → `deny`（`code:'access_mode_read_only'`）。
5. 规则匹配：按 `priority` 降序（同优先级按声明序）取第一条全部 `match` 条件成立的规则；`match` 未写字段不参与匹配。动作映射：
   - `allow` → `allow`
   - `ask` → `approval`（`approval.scope = rule.requireApprovalScope ?? 'once'`，`editable = rule.inputEditable ?? true`）
   - `deny` → `deny`
   - `observe` → `allow` + `observation: true`（`code: 'policy_observe'`），只进入审计，不阻断
6. 无规则命中：`defaultDecision` 若配置则用之；否则 `readOnly === true` → `allow`，否则 `approval`（安全默认；`approval` 时 `needsApproval === false` 仍按默认策略，不会被“manifest 说不需审批”自行放宽）。
7. 输出 `PolicyDecision` 并（若配置）同步/异步调用 `onDecision` 审计；决策函数本身**不得做 I/O**、不得阻塞等待审批（等待在 `ApprovalService`）。
8. `evaluate(input)` 只返回 `{decision, reason}` 以匹配 `core/packages/kernel/ports/policy.js` 的 `Policy` port。

**B. 审批生命周期**

```text
requestAndWait(input, options)
  1. create(input):
     - 计算 fingerprint（缺省 hash(canonical(name+args))）与 effectiveFingerprint
     - 同 taskId + fingerprint + guardKey 的 pending 请求已存在 → 幂等返回旧请求
     - 构造 status='pending'、expiresAt=now+ttl，写 store，emit approval_requested
     - 建立 waiter（内存 Map）；若已过期则直接转 expired
  2. 若配置 presenter（构造参数或 options.presenter）：
     - 调用 presenter.requestApproval(脱敏后的 presentation, signal)
     - 成功得到 approved/reason/updatedInput/actor → 转为 decide()（默认 scope 按请求）
     - presenter 抛错/中止 → 不自动批准；按拒绝或取消处理并记录
  3. UI 驱动宿主（无 presenter）：
     - UI 通过 onEvent 或 listPending(taskId) 看到 pending
     - 用户操作后调用 decide({requestId, decision, scope?, reason?, actor?, updatedInput?})
  4. decide():
     - 仅 pending 可决定；已过期 → 置 expired 并返回 expired（不得接受迟到的批准）
     - updatedInput 仅当 request.inputEditable=true 时允许；计算新的 effectiveFingerprint 并保存 effectiveArgs
     - scope='always' 只有在规则/请求显式允许时才接受（默认拒绝持久授权）
     - 写 store（状态/决定人/时间/reason/effective args），resolve 所有 waiter，emit approval_resolved
  5. wait()/requestAndWait() 返回 ApprovalResolution；超时或 signal 中止时：
     - 超时：sweepExpired 将 pending 置 expired，waiter 收到 expired
     - signal 中止：waiter 收到 cancelled（不自动改服务端工具状态；dispatcher 返回 tool_cancelled/permission_denied）
  6. cancelTask(taskId)：任务终止/取消时把该 task 所有 pending 置 cancelled 并唤醒 waiter
  7. 重启恢复：startup 由宿主调用 sweepExpired() + listPending()；未决审批可从 store 恢复继续等待或由 UI 重新展示
```

- **审批卡/事件不直接进入内核 SSE seq**：`onEvent` 的 `approval_requested/resolved` 由宿主送入 `host-run-state`（`source:'host'`），持久化由 `host-runtime` 完成；不向 protocol v1 的 `seq` 空间插入事件。
- **参数编辑**：一次批准绑定“生效参数”的 `effectiveFingerprint`；原始参数重试不得自动放行；dispatcher 执行时使用生效参数并审计原始/生效差异。
- **`asApprovalHandler()`**：in-process 内核路径用；`taskId` 缺失时使用宿主传入的合成 task 或 `'kernel'`，`requestApproval` 返回 `{approved, reason}`，其余富字段丢弃（内核只消费该形状）。

**C. 执行准入生命周期**

1. 策略判定之后、真实执行前由宿主/dispatcher 调用 `admission.issue({taskId, fingerprint, ctxSnapshot})` 获取一次性 token 与 `tokenHash`。
2. 执行边界调用 `consume({token, expect})`：校验 `v=1`、未过期、taskId/fingerprint/ctxSnapshotHash 匹配、nonce 未用过；成功即记入已消耗（内存 Map，过期惰性回收），重放/过期返回 `verdict:false`。
3. `mode='observe'` 时 `ok` 恒为 true 但 `verdict` 反应真实结果，调用方须审计；`mode='enforce'` 时 `ok=false` 必须拒绝执行。
4. 0.1 的 nonce 仅进程内（沿用 `core/shared-backend/execution-admission.js` 语义）；跨进程/重启一次性语义需后续持久化改造，文档必须如实标注。

### 3.4 配置/注入与错误模型

- 注入：`store`（必需，来自 `host-runtime.approvals`）、`presenter`（可选）、`onEvent`、`clock`、`idGenerator`、`redact`；`rules`、`defaultDecision`、`admission`。
- 不读取文件路径（Petri 的 `tool-approval-policy.json` / `trust-policy.json` 文件加载留在 Petri 适配层，可构造规则/trust 注入）。
- 错误码：`invalid_policy_input`、`invalid_policy_decision`、`policy_rule_invalid`（配置期 fail-fast）；`approval_not_found`、`approval_already_decided`、`approval_expired`、`approval_updated_input_not_allowed`、`approval_scope_not_allowed`、`execution_admission_missing`、`execution_admission_expired`、`execution_admission_replayed`、`execution_admission_task_mismatch`、`execution_admission_fingerprint_mismatch`、`execution_admission_ctx_rewritten`。`HostPolicyEngine` 判定本身不抛业务拒绝，拒绝以 `decision` 表达。

### 3.5 调用示例（伪代码）

```ts
import { createPolicyEngine, createApprovalService } from '@petri/host-policy';

const approval = createApprovalService({
  store: runtime.approvals,
  presenter: cliOrUiPresenter, // UI 宿主可省略，改由界面调用 approval.decide()
  onEvent: (event) => runState.applyLocal(event.type, { request: event.request }),
});
const policy = createPolicyEngine({
  rules: [
    { id: 'read-auto', priority: 100, match: { readOnly: true }, action: 'allow' },
    { id: 'danger-deny', priority: 200, match: { riskTier: ['R3'] }, action: 'ask', requireApprovalScope: 'once' },
  ],
  defaultDecision: 'approval',
  admission: { mode: 'observe' },
});

const decision = policy.decide({
  taskId: 't1',
  tool: { name: 'workspace_write', manifest },
  args: { path: 'notes.md', content: '...' },
  context: { grantedPermissions: ['workspace.write'], accessMode: 'workspace-write', trustLevel: 'trusted' },
});
if (decision.decision === 'approval') {
  const resolution = await approval.requestAndWait({
    taskId: 't1', toolName: 'workspace_write', args: { path: 'notes.md' },
    guardKey: decision.approval?.guardKey, scope: decision.approval?.scope,
  });
  if (!resolution.approved) throw new Error('approval_denied');
}
```

---

## 4. `@petri/host-runtime`

### 4.1 职责与非目标

**职责**：宿主无关的本地持久化与生命周期管理：

- 通用 SQLite 连接/命名空间/schema 版本与迁移器（checksum、迁移前备份、降级拒绝、失败回滚并中止）
- 备份/校验/恢复原语（在线 backup + sha256 元数据 + 恢复前安全备份）
- 存储抽象：runs、tool jobs、本地事件日志（localSeq/retention/游标失效）、approvals、durable idempotency、artifacts 元数据、追加式审计（脱敏、链式 hash、导出）
- 这些存储实现 `host-policy` / `host-tools` / `host-run-state` 所需的结构接口，但无需被它们 import

**非目标**：Petri 产品表（projects/branches/messages/results/tool_jobs 等 29 个 SQL 迁移与 `core/petri-server/db/schema.js` 内的产品/领域表）、协议服务端 stateFile、内核 `state.js` 的会话/任务/检查点/记忆数据、文件路径自动发现、`PETRI_*` 环境变量、备份调度器（timer/cron 由宿主进程实现）。迁移参考 `src/migration-runner.js` 的 checksum/备份/降级拒绝语义，但实现必须去掉 Electron/better-sqlite3/Petri 环境耦合。

### 4.2 Public exports 与 TypeScript 签名

```ts
export const HOST_RUNTIME_API_VERSION = 1 as const;
export const HOST_RUNTIME_SCHEMA_VERSION = 1 as const;

/** 驱动接口：字段形状对齐 better-sqlite3 / 同类同步 SQLite 驱动，避免绑定具体依赖。 */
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
  open(
    databasePath: string,
    options?: { readOnly?: boolean; busyTimeoutMs?: number }
  ): HostSqliteDatabase;
}

export interface HostMigration {
  version: number;             // 正整数；宿主命名空间内从 1 连续递增
  name: string;
  sql?: string;                // 纯 SQL 迁移：运行时计算 sha256(sql)
  up?: (context: { db: HostSqliteDatabase; now: Date }) => void | Promise<void>;
  checksum?: string;           // 使用 up() 时必须由迁移作者提供稳定 checksum；也可显式覆盖 sql checksum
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
```

#### 记录与存储

```ts
export type HostRunStatus =
  | 'created' | 'running' | 'awaiting_approval' | 'completed' | 'failed' | 'cancelled' | 'stalled';

export interface HostRunRecord {
  taskId: string;
  status: HostRunStatus;
  phase?: string;              // 可存 run-state 的 phase 名；不强制 enum，避免两套状态机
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
  localSeq?: number;           // 可选显式指定（要求唯一且不跳跃）；缺省由 runtime 原子递增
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
  kind: string;                // policy_decision / approval_requested / approval_resolved / tool_call / tool_result / migration / bridge_error ...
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
```

```ts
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
    terminalOnly?: boolean;    // true 时只清终态任务的本地事件；默认 true
    before?: string;
    now?: Date;
  }): Promise<{ removed: number }>;
}

// 仅类型引用（import type）：ApprovalStore 来自 @petri/host-policy；运行时不依赖。
export type HostApprovalStoreShape = import('@petri/host-policy').ApprovalStore;

export interface HostArtifactStore {
  record(input: {
    taskId: string;
    path: string;
    sha256?: string;
    sizeBytes?: number;
    metadata?: Record<string, unknown>;
  }): Promise<{ id: string; taskId: string; path: string; sha256: string | null }>;
  listByTask(taskId: string): Promise<Array<{ id: string; taskId: string; path: string; sha256: string | null; sizeBytes: number | null; metadata: Record<string, unknown> }>>;
}

export interface HostAuditStore {
  append(entry: HostAuditEntry): Promise<HostAuditRecord>;
  query(filter?: { kind?: string; taskId?: string; since?: string; limit?: number }): Promise<HostAuditRecord[]>;
  export(options?: { format?: 'jsonl' | 'json' }): Promise<string>;
  verifyChain(): Promise<{ ok: boolean; brokenAtSeq?: number | null; checked: number }>;
}

export interface HostRuntimeOptions {
  dataDir: string;             // 宿主决定；runtime 不读环境变量
  driver: HostSqliteDriver;    // 必需；不内置绑定具体依赖
  migrations?: readonly HostMigration[];
  databaseFileName?: string;   // 默认 'host.db'
  clock?: () => Date;
  idGenerator?: (prefix: string) => string;
  redact?: (value: unknown) => unknown;
  eventRetentionDays?: number; // 仅 prune() 默认参数使用，不自动启动定时器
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
```

**Schema（命名空间 `host_*`，版本随迁移管理）**

| 表 | 主键 / 关键列 | 说明 |
| --- | --- | --- |
| `host_schema_migrations` | `version` PK；`name, checksum, applied_at` | 迁移账本；checksum 防改写 |
| `host_runs` | `task_id` PK；`status, phase, workspace_id, created_at, updated_at, finished_at, error_json, metadata_json` | 宿主运行记录；不替代内核 task state |
| `host_tool_jobs` | `(task_id, call_id)` PK；`tool, status, pid, timestamps, error_json, metadata_json` | 宿主工具作业记录，按 `taskId/callId` 关联内核 |
| `host_local_events` | `(task_id, local_seq)` PK；`type, data_json, ts` | 宿主本地事件；不在内核 SSE `seq` 空间 |
| `host_local_event_cursors` | `task_id` PK；`pruned_through_seq` | 剪枝后游标失效判定（对齐 410 语义） |
| `host_approvals` | `request_id` PK；`task_id, status, fingerprint, guard_key, scope, request_json, decision_json, expires_at, created_at, decided_at` | 审批请求/决定持久化 |
| `host_idempotency` | `key` PK（`taskId:idempotencyKey`）；`task_id, call_id, tool, state, result_json, updated_at` | 重连/重启幂等；`state` 至少 `started/completed/failed` |
| `host_artifacts` | `id` PK；`task_id, path, sha256, size_bytes, metadata_json, created_at` | 产物元数据；内容仍在宿主工作区/存储 |
| `host_audit_log` | `id` PK，`seq` 单调；`at, kind, task_id, actor, payload_json, prev_hash, hash` | 追加式审计；写入前统一 `redact` |

### 4.3 生命周期与调用顺序

**A. 启动与迁移 `migrate()`**

1. `createHostRuntime` 仅校验 options、构造存储句柄对象；不自动建表、不自动迁移、不读 env。
2. `migrate()`：
   - 确保 `dataDir` 存在；打开 DB（`busyTimeoutMs` 默认 10000；`journal_mode=WAL` 等 pragma 由实现设置，失败按 `store_unavailable` 报错）。
   - 创建/校验 `host_schema_migrations`；读取已应用版本集合。
   - 校验迁移列表：version 为正整数、唯一、连续；已应用迁移的 `checksum` 与当前代码不一致 → `migration_checksum_mismatch`（不启动）；已应用记录在代码中找不到 → `migration_missing`；磁盘最大版本 > 代码最大版本 → `schema_downgrade_rejected`（禁止旧代码写新库）。
   - 存在 pending 且 `options.backup !== false` 且数据库非空：先做在线备份（见 B），备份失败按 `backup_failed` 中止（没有备份不迁移）。
   - 对每个 pending 迁移在单事务中执行（SQL 或 `up()` 与账本插入同一事务）；失败回滚该迁移并抛 `migration_failed`（含 version/name），不吞错、不继续。
   - 返回 `MigrationReport`；连接保持可用，供后续 store 使用。
3. 幂等：再次 `migrate()` 无 pending 时 `applied: []`、`backupPath: null`，不做写操作。

**B. 备份 `backup()` / 列表 / 恢复 `restoreBackup()`**

1. `backup({label?})`：要求已迁移；在 `${dataDir}/backups/` 生成 `host-<UTC时间戳>-v<schemaVersion>.db`，先写临时文件再 rename；数据库使用 `driver.backup()` 做一致性快照（含 WAL）。计算文件 sha256/bytes，写同名 `.meta.json`（schemaVersion、createdAt、label、sha256、bytes）。任何一步失败抛 `backup_failed`，不留下半成品可被 `listBackups()` 识别。
2. `listBackups()`：只返回 `.meta.json` 与 `.db` 均存在且元数据可解析的条目，按 createdAt 倒序。
3. `restoreBackup({backupPath, confirmReplace: true})`：
   - 强制要求 `confirmReplace: true`，否则 `backup_restore_confirmation_required`；
   - 校验备份路径位于 `dataDir/backups/`（或显式允许的目录参数——0.1 只允许该目录）、元数据 sha256 与文件一致、`PRAGMA integrity_check` 通过；失败抛 `backup_integrity_failed`；
   - 备份高 schema 版本高于当前代码支持 → `schema_downgrade_rejected`；
   - 恢复前先对当前库做一次安全备份；关闭当前连接，原子替换数据库文件（含清理 `-wal/-shm`），重新打开并执行 `migrate()`（应无 pending 或按新库版本校验）；调用方必须保证恢复期间无写者（runtime 无法阻止其他进程写）。
4. 0.1 不自动调度备份；宿主用定时器/外部任务调用 `backup()`。

**C. 本地事件日志 `localEvents`**

- `append`：校验 `taskId`/`type`；在同一事务里读取该 task 当前最大 `local_seq`（或校验显式 localSeq = max+1），插入新行并返回；并发写靠 SQLite 事务串行化。
- `listAfter(taskId, afterLocalSeq)`：按 `local_seq` 升序返回；若该 task 的 `pruned_through_seq >= afterLocalSeq + 1`（游标落在已剪枝区间）→ 抛 `event_cursor_unavailable`（details 含 `prunedThroughSeq`），对齐 protocol 410 的 fail-closed 语义，不静默从最新开始。
- `prune({retentionDays, terminalOnly=true, before, now})`：仅当关联 `host_runs.status` 为终态（completed/failed/cancelled）且事件 `ts` 早于阈值时删除；记录 `pruned_through_seq = max(removed seq)`；返回删除数。默认由宿主定时调用，runtime 不自动启动 timer。

**D. 幂等存储 `idempotency`**

- `claim(key, meta)`：事务内查 key；不存在则插入 `state='started'` 返回 `{claimed:true}`；已存在返回 `{claimed:false, value}`（`value` 为已存结果或已解析的已存结果；状态为 started 时由调用方决定如何处理）。
- `complete(key, value)` / `fail(key, error)`：更新 state 与结果 JSON；`get(key)` 返回已存结果（用于 `host-protocol` / dispatcher 的 `IdempotencyStore` 接口）；`set(key, value, meta)` 兼容旧接口（无 claim 时直接写 completed 或按 meta.state）。
- key 约定：protocol/tool 路径为 `${taskId}:${idempotencyKey}`；非幂等工具未完成的重放必须返回不确定状态，由 dispatcher 拒绝自动重复执行。

**E. 审计 `audit`**

- `append(entry)`：先 `redact` 再计算 `hash = sha256(prevHash + canonicalJson({seq, at, kind, taskId, actor, payload}))`；单调 `seq`，`prevHash` 指向上一行（首行 `null`）；写失败抛 `audit_write_failed`（不得静默继续产生无审计副作用；调用方决定是否降级——默认 fail-closed）。
- `query` 分页过滤；`export({format:'jsonl'|'json'})` 输出含 `schemaVersion`、全部记录（已脱敏）；`verifyChain()` 重算整链检测篡改，返回 `{ok, brokenAtSeq?, checked}`。

**F. 关闭 `close()`**

- 幂等关闭 DB；不删除文件；若有未完成事务由驱动回滚。宿主应保证先停止写入者（HTTP/定时器/工具进程）再 close。

### 4.4 配置/注入与错误模型

| 错误码 | 触发 | retryable |
| --- | --- | --- |
| `invalid_runtime_options`、`invalid_migration` | 选项/迁移列表不合法 | false |
| `store_unavailable`、`database_corrupt_or_unreadable` | 打不开库、损坏 | false（需人工处理） |
| `migration_checksum_mismatch`、`migration_missing`、`migration_version_conflict`、`schema_downgrade_rejected` | 迁移账本/版本校验失败 | false |
| `migration_failed` | 单个迁移执行失败并回滚 | false |
| `backup_failed`、`backup_integrity_failed`、`backup_restore_confirmation_required`、`backup_not_found` | 备份/恢复 | false |
| `event_cursor_unavailable`、`event_sequence_conflict`、`task_required` | 本地事件存储 | false |
| `audit_write_failed`、`audit_chain_invalid` | 审计写入/校验 | false |
| `store_closed`、`invalid_store_input` | 生命周期/入参 | false |

- 注入：`driver`（必需）、`migrations`、`dataDir`、`clock`、`idGenerator`、`redact`、`logger`。不注入 timer；`eventRetentionDays` 仅作为 `prune()` 默认值。
- 与 protocol server 的 `stateFile`（`/var/lib/petri-kernel-protocol/state.json`）职责分离：内核任务/检查点/记忆状态由 kernel `state.js` / protocol server 管理，host-runtime 不读取、不改写它；只存宿主侧记录并通过 `taskId`/`callId` 关联。

### 4.5 调用示例（伪代码）

```ts
import { createHostRuntime } from '@petri/host-runtime';

const runtime = createHostRuntime({
  dataDir: '/var/lib/my-host',
  driver: sqliteDriver, // 宿主注入 better-sqlite3 或兼容驱动
  migrations: [ /* 宿主包自己的 host_* 迁移 */ ],
  redact: myRedact,
});

const report = await runtime.migrate();
const backup = await runtime.backup({ label: 'pre-upgrade' });
await runtime.audit.append({ kind: 'migration', payload: { toVersion: report.toVersion, backup: backup.path } });
const { claimed } = await runtime.idempotency.claim('t1:abc', { taskId: 't1', callId: 'call_1', tool: 'workspace_write' });
if (claimed) {
  // 执行副作用后
  await runtime.idempotency.complete('t1:abc', { ok: true, data: { written: true } });
}
const events = await runtime.localEvents.listAfter('t1', 0);
await runtime.close();
```

---

## 5. `@petri/host-run-state`

### 5.1 职责与非目标

**职责**：把协议 SSE 内核事件与宿主本地事件归约为可订阅的 UI 无关快照：

- 纯 reducer + 状态机（阶段/状态/待审批/工具活动/产物/用量/错误）
- `streamTaskEvents` 事件桥（重连由 `host-protocol` 负责，bridge 只转发和呈现错误）
- 事件去重与游标状态（内核 `seq` / 宿主 `localSeq` 分离，绝不混用）
- 框架绑定（React `useSyncExternalStore` 等）留在宿主 UI，不在本包

**非目标**：网络/协议实现（用注入的 client）、React/DOM/样式、中文展示摘要（Petri `tool-events.js` 的 `summary`/`sourceLabel` 留在 Petri UI 适配层）、持久化（由宿主订阅快照/事件写入 `host-runtime`）、审批 UI。

### 5.2 Public exports 与 TypeScript 签名

```ts
export const HOST_RUN_STATE_API_VERSION = 1 as const;

export const RUN_PHASES = [
  'Idle', 'AwaitingModel', 'Streaming', 'SchedulingTools', 'ExecutingTools',
  'Aggregating', 'AwaitingPermission', 'Completing', 'Error', 'Cancelled',
] as const;
export type RunPhase = typeof RUN_PHASES[number];

export const RUN_STATUSES = [
  'idle', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled', 'stalled',
] as const;
export type RunStatus = typeof RUN_STATUSES[number];

export const TERMINAL_RUN_STATUSES: readonly ['completed', 'failed', 'cancelled'] = [
  'completed', 'failed', 'cancelled',
];
```

```ts
/** 来自 protocol v1 SSE（客户端校验后加 source:'kernel'）；不改变冻结 envelope 字段。 */
export interface KernelRunEvent {
  source: 'kernel';
  protocolVersion: 1;
  taskId: string;
  seq: number;
  type: string;                // task_started/model_requested/tool_call/tool_result/... 开放词汇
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
  localSeq: number;            // 宿主本地单调；与内核 seq 无关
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
```

```ts
export interface RunStateStoreOptions {
  taskId?: string;
  maxToolActivities?: number;  // 默认 200，超出丢弃最旧（不无限增长）
  clock?: () => Date;
  initialSnapshot?: RunSnapshot;
}

export interface RunStateApplyResult {
  ok: boolean;
  reason?: 'invalid_event' | 'task_mismatch' | 'sequence_gap' | 'stale_seq';
}

export interface RunStateStore {
  readonly apiVersion: 1;
  apply(event: RunEvent): RunStateApplyResult;
  /** 生成并应用一个宿主本地事件（分配 localSeq）；返回带 seq 的事件。 */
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

// 仅类型引用（import type）：ProtocolEventEnvelope、ReconnectOptions、ProtocolToolDispatcher、ProtocolToolCallback
// 来自 @petri/host-protocol；host-run-state 运行时不 import host-protocol。
export interface RunEventBridgeOptions {
  client: {
    streamTaskEvents(
      taskId: string,
      options: {
        afterSeq?: number;
        onEvent?: (event: ProtocolEventEnvelope) => void | Promise<void>;
        signal?: AbortSignal;
        dispatcher?: ProtocolToolDispatcher;
        tools?: Record<string, ProtocolToolCallback>;
        reconnect?: ReconnectOptions;
      }
    ): Promise<RunTaskStreamResult>;
  };
  taskId: string;
  store: RunStateStore;
  afterSeq?: number;
  dispatcher?: ProtocolToolDispatcher;
  tools?: Record<string, ProtocolToolCallback>;
  signal?: AbortSignal;
  reconnect?: ReconnectOptions;
  onError?: (error: HostSdkError) => void;
}

export interface RunEventBridge {
  start(): Promise<void>;      // 直到终态/错误/abort 才 resolve 或 reject；错误前会先向 store 写入本地错误事件
  stop(): void;                // 中止本地监听（不影响远端任务）
}

export function createEventBridge(options: RunEventBridgeOptions): RunEventBridge;
```

### 5.3 生命周期与 reducer 语义

**A. 状态归约映射（初版规范；未知事件不得破坏快照）**

| 事件（`source:'kernel'`，除注明外） | 阶段/状态变化 |
| --- | --- |
| 初始（无事件） | `phase:'Idle'`, `status:'idle'`, `terminal:false` |
| `task_started` | `status:'running'`；`phase:'AwaitingModel'`；写入 output=null、error=null |
| `model_requested` | `phase:'AwaitingModel'`, `status:'running'` |
| `tool_called` / 宿主本地 `tool_job_updated` | 记录/更新 toolActivities；`phase:'SchedulingTools'` 或 `ExecutingTools`（按活动状态） |
| `tool_call` | 记录 callId/tool/argumentsPreview；若 `permissions` 存在，`activeTool` 进入待执行；`phase:'ExecutingTools'` |
| `tool_result` / `tool_denied` | 更新对应活动状态（succeeded/failed/denied）；`phase:'Aggregating'`（下一事件若 terminal 则走终态） |
| 宿主 `approval_requested` | `phase:'AwaitingPermission'`, `status:'awaiting_approval'`；`pendingApproval` 填充 |
| 宿主 `approval_resolved` | 清除 `pendingApproval`；approved → `phase:'ExecutingTools'`, `status:'running'`；denied/expired → `phase:'Aggregating'`, `status:'running'`（由后续 tool_result 决定） |
| `subtask_started` / `subtask_completed` | 不改变主 phase；可记录到工具活动/元数据（可选扩展字段，不进默认快照核心） |
| `usage`（若事件携带）或 `task_completed` 的 `usage` | 合并到 `usage` |
| `task_completed` | `phase:'Completing'` → `status:'completed'`, `terminal:true`, `output` 更新 |
| `task_failed` | `phase:'Error'`, `status:'failed'`, `terminal:true`, `error` 更新 |
| `task_cancelled` | `phase:'Cancelled'`, `status:'cancelled'`, `terminal:true` |
| 宿主 `stream_disconnected`（重试耗尽后由 bridge 写入） | `status:'stalled'`（若尚未终态），保留当前 phase 与最后 seq；不伪造 terminal |
| 宿主 `stream_resumed` / 新内核事件到达 | `status` 恢复 `'running'`（若此前 stalled 且非终态）；清 `error` 中失联标记 |
| 宿主 `snapshot_required`（410/游标失效/无法续流） | `requiresSnapshot:true`，`status:'stalled'`，`error:{code:'events_unavailable'}`；桥拒绝/结束，宿主必须从 `export_state` 或持久化快照重建后 `reset()` |
| 任意未知 `type` | 不改变 phase/status/terminal；不进入核心快照；可由 `onUnknownEvent` 旁路（可选实现） |

- 去重与顺序：只接受 `source:'kernel'` 且 `protocolVersion===1` 的事件；`taskId` 不匹配 → `task_mismatch`（不修改）；`seq <= lastKernelSeq` → 忽略（`ok:false, reason:'stale_seq'`，不重复合并用量/活动）；`seq > lastKernelSeq+1` → `sequence_gap`（不推进，桥应当上报/进入 snapshot_required）。宿主事件按 `localSeq` 同样去重（`<= lastLocalSeq` 忽略；`> lastLocalSeq+1` 也按 gap 处理，不静默跳）。`applyLocal` 自动分配 `lastLocalSeq+1`。
- 快照不可变：每次 `apply` 后生成新对象引用，仅当快照实际变化才通知订阅者；活动列表受 `maxToolActivities` 限制。
- 终态后拒绝继续修改（除 `reset`）；重复收到同一终态事件按 stale 处理。

**B. 事件桥生命周期 `createEventBridge`**

1. 构造只保存配置，不订阅。`start()`：
   - 使用 `client.streamTaskEvents(taskId, { afterSeq, onEvent, dispatcher, tools, signal, reconnect })` 跟跑；`onEvent` 把协议事件包装为 `{source:'kernel', ...event}` 调用 `store.apply`；不重复做 SSE 解析/重连（由 `host-protocol` 负责）。
   - `apply` 返回 gap/task mismatch 时立即 `stop()` 并 reject（错误码 `event_sequence_gap` / `event_task_mismatch`）。
   - 正常终态：resolve；若调用方 `stop()` 或 `signal` 中止：按中止处理，不写终态。
   - `host-protocol` 抛错时：先 `store.applyLocal('snapshot_required'|'stream_disconnected', ...)`（410/`events_unavailable`/`event_cursor_unavailable` → `snapshot_required`；`event_stream_disconnected` → `stream_disconnected`），再调用 `onError` 并 reject 原错误（不伪造 completed）。
2. 重连恢复：宿主用同一 `taskId` + `afterSeq = snapshot.lastKernelSeq` 再次 `start()`；若服务端已无历史事件返回 410 → 走 `snapshot_required`，由宿主 `exportState()`/自身持久化数据重建快照后 `store.reset(taskId)` 再从新游标跟跑。
3. `stop()`：中止本地 bridge 的 AbortController、等待 `streamTaskEvents` 结束；不会取消服务端任务。

**C. 若任务由同一客户端的 `runTaskStream` 启动**

- 可以把同一 `onEvent` 接到 `store.apply({source:'kernel', ...event})`，无需再开第二条 SSE；`runTaskStream` 自己处理工具回调和重连。`EventBridge` 适用于页面刷新后重连已有任务、或把「启动」与「投影」解耦的宿主。两种方式最终进入同一个 reducer。

### 5.4 配置/注入与错误模型

- 注入：`maxToolActivities`、`clock`、`initialSnapshot`、`onError`；bridge 注入 `client`（只要求 `streamTaskEvents` 方法）、`dispatcher`/`tools`、`signal`。无网络依赖、无 UI 依赖、无持久化副作用。
- 错误码：`invalid_run_event`（apply 返回 `ok:false` 的原因）、`task_mismatch`、`sequence_gap`、`stale_seq`；bridge 透传 `events_unavailable` / `event_cursor_unavailable` / `event_stream_disconnected` / `aborted`；`host-run-state` 自身不抛业务错误，构造/参数错误抛 `invalid_run_state_options`。

### 5.5 调用示例（伪代码）

```ts
import { createRunStateStore, createEventBridge } from '@petri/host-run-state';

const store = createRunStateStore({ taskId: 't1', maxToolActivities: 200 });
const unsubscribe = store.subscribe((snapshot) => uiStore.replace(snapshot));

// 宿主本地审批事件（来自 host-policy 的 onEvent）
approvalService.onEvent = (e) => {
  if (e.type === 'approval_requested') {
    store.applyLocal('approval_requested', { request: e.request as unknown as Record<string, unknown> });
  } else {
    store.applyLocal('approval_resolved', {
      requestId: e.request.requestId,
      status: e.request.status,
      reason: e.request.decisionReason,
    });
  }
};

const bridge = createEventBridge({
  client: protocolClient,
  taskId: 't1',
  store,
  afterSeq: 0,
  dispatcher,
  onError: (err) => console.error(err.code, err.message),
});
bridge.start().catch(() => {
  // 若 snapshot.requiresSnapshot === true，宿主调用 exportState() 重建快照后 reset
});
// 用户在 UI 中审批
await approvalService.decide({ requestId: snapshot.pendingApproval!.requestId, decision: 'approved', actor: 'user' });
// 完成后
unsubscribe();
bridge.stop();
```

---

## 6. `@petri/host-sdk`

### 6.1 职责与非目标

**职责**：仅做组合装配与生命周期编排：

1. 校验配置、解析依赖顺序，把 `host-runtime` 的 `approvals` / `idempotency` / `audit` 接到 `host-policy` 与 `host-tools`；把 `host-protocol` 的 dispatcher 接到 `host-tools`；把 runtime 的本地事件持久化接到 `host-run-state`（可选默认关闭，避免误写）。
2. `start()` 默认执行 `runtime.migrate()` + `protocol.connect()`，任一步失败回滚已启动部分并抛错（fail-closed）。
3. `close()` 按逆序释放，幂等。

**非目标**：业务编排、任务调度策略、UI、领域工具、服务端实现、环境变量/配置文件读取、自动更新、账号/计费/多租户/云托管。0.1 不提供“高层 `run()` 魔法方法”（避免隐藏 approval/事件语义）；只暴露装配后的句柄与默认接线。

### 6.2 Public exports 与 TypeScript 签名

```ts
export const HOST_SDK_API_VERSION = 1 as const;
export const HOST_SDK_PROTOCOL_VERSIONS = [1] as const;
export const HOST_SDK_KERNEL_CONTRACTS = [1] as const;
export const HOST_SDK_COMPATIBILITY_MATRIX: readonly HostSdkCompatibilityRow[];

export interface HostSdkCompatibilityRow {
  hostSdkRange: string;
  hostApiVersion: number;
  protocolVersion: number;
  kernelContractVersion: number;
  stateSchemaVersion: number;
  status: 'preview' | 'current' | 'deprecated';
}

export interface HostSdkOptions {
  host: { name: string; version?: string; platform?: string };
  protocol: HostProtocolClientOptions;
  runtime: HostRuntimeOptions;
  policy?: PolicyEngineOptions;
  tools?: {
    /** 宿主解析当前 workspace；Host SDK 不内置项目/路径策略 */
    resolveWorkspace: WorkspaceResolver;
    extraTools?: HostTool[];
    workspace?: Partial<Omit<WorkspaceToolPackOptions, 'resolveWorkspace'>>;
  };
  /** 启动时必需的能力；默认 ['task_events'] + 有工具时 'tool_call_callbacks' */
  requiredFeatures?: readonly string[];
  autoMigrate?: boolean;       // 默认 true
  autoConnect?: boolean;       // 默认 true
  logger?: HostLogger;
  clock?: () => Date;
  idGenerator?: (prefix: string) => string;
  redact?: (value: unknown) => unknown;
}

export interface HostSdk {
  readonly apiVersion: 1;
  readonly host: HostSdkOptions['host'];
  readonly protocol: HostProtocolClient;
  readonly runtime: HostRuntime;
  readonly policy: HostPolicyEngine;
  readonly tools: HostToolRegistry;
  readonly approvals: HostApprovalService;
  readonly toolDispatcher: ProtocolToolDispatcher;
  readonly state: {
    createStore(options?: RunStateStoreOptions): RunStateStore;
    createEventBridge(input: Omit<RunEventBridgeOptions, 'client' | 'dispatcher' | 'tools'> & {
      taskId: string;
      store: RunStateStore;
    }): RunEventBridge;
  };
  handshake(): ProtocolHandshake | null;
  start(): Promise<{ handshake: ProtocolHandshake; migration: MigrationReport | null }>;
  close(): Promise<void>;
}

export function createHostSdk(options: HostSdkOptions): HostSdk;
```

### 6.3 配置与装配顺序

**构造 `createHostSdk(options)`（无 I/O，只校验）**

1. 校验 `host.name` 非空、`protocol.endpoint.port` 合法、`runtime.dataDir` 与 `runtime.driver` 存在；有 `tools` 时必须提供 `resolveWorkspace`。
2. 创建（尚未启动）：
   - 合并 `requiredFeatures`：若未显式给出，宿主默认 `['task_events']`，配置了 `tools` 时追加 `tool_call_callbacks`；合并后写入 `protocol.requiredFeatures`
   - `protocol = createHostProtocolClient({ ...options.protocol, requiredFeatures: mergedFeatures })`
   - `runtime = createHostRuntime(options.runtime)`
   - `approvals = createApprovalService({ store: runtime.approvals, ... })`（若提供 policy presenter/onEvent 则透传）
   - `policy = createPolicyEngine({ rules: options.policy?.rules, defaultDecision: ..., admission: ... })`
   - `tools = createToolRegistry(options.tools ? [...createWorkspaceToolPack({ resolveWorkspace: options.tools.resolveWorkspace, ...options.tools.workspace }), ...(options.tools.extraTools ?? [])] : [])`（无本地工具时为空注册表）
   - `toolDispatcher = createProtocolToolDispatcher({ registry: tools, policy, approval: approvals, idempotencyStore: runtime.idempotency, audit: runtime.audit, redact })`（始终存在；空注册表下所有调用返回 `unknown_tool`）
3. `requiredFeatures` 默认合并规则见上；若宿主只需要同步 RPC，可直接使用 `@petri/host-protocol`，不经 `host-sdk` 的流式默认能力要求。

**`start()`**

```text
start()
  1. 若已启动 → 返回缓存结果（幂等）
  2. if autoMigrate !== false: migration = await runtime.migrate()
     失败 → 抛错（不连接协议、不继续）
  3. if autoConnect !== false: handshake = await protocol.connect()
     失败 → 回滚：protocol.close() → runtime.close() → 抛错（fail-closed）
  4. 校验 handshake.features 覆盖 requiredFeatures（protocol.connect 内已完成）
  5. 返回 { handshake, migration }
```

**`close()`（幂等，逆序）**

```text
close()
  1. 停止通过 host.state 创建的仍在运行的 bridge（abort 本地监听）
  2. await protocol.close()        // 中止 SSE/定时器；错误记录但继续
  3. await runtime.close()         // 关闭 SQLite 连接
  4. 汇总关闭错误（若有）：抛 HostSdkError code='host_sdk_close_failed'（details.errors），
     但所有步骤都执行完，避免部分资源泄漏
```

- 关闭顺序保证先断事件源再关数据库，避免桥/工具回调写已关闭的 store；主动调 `tools`/dispatcher 的宿主自行停止后调用 `close()`。
- `host.state.createStore` 创建独立 `RunStateStore`；`createEventBridge` 自动注入 `client: host.protocol`、`dispatcher: host.toolDispatcher`；不自动持久化快照（宿主可订阅 store 写入 runtime）。

### 6.4 错误模型与版本兼容

- 启动错误：`host_sdk_invalid_options`、`host_sdk_start_failed`（`details.phase: 'migrate'|'connect'`，`cause` 为底层错误）、`host_sdk_close_failed`。`start()` 失败后实例保持未启动状态，可修复外部条件后重试（重试前会先关闭半初始化资源）。
- 兼容矩阵（H5 冻结后现行值，与 `core/packages/host-sdk/host-sdk.v1.freeze.json` 一致；下文 0.x 对照表为历史设计语境）：

```ts
export const HOST_SDK_COMPATIBILITY_MATRIX = [
  {
    hostSdkRange: '^1.0.0',
    hostApiVersion: 1,
    protocolVersion: 1,
    kernelContractVersion: 1,
    stateSchemaVersion: 1,
    status: 'current',
  },
] as const;
```

| 兼容轴 | 当前基线（2026-12-15） | host-sdk 0.x（历史预览） | host-sdk 1.0 冻结（已达成） |
| --- | --- | --- | --- |
| protocol | v1（`protocol.v1.freeze.json`，schema sha 固定） | 仅支持 1；envelope 不改 | 仍为 1；破坏只进 protocol major |
| kernel contract | 1 | 支持 1；不匹配 fail-closed | 支持 1 |
| kernel state schema | 1 | 只读透传/交宿主校验；`host-runtime` 不私改 | 支持 1 + 明确迁移器接口 |
| kernel SDK / API | `1.0.0-preview.2` / API v1 | 复用协议类型与 schema | 与 kernel SDK 1.x 对齐 |
| host API | 本草案 v0.1 | 0.1.x 起 preview；minor 可破坏（CHANGELOG 声明） | 1.0.0 冻结；破坏仅 major；弃用 ≥2 minor / 90 天 |
| 包版本 | 全部 `1.0.0`（H5 冻结；草案期曾拟 `0.1.0-preview`） | 五能力包独立 minor；`host-sdk` 精确 pin 同批版本 | 独立 semver + release train 兼容表 |

### 6.5 0.x → 1.0 计划（历史计划；H1–H5 已全部完成，1.0.0 已冻结）

| 阶段 | 版本 | 允许变化 | 退出/冻结判据 |
| --- | --- | --- | --- |
| H1–H3 抽取期 | `0.1.0-preview.x` | 公共 API 可增可改；每个包 `private: true`；旧 Petri 路径薄 shim | `host-protocol`/`host-run-state`/`host-policy`/`host-tools`/`host-runtime` 依次有契约测试；Petri 行为零变化；边界门禁 0 违规 |
| H4 第二宿主 smoke | `0.x` RC | 只允许基于第二宿主反馈调整；破坏性变更写 CHANGELOG + 迁移说明 | 非 Electron 第二宿主只依赖 `@petri/host-*` 公共入口跑通验收（见上轮规划：握手/流/工具/审批/取消/重连/resume/410/迁移备份/审计/独立 UI）；API snapshot 固化 |
| H5 冻结与 Petri 纯净版迁移 | `1.0.0` | 冻结后只加可选字段/新 feature；破坏进入 2.0 | Petri 纯净版仅用公共 API；两宿主共用同一 host 契约测试；旧 shim 退役计划更新；未发布/独立仓仍由 owner 另裁 |

- 0.x 期间新增能力**必须**走可选字段/新方法或能力协商，不破坏已发布的 0.x 契约测试；一旦进入 1.0，semver 破坏仅 major，弃用策略与 `sdk/compat.js` 一致（≥2 minor、90 天、需替代）。
- `protocol v1` 冻结红线：host 包不得要求修改 `protocol.v1.schema.json` / `protocol.v1.freeze.json`；若发现协议缺口（如内核侧审批回调、服务端取消），登记为 protocol v2/capability 议题，不在 1.x 偷塞。

---

## 7. 端到端调用顺序（伪代码）

```ts
import { createHostSdk } from '@petri/host-sdk';

const host = createHostSdk({
  host: { name: 'my-host', version: '0.1.0', platform: process.platform },
  protocol: {
    endpoint: { host: '127.0.0.1', port: 47890, tls: false },
    tokenProvider: async () => mySecretStore.get('kernel-protocol-token'),
    reconnect: { maxAttempts: 3, delayMs: 50 },
  },
  runtime: {
    dataDir: '/var/lib/my-host',
    driver: mySqliteDriver,
    migrations: [ /* my-host 的 host_* 迁移 */ ],
  },
  tools: {
    resolveWorkspace: async (ctx) => myWorkspaceRegistry.get(ctx.workspaceId),
  },
  policy: {
    rules: [ /* 宿主规则 */ ],
    defaultDecision: 'approval',
  },
  requiredFeatures: ['task_events', 'tool_call_callbacks'],
});

const { handshake, migration } = await host.start(); // migrate → protocol.connect()
const store = host.state.createStore({ taskId: 't1' });

const runPromise = host.protocol.runTaskStream(
  { id: 't1', goal: 'fix README typo', tools: ['workspace_read', 'workspace_replace'], permissions: ['workspace.read', 'workspace.write'] },
  {
    dispatcher: host.toolDispatcher,
    onEvent: (event) => {
      store.apply({ source: 'kernel', ...event });
      if (event.type === 'tool_call') {
        // 审批事件由 host.approvals.onEvent 写入 store.applyLocal('approval_requested', ...)
      }
    },
    context: { host: 'my-host', workspaceId: 'w1' },
  }
);

// 宿主 UI 只读 store.snapshot()，并在用户批准时调用：
// await host.approvals.decide({ requestId, decision: 'approved', actor: 'user' });

const result = await runPromise; // task_completed / failed / cancelled / 或错误
await host.runtime.runs.upsert({
  taskId: 't1', status: result.status === 'completed' ? 'completed' : 'failed',
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
});
await host.close(); // 停止桥 → protocol.close → runtime.close
```

顺序要点：

1. `start()` 的 `migrate()` 与 `connect()` 都是 fail-closed；任一失败不进入运行态。
2. `tool_call` 流：服务端 SSE → `host-protocol` 权限复核 → `host.toolDispatcher` → `host-policy.decide` → `host.approvals.requestAndWait` → 执行 workspace 工具 → `host.runtime.idempotency` + `audit` → `POST /protocol/v1/tool-result` → `onEvent` → `host-run-state` 快照更新。
3. `host-protocol` 与 `host-run-state` 的 `seq` 空间分离：`host-run-state` 内核 `seq` 来自 SSE，宿主审批/工具作业事件用 `source:'host'` + `localSeq`；两者不得互相插入。
4. 终态或错误后关闭资源前，宿主自行把必要记录写入 `host.runtime`；`close()` 不替宿主补写业务状态。

---

## 8. 现有代码依据索引

| 现有路径 | 用途 |
| --- | --- |
| `core/packages/host-protocol/index.js`（旧 `core/petri-server/kernel-protocol/client.js` 已于 H5 删除） | `host-protocol` 公共实现/素材（Bearer/TLS/SNI/SSE `after` 重连/seq 校验/tool_call 回调/幂等/脱敏/超时） |
| `core/packages/kernel/sdk/protocol.js`、`protocol.v1.schema.json`、`protocol.v1.freeze.json` | protocol v1 冻结边界与消息 envelope |
| `core/packages/kernel/sdk/compat.js`、`core/packages/kernel-sdk-ts/index.ts` | SDK 版本/兼容矩阵/弃用策略与 TS 协议薄客户端（需与 `host-protocol` 收敛重复常量） |
| `core/packages/kernel/ports/policy.js`、`ports/tool-registry.js`、`ports/events.js`、`ports/storage.js` | `host-policy` / `host-tools` 对接的内核 port 契约 |
| `core/packages/kernel/runtime/task-runner.js`、`core/packages/kernel/orchestration/task-api.js` | 工具调用/策略/审批/事件产出的内核语义，`host-run-state` 事件映射依据 |
| `core/packages/kernel/state.js` | 内核 state envelope schema v1 / checksum / 迁移器 |
| `core/packages/kernel/harness/approval-tiers.js`、`core/packages/kernel/policy/command-risk-rules.js` | 可复用的纯审批分级/命令风险规则（Petri 专属规则不进默认） |
| `core/packages/kernel-adapters/approval/*.js`、`tools/tools-executor.js` | 现有策略/工具执行的注入式素材与“需拆分”的 Petri 宿主边界 |
| `core/petri-server/agent-tools/tool-contract-v2.js`、`tool-surface-tiers.js`、`registry.js` | 工具契约 2.0 字段、golden-core/domain-pack 分层、124 工具目录不进 host-sdk |
| `core/petri-server/agent-tools/workspace-tools.js`、`workspace-tools/internals.js` | workspace 工具与平台 shell/路径安全实现素材（需去项目 DB/G0 耦合） |
| `core/petri-server/helpers/approval-request-store.js`、`approval/approval-persistence.js` | 审批请求生命周期/指纹/持久化参考（迁为 store 注入） |
| `core/shared-backend/execution-admission.js` | 一次性执行准入 token 语义（`host-policy.admission` 参考） |
| `src/migration-runner.js`、`core/shared-backend/db-connection-policy.js` | 迁移 checksum/备份/降级拒绝语义参考；`host-runtime` 去掉 Electron/better-sqlite3 绑定 |
| `core/petri-server/helpers/task/stale-running-reconciler.js`、`process-lifecycle.js` | 宿主作业/进程恢复与终止素材；持久化边界改为注入 |
| `core/petri-server/agent-tools/turn-machine.js` | `host-run-state` 阶段名与转移表设计参考（原型，未接线） |
| `frontend/src/components/copilot/conversationRunStore.ts`、`core/petri-server/agent-tools/tool-events.js` | Petri 私有 UI 消费/展示摘要，留在 Petri；仅作为 `host-run-state` 消费者参考 |
| `docs/shim-retirement-ledger.md` | 旧 shim/binder 保留清单：host-sdk 不得依赖旧路径 |

---

## 9. 待定 / 需用户拍板

| ID | 事项 | 草案建议 | 影响 |
| --- | --- | --- | --- |
| D1 | 0.x 模块格式：CommonJS + `.d.ts` 还是双格式/ESM-first | **CJS + `.d.ts`**（与现有 kernel 包及 Petri 消费方式一致，0 构建链改动） | 包构建与类型发布方式 |
| D2 | 协议模式审批位置：宿主回调边界前置门 vs 内核驱动审批回调 | **宿主侧最终门**（protocol v1 不改；服务端 policy 只做能力上限；若需内核审批回调则作为 protocol v2/capability 议题） | `host-policy`/`host-tools` 接线与协议演进 |
| D3 | 第二宿主 smoke 形态 | **Web/HTTP + 浏览器极简 UI**（同时验证 Fetch/SSE、独立 UI、无 Electron） | H4 验收覆盖的宿主形态 |
| D4 | 1.0 支持 OS 基线 | 建议先声明 macOS/Linux 完整 + Windows 明确子集；Windows 进程树/ACL 未实测不写全平台 | 发布说明与测试矩阵 |
| D5 | `host-policy` 无规则命中时的默认决策 | 草案采用 readOnly→allow、其余→approval（安全默认）；Petri 适配层可显式配置保持历史 allow | 新宿主默认审批体验与兼容 |
| D6 | `ask_user_question` 等 HITL 提问工具是否进 0.1 核心 | 0.1 仅 workspace/process；提问作为可选工具扩展由宿主实现 | 工具包范围与 UI 交互接口 |
| D7 | `host-runtime` 是否随包提供参考 SQLite 驱动 | 草案要求 driver 注入；可在 H3 提供 `better-sqlite3` 可选 peer 参考适配器（不加新依赖） | 开箱体验 vs 依赖边界 |
| D8 | 独立仓 / npm publish / 对外命名公告 | 维持现状：全部 `private: true`，未获 owner 单独发令不发布、不建仓 | 对外分发与版本发布 |
| D9 | “Petri 纯净版”具体范围 | 需 owner 在 H5 前明确：建议定义为“仅消费 host-sdk 公共包 + 自有 UI/领域扩展的 Petri 薄宿主” | H5 迁移验收边界 |

---

G0 永久 maintained · G1 进行中（六序按令推进）。
