# @petri/kernel（通用 Agent 内核 SDK）

零宿主依赖的通用 Agent 内核：Loop / Harness / Ports / State / Runtime / Orchestration / Protocol。
Petri Desktop 是第一宿主（`core/petri-server` 直接消费）；第二宿主 demo 为 `@petri/kernel-cli`。

## 快速开始（Quickstart）

```js
const kernel = require('./core/packages/kernel/index.js');

const result = await kernel.runtime.runAgentTask({
  task: { id: 'demo', goal: 'hello', tools: [] },
  modelProvider: {
    id: 'my-provider',
    getCapabilities: () => ({ models: ['m'], tools: false, streaming: false }),
    complete: async ({ messages }) => ({
      content: `echo:${messages[messages.length - 1].content}`,
      toolCalls: [],
      usage: { inputTokens: 1, outputTokens: 1, costCNY: 0 },
    }),
  },
  toolRegistry: { listTools: () => [], getTool: () => null, execute: async () => ({ ok: true }) },
  policy: { evaluate: () => ({ decision: 'allow', reason: 'quickstart' }) },
  events: { emit() {} },
});
```

可运行示例：`node core/packages/kernel/examples/quickstart.mjs`。第二宿主：

```bash
node core/packages/kernel-cli/cli.js --goal "echo hello" --tools echo --auto-approve --json --store /tmp/kernel-cli.json
```

## 分层与 ports

- Host（UI/权限/账号/环境）→ Adapter（Model/Tool/Policy/Storage/Event/Memory）→ Kernel（Loop/规划执行验证/上下文记忆/工具契约权限/编排/观测成本治理）。
- 7 ports：`ModelProvider`、`ToolRegistry`、`Policy`（含 Approval）、`Storage`、`EventSink`、`Memory`、`Orchestrator`；均含正/负例契约校验与结构化错误（`capability_missing` / `invalid_port` / `permission_escalation` 等）。
- 边界三筛：所有宿主都要 + 与单 Agent 怎么干活直接相关 + 不做会影响正确性或安全 → 进内核；其余进编排/适配器/宿主。
- 私有提示词/人设、凭据与宿主安全边界不进 SDK；提示词通过 `config.system` 由宿主参数化注入，凭据由宿主 adapter 提供。

## 模块

- `loop/`：loop-contract / controller / validators / validator-registry / failure-diagnoser / repair-strategy / checkpoint / stall-resume。
- `harness/`：approval-tiers / artifact-verify / harness-state。
- `lib/redaction`：敏感值/内部 ID 脱敏单源。
- `ports/`：7 个 port 契约。
- `state.js`：`schemaVersion=1` 状态导出/导入/序列化/反序列化/迁移器（checksum 防篡改 + 导出脱敏）。
- `runtime/task-runner.js`：`runAgentTask` 模型→工具→策略/审批→事件/成本→loop-contract 记录。
- `orchestration/task-api.js`：单一 `createTaskApi().runTask`；支持 `chain/route/parallel/orchestrator-workers/evaluator-optimizer`；默认开、`false` 可关、`custom` 可换；权限收敛/预算/并发/取消级联/冲突裁决/traceTree/成本归集。
- `sdk/`：协议 v1（`protocol.js` + `protocol.v1.schema.json`）、兼容矩阵/弃用策略（`compat.js`）、service/client、Python/Java 协议薄 client、TS client（`core/packages/kernel-sdk-ts/`）。

## 状态可携带

```js
const kernel = require('./core/packages/kernel/index.js');
const env = kernel.state.exportKernelState({ tasks: [{ id: 't1' }], metadata: { host: 'my-host' } });
const restored = kernel.state.importKernelState(JSON.parse(kernel.state.serializeKernelState(env)));
```

`exportKernelState` 脱敏并带 checksum；`importKernelState` 校验版本/校验和并支持 `migrations` 向前迁移（未知大版本拒绝）。

## Protocol v1 与薄 client

协议消息：`{ protocolVersion: 1, id, kind, payload }`；kind：`describe / capabilities / run_task / export_state / import_state`；
响应：`{ protocolVersion: 1, requestId, ok, result | error:{code,message} }`；schema 见 `sdk/protocol.v1.schema.json`。

```js
const sdk = require('./core/packages/kernel/index.js').sdk;
const server = sdk.createKernelServer({ kernel, runTask: async ({ task }) => ({ status: 'completed', output: task.goal }) });
const client = sdk.createKernelClient({ transport: sdk.createInProcessTransport(server) });
const res = await client.runTask({ id: 't', goal: 'hi' });
```

- TS client：`core/packages/kernel-sdk-ts/index.ts`（零依赖 transport 注入；`tsc --noEmit` 可过）。
- Python client：`sdk/clients/python/petri_kernel_client.py`（stdlib，通过 `kernel-cli --protocol` JSON-lines 通信）。
- Java client：`sdk/clients/java/PetriKernelClient.java`（stdlib `ProcessBuilder`，同一 JSON 协议）。
- CLI 协议模式：`node core/packages/kernel-cli/cli.js --protocol --auto-approve`（stdin 每行一条 JSON request，stdout 每行一条 response）。

## 版本化 / 兼容矩阵 / 弃用策略

- SDK `1.0.0-preview.2`（API v1 / Protocol v1 / Kernel contract v1 / State schema v1）；破坏性改动只进大版本。
- 兼容矩阵：`sdk 1.x ↔ kernelContract 1 / stateSchema 1 / protocol 1`；`checkKernelCompatibility()` 返回不兼容原因。
- 弃用策略：至少 2 个 minor 版本、90 天、需提供替代；`DESCRIPTION_SCHEMA_VERSION=1` 能力自描述。
- **Protocol v1 仓内冻结（G-09 B，2026-12-15）**：`sdk/protocol.v1.freeze.json` 记录仓内冻结基线（`status: in-repo-frozen-preview`、`announced: false`，schema SHA-256 锁定），SDK 版本保持 preview、不对外公告；破坏性改动只进大版本（`major-only`）。

## 本地 protocol 回环（不改变冻结 schema）

在独立进程启动 protocol v1 server（loopback），petri-server 侧经网络 client 连接，不回落到进程内 require kernel：

```bash
KERNEL_PROTOCOL_TOKEN=<local-token> node scripts/kernel-protocol-loopback-server.mjs --port 47890 --state-file /tmp/petri-protocol-state.json
```

- 传输：`POST /protocol/v1/rpc`（`describe/capabilities/run_task/export_state/import_state` 原样 v1 envelope）、`GET /protocol/v1/events?taskId=&after=`（SSE 事件流，可断线重连重放）、`POST /protocol/v1/tool-result`（宿主 tool_call 回调结果）。
- 鉴权：所有端点 `Authorization: Bearer <KERNEL_PROTOCOL_TOKEN>`；token 仅 env 内存读入，不落盘/不打印。
- 负载扩展（schema 不变，payload/result 开放对象）：`run_task` 的 `context.async=true` 返回 `{taskId,status:'accepted'}` 并由事件流推送终态；`context.resumeTaskId` 基于持久化状态继续任务；`capabilities.features` 追加 transport 能力声明；server 端注入式 `stateStore` 持久化状态。
- 客户端实现：`core/petri-server/kernel-protocol/client.js`（网络 client，不 require kernel）；类型对齐 `core/packages/kernel-sdk-ts/index.ts`。证据与限制见 `acceptance/protocol-loopback-2026-12-15/`。

## 参考适配器 / 模型规划 / 打包布局自检（S5 补强）

- **OpenAI-compatible 参考 adapter**：`core/packages/kernel-cli/adapters/openai-compatible.js`（`createOpenAICompatibleProvider({ apiKey, baseUrl, model, fetchImpl })`；请求映射/响应归一/usage/结构化错误，错误不泄漏 apiKey；测试用注入 fetch，无需联网）。CLI：`--provider openai-compatible`（env `KERNEL_CLI_API_KEY`/`KERNEL_CLI_BASE_URL`/`KERNEL_CLI_MODEL`，缺配置返回 `provider_config_missing`）。
- **模型自动规划**：`kernel.orchestration.planTaskOrchestration({ modelProvider, task })`（通用 planner prompt，不含私有提示词；输出 JSON 计划经 `validateOrchestrationSpec` 校验；`invalid_plan`/`invalid_plan_payload`/`duplicate_subtask_id` 结构化错误）；CLI `--auto-plan` 可让模型生成 subtasks 并交给 Task API 执行。
- **打包布局自检**：`node scripts/kernel-packaged-layout-check.mjs --json`（模拟 `Resources/core/packages/{kernel,std}` 复制后由 petri-server 宿主相对 require 加载并跑最小 runtime；不重打安装包）。

## 发布边界

- 当前仓内包 `@petri/kernel` / `@petri/kernel-sdk` 均 `private: true`；**独立仓 / npm publish 待 owner 单独发令**，本仓不对外分发。
- 不包含账号/计费/多租户/云托管/UI；不包含 Petri 私有提示词/人设或凭据。

G0 永久 maintained · G1 进行中（六序按令推进）。
