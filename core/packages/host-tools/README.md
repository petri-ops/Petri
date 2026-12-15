# @petri/host-tools（0.1.0-preview.0）

Petri Host SDK 宿主工具层：工具 manifest v1、注册表、通用 workspace 工具包与协议 `tool_call` 分发器。无 `petri-server` / Express / SQLite / 项目库 / `PETRI_*` 依赖。

公开入口：`index.js` / `index.d.ts`。

- `defineTool`, `validateToolManifest`, `structuredToolError`, `normalizeToolResult`, `describeExternalToolContract`
- `createToolRegistry`, `toKernelToolRegistry`
- `createWorkspaceToolPack`（10 个通用工具：`workspace_list/find/search/read/write/replace/exec/exec_background/process_status/process_stop`；通过 `resolveWorkspace(ctx)` 注入 workspace，不查项目库）
- `createProtocolToolDispatcher`（call 校验 → registry → 幂等 → 权限复核 → 策略/审批 → 超时/取消执行 → 规范化/截断 → 脱敏审计/事件；不向协议层抛异常）

只读依赖：`../kernel/lib/canonical-json.js`（幂等键规范化）与 `../kernel/lib/redaction.js`（审计脱敏）。完整契约见 `docs/host-sdk-public-api-draft-2026-12-15.md` §2。
