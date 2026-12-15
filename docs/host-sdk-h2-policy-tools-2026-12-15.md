# HOST-SDK-H2：host-policy + host-tools 抽取（2026-12-15）

- **工作包**：`HOST-SDK-H2`（用户发令「继续按草案推进 H2」，按 `docs/host-sdk-public-api-draft-2026-12-15.md` §2/§3 草案默认值推进）
- **前置**：`HOST-SDK-PUBLIC-API-DRAFT-2026-12-15`（草案 `89b44454a`）；`HOST-SDK-H1` 已收口（代码 `351ae1db3`、收口 `5c299b831`）
- **状态**：`completed`（代码 `1dfe86c` + 本收口提交；`DONE-VERIFIED`）
- **范围**：仅 H2——抽取 `@petri/host-policy` + `@petri/host-tools` 两个 0.x 包（CJS + `.d.ts`，`private: true`），剥离 projects DB / G0 / Express / `PETRI_*` 依赖，Petri 旧路径改薄适配层；**不启动 H3/H4/H5**，不改 protocol v1 冻结 schema，不发布/不建仓/不操作阿里云。

## 1. 交付边界

1. **`core/packages/host-policy`（0.1.0-preview.0）**
   - Public exports：`HOST_POLICY_API_VERSION`、`POLICY_DECISIONS`、`POLICY_RULE_ACTIONS`、`APPROVAL_STATUSES`、`APPROVAL_SCOPES`、`TRUST_LEVELS`、`ACCESS_MODES`、`applyTrustCeiling`、`createPolicyEngine`、`createApprovalService`、`createExecutionAdmissionService`。
   - 规则引擎（allow/ask/deny/observe → allow/approval/deny）、能力上限/信任天花板/accessMode 收紧、默认只读放行/写类需确认、同步无 I/O 决策与 `onDecision` 审计回调；异步审批服务（store 注入、去重、presenter、等待/超时/取消、`updatedInput` 生效指纹、scope 限制、事件、`asApprovalHandler`）；一次性执行准入（observe/enforce、nonce 进程内）。
   - 仅类型引用 host-tools 风险枚举；运行时只依赖 kernel 纯原语 `canonical-json`/`redaction` 与 Node 内置；不读文件/env，不依赖 petri-server/Express/DB/UI。
2. **`core/packages/host-tools`（0.1.0-preview.0）**
   - Public exports：`HOST_TOOLS_API_VERSION`、`HOST_TOOL_MANIFEST_VERSION`、`TOOL_CONTRACT_VERSION`、枚举常量、`defineTool`、`validateToolManifest`、`structuredToolError`、`normalizeToolResult`、`describeExternalToolContract`、`createToolRegistry`、`toKernelToolRegistry`、`createWorkspaceToolPack`、`createProtocolToolDispatcher`。
   - manifest v1 校验/规范化；registry（加载 fail-closed、重复拒绝、错误/结果规范化）；通用 workspace 工具包 10 工具（`workspace_list/find/search/read/write/replace/exec/exec_background/process_status/process_stop`），通过 `resolveWorkspace(ctx)` 注入 workspace（无 projects 表/G0），路径规范化/realpath 包含校验/敏感段拒绝/符号链接逃逸 fail-closed，可注入 fs/process 适配器，Node 适配器受控 env 白名单且排除 `PETRI_*`；协议 `tool_call` dispatcher（call 校验 → registry → 幂等 claim/get/set → 权限复核 → policy/approval → 超时/取消执行 → 规范化/截断 → 脱敏审计/事件；不向协议层抛异常）。
3. **Petri 旧路径薄适配**
   - `core/petri-server/kernel-protocol/host-policy.js`：旧 `decideHostToolPolicy/riskOf/capabilityGranted` 形状保留，决策委托 `@petri/host-policy` 规则引擎（env 开关映射留在适配层）。
   - `core/petri-server/kernel-protocol/approval.js`：旧同步 API + SQLite 持久化形状保留，记录构造/指纹/过期/决定/一次性消费委托 `@petri/host-policy` `approval-core`（`inputEditable:false`/仅脱敏有界 `argsPreview`/无原始 args 结构字段）。
   - `core/petri-server/kernel-protocol/host-tools.js`：旧回调 Map/扁平结果/错误字符串/幂等缓存/`executeToolCall` 项目桥接保留，manifest/policy/approval/dispatcher/超时与错误规范化委托 `@petri/host-tools`+`@petri/host-policy`。
4. **门禁与测试**
   - `scripts/host-sdk-boundary-check.mjs` 扩展扫描 host-policy / host-tools：仅允许包内/std 与明确白名单纯原语（kernel/lib/canonical-json、redaction）；禁止 petri-server/shared-backend/express/electron/DB/`PETRI_*` env；`process.env` 仅允许受控 `host-tools/lib/node-adapters.js`；支持 `--root` 负例注入测试。
   - 新增 `test/host-sdk-h2.test.mjs`；复跑 `kernel-protocol-host-tools/cutover/loopback`、H1、S3/S10/S11、boundary、closeout-cleanup 等回归。
   - `test/impact-map.json` 新增 `host-sdk-h2` 规则；`test/kernel-boundary-gates.test.mjs` host 文件门限更新为 19+。

## 2. 非目标

- H3（`host-runtime`）、H4（`host-sdk` 组合 + 第二宿主 smoke）、H5（1.0 冻结 + Petri 纯净版）。
- 不改 `protocol.v1.schema.json` / `protocol.v1.freeze.json`，不改云端部署/服务器，不 npm publish，不建独立仓，不提交并发 WIP（`docs/general-agent-sdk-notes-2026-12-15.md` 及其 registry/README/readings 工作树变更保持未提交）。
- 不新增依赖；不改变 Petri 既有 HTTP 路由/审批/工具策略行为语义；不迁移 Petri 现有 124 工具目录到通用 workspace pack（仅提供通用包，Petri 目录/执行仍走适配层）。

## 3. 验收

| 验收项 | 判据 |
| --- | --- |
| H2 HK-01 | `node --test test/host-sdk-h2.test.mjs` 全绿（两包 API、规则/审批/准入、manifest/registry、workspace pack 安全/读写/执行/进程、dispatcher、旧 shim、边界正负例） |
| Petri 无回归 | `kernel-protocol-host-tools.test.mjs`、`kernel-protocol-cutover.test.mjs`、`kernel-protocol-loopback.test.mjs`、`host-sdk-h1.test.mjs`、`agent-kernel-sdk-s3/s10/s11`、`kernel-boundary-gates.test.mjs`、`closeout-cleanup-2026-12-15.test.mjs` 全绿 |
| 边界门禁 | `node scripts/kernel-boundary-gates.mjs`：kernel / adapters / host 三域 0 违规（host 19 文件） |
| 冻结协议 | `protocol.v1.schema.json` sha256 === `protocol.v1.freeze.json`；git diff 无 schema/freeze 改动 |
| 静态门 | ESLint 新改动 0 error/0 新增 warning；`gate:code-size` PASS；`quality:knip:check` PASS；`docs:check` PASS；`closeout` 全绿 |
| 收口回写 | plan/roadmap/handoff/audit、registry/readings、impact-map、evidence 文档同步；代码 commit + 收口 commit 分离（并发 WIP 不误提交） |

## 4. 证据与状态

- 证据目录：`acceptance/host-sdk-h2-2026-12-15/`（`HOST-SDK-H2-EVIDENCE.md` + `HOST-SDK-H2-EVIDENCE.json`）。
- 收口结果（代码 `1dfe86c`）：HK-01 `test/host-sdk-h2.test.mjs` **6/6**；受影响定向回归 10 文件 **52/52**（含回环 E2E 2/2、host-tools 9/9、cutover 5/5、H1 7/7、S3/S10/S11 等）；`kernel-boundary-gates` PASS（kernel 75 / adapters 41 / host 19，0 违规）；`gate:code-size`/`quality:knip:check`/`quality:lint:ledger`/`gate:checkjs` PASS；protocol v1 schema sha256 未变；`closeout` 29/29（见收口提交与证据）。并发 WIP 保持未提交。
- 遗留限制：0.x 预览、`private: true`（未发布/未建仓）；0.1 执行准入 nonce 仅进程内；workspace 工具包为通用实现（Petri 124 工具目录仍在 Petri 适配层，未迁移 `workspace_replace/exec/process_*` 到云端最小目录）；`host-policy` 审批 store 由宿主注入（`host-runtime` 持久化未实现，Petri 仍用旧适配层 SQLite 写入）；H3/H4/H5 未开始；未操作阿里云。

G0 永久 maintained · G1 进行中（六序按令推进）。
