# KERNEL-SDK-S3 仓内对外 SDK 面（协议 v1 / 客户端 / 文档）— 收口证据

- 日期：2026-12-15；基线 `main@d711830ab`（S2 收口）；用户预授权连续推进。
- 边界：独立仓 / npm publish / 对外分发按计划红线保持待 owner 单独发令；本包只落仓内 SDK 面（`private: true`，零发布动作）。0 新依赖、不碰 G1+。
- 证据：本文件 + `KERNEL-SDK-S3.json`（Golden **10/10**）+ `test/agent-kernel-sdk-s3.test.mjs`（HK-01 **6/6**）。

## 1. 版本化 / 兼容矩阵 / 弃用策略

- `core/packages/kernel/sdk/compat.js`：SDK `@petri/kernel-sdk` `1.0.0-preview.1`（API v1 / Protocol v1 / Description schema v1 / Kernel contract v1 / State schema v1）；`COMPATIBILITY_MATRIX`（sdk `^1.0.0` ↔ contract 1 / state 1 / protocol 1）；`checkKernelCompatibility()` 返回不兼容原因（contract/state/protocol 逐项）；`DEPRECATION_POLICY`（≥2 minor、≥90 天、需替代、破坏性只进大版本）；`describeSdk()` 能力自描述。
- 版本与发布边界：`@petri/kernel`、`@petri/kernel-sdk` 均 `private: true`；README 明示独立仓/npm publish 待 owner 单独发令。

## 2. 协议 v1（schema + server/client）

- `sdk/protocol.v1.schema.json`：请求/响应/错误/能力/状态 envelope 的 JSON Schema（protocolVersion=1；kinds=describe/capabilities/run_task/export_state/import_state；状态 envelope schemaVersion=1）；不含私有提示词/人设文本。
- `sdk/protocol.js`：
  - `createRequest/parseMessage/createResponse`：版本协商（非 v1 → `unsupported_protocol_version`）、kind 校验（`invalid_protocol_kind`）、requestId 对齐、错误消息脱敏（`apiKey=secret` → `[REDACTED]`）。
  - `createKernelServer({kernel, runTask})`：describe（kernel/ports/sdk）、capabilities、run_task（缺 runner → `capability_missing`）、export_state、import_state；结构化错误 envelope。
  - `createInProcessTransport` + `createKernelClient`：薄 client（describe/capabilities/runTask/exportState/importState/request）；响应协议版本/requestId 不匹配即拒绝。

## 3. 多语言薄 client 与文档/示例

- **TS client 先行**：`core/packages/kernel-sdk-ts/index.ts`（零依赖 transport 注入；`tsc --noEmit --strict` 通过；package `private: true`）。
- **Python client**：`sdk/clients/python/petri_kernel_client.py`（stdlib；经 `kernel-cli --protocol` JSON-lines；describe + run_task `echo:echo py` 实测通过）。
- **Java client**：`sdk/clients/java/PetriKernelClient.java`（stdlib ProcessBuilder + 同一 JSON 协议；源码就绪；本机无 Java Runtime，`javac`/`java` 不可用 → 如实记 skipped，未伪造编译结果）。
- **CLI `--protocol`**：`core/packages/kernel-cli/cli.js` 支持 JSON-lines 请求/响应；`run_task` 实测返回 `ok=true / completed / echo:echo hello`。
- **文档/示例**：`core/packages/kernel/README.md`（Quickstart/ports/模块/状态可携带/Protocol v1/版本化/发布边界）；`core/packages/kernel/examples/quickstart.mjs` 可运行（输出 `completed / quickstart-ok`）。

## 4. 验证结果

- HK-01 `test/agent-kernel-sdk-s3.test.mjs` **6/6**（SDK 版本/兼容/弃用；协议 schema+校验+脱敏；client/server 往返+capability_missing；CLI 协议模式+Python client；Java client 源码测试在无 Java 环境跳过；TS 编译+quickstart+发布边界）。
- Golden `scripts/agent-kernel-sdk-s3.mjs` → `KERNEL-SDK-S3.json` **10/10**：sdk_version_compat_deprecation、protocol_schema_validators、client_server_roundtrip、cli_protocol_mode、python_client、java_client（skipped: javac unavailable，如实登记）、ts_client_typecheck、quickstart_example、docs_and_release_boundary、boundary_gate（边界 34 文件 0 违规）。
- 内核边界门禁 34 文件 0 违规；`tsc --noEmit`（TS client）0 错误；`quality:lint` 新文件 0 error/0 warning；`quality:knip:check` PASS（TS client / quickstart 2 文件按动态入口/非 JS 包留因入册）；`closeout` 28/28；0 新依赖。

## 5. 如实缺口

1. **独立仓 / npm publish / 对外分发未执行**：按计划红线等待 owner 单独发令；当前两包均 `private: true`，无任何发布动作。
2. 协议 v1 为仓内预览（SDK `1.0.0-preview.1`）；正式 v1 冻结与对外兼容承诺在对外发布裁决时确认。
3. Java client 因本机无 Java Runtime 未编译/运行（如实 skipped）；Python/TS/JS 已实测。
4. 真实 Provider/公网场景不在本包（client 以 CLI mock 宿主/进程内 server 验证）。
5. 完整 S0–S3 仍为首批抽取范围（loop×8+redaction+harness×3 + ports/state/runtime/orchestration/CLI/protocol）；providers/tools-executor/loop-orchestrator 等宿主耦合模块留后续批次经 ports/adapter 迁移。

G0 永久 maintained · G1 进行中（六序按令推进）。
