# HOST-SDK-H1 验收证据（2026-12-15）

- 工作包：`HOST-SDK-H1`（host-protocol + host-run-state 抽取）
- 代码提交：`351ae1db3`；收口提交：本次收口 commit
- 依据：`docs/host-sdk-public-api-draft-2026-12-15.md` §9 D1–D9 草案默认值（CJS + `.d.ts`、宿主侧审批、不发布/不建仓）
- 性质：仓内 0.x 抽取与只读/本地测试；**不改 protocol v1 冻结 schema、0 新依赖、未发布、未操作阿里云**；并发 WIP 未提交

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| `@petri/host-protocol` `0.1.0-preview.0` | `core/packages/host-protocol/`（8 文件） | CJS + `.d.ts`；`createHostProtocolClient` / `createNodeHttpTransport` / 常量与错误码；RPC/SSE/tool_call/握手/能力协商/TLS+SNI/tokenProvider；不依赖 kernel 运行时 |
| `@petri/host-run-state` `0.1.0-preview.0` | `core/packages/host-run-state/`（5 文件） | CJS + `.d.ts`；`createRunStateStore` / `createEventBridge` / `RUN_PHASES` / `RUN_STATUSES`；内核 `seq` 与宿主 `localSeq` 分离；无 React/DOM/网络/存储依赖 |
| protocol v1 wire core 单源 | `core/packages/kernel-sdk-ts/protocol.js` + `protocol.d.ts` | 常量/请求响应信封校验/事件信封/错误形状；`kernel-sdk-ts/index.ts` 与 `host-protocol` 共用（`kernel-sdk-ts/package.json` 增加 `files`/`exports`，版本保持 `1.0.0-preview.2`） |
| Petri 旧路径薄 shim | `core/petri-server/kernel-protocol/client.js` | 只保留旧 API 形状（`createKernelProtocolClient`/`createKernelProtocolClientFromEnv`/`runTaskWithEvents`/`exportState(data)`）；实现全部在 `@petri/host-protocol` |
| host-sdk 边界门禁 | `scripts/host-sdk-boundary-check.mjs` + `scripts/kernel-boundary-gates.mjs` | host-protocol 禁 kernel 运行时/petri-server/express/electron/DB/env；host-run-state 无外部 require；并入统一入口 |
| H1 契约测试 | `test/host-sdk-h1.test.mjs` | 7 tests（包面/边界/握手/token 脱敏/事件流/dispatcher/重连/410/reducer/桥/旧 shim） |
| 文档 | `docs/host-sdk-h1-protocol-run-state-2026-12-15.md`、`core/README.md`（11 子包）、`docs/shim-retirement-ledger.md` §4、两包 README/CHANGELOG | 治理与使用说明 |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| H1 HK-01 | **7/7 PASS** | `node --test test/host-sdk-h1.test.mjs`（包面/冻结 schema/握手 fail-closed/token 脱敏/runTaskStream+dispatcher/streamTaskEvents(afterSeq)/重连/410/close/reducer/审批事件/桥/shim） |
| 回环 E2E | **2/2 PASS** | `node --test test/kernel-protocol-loopback.test.mjs`（独立 server 进程 + Petri shim 经 `@petri/host-protocol`：鉴权/事件/tool_call/重启/重连/410） |
| 受影响定向回归 | **46/46 PASS**（9 文件） | H1 7 + loopback 2 + cutover 5 + host-tools 10 + S3 6 + S10/S11 9 + boundary 3 + cleanup 5；依次运行 `node --test test/host-sdk-h1.test.mjs test/kernel-protocol-loopback.test.mjs test/kernel-protocol-cutover.test.mjs test/kernel-protocol-host-tools.test.mjs test/agent-kernel-sdk-s3.test.mjs test/agent-kernel-sdk-s10.test.mjs test/agent-kernel-sdk-s11.test.mjs test/kernel-boundary-gates.test.mjs test/closeout-cleanup-2026-12-15.test.mjs` |
| 边界门禁 | **PASS** | `node scripts/kernel-boundary-gates.mjs`：kernel 75 文件 / adapters 41 文件 / host 5 文件，0 违规 |
| 协议冻结 | **PASS** | `protocol.v1.schema.json` sha256 `ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483` === `protocol.v1.freeze.json.schemaSha256`；schema/freeze 无 git diff |
| 静态门禁 | **PASS** | `gate:code-size` PASS（台账 73 文件 / 总行 70,766 / 预算 700）；`quality:knip:check` PASS（保留面 438 键，3 个公共 `.d.ts` 以 `--allow-grow` 留因入册）；`quality:lint:ledger` PASS（warnings 2371，分域 1447/396/528，无新增）；`gate:checkjs` PASS；`gate:tracked-consistency` PASS |
| 文档治理 | **PASS** | `npm run docs:check` PASS（`docs/reconcile` 无未注册/断链；工作树含并发 notes WIP 时 699 注册，clean 收口树 698/680） |
| closeout | **PASS 29/29** | 第二次运行 `npm run closeout` 全绿（`test:changed` node 362 tests：361 pass/0 fail/1 skip；frontend 187/187；`gate:post-h9-contracts` 11 文件/187 项全绿；`quality:perf`/`quality:ear` 为既有 report-only 红，不改退出码） |

### 说明（诚实记录）

1. **首次 closeout 运行失败于无关存量测试的并发抖动**：`test/block520-p0-observability.test.mjs` 的 `OB-004 error-log 落盘且 dedupe 抑制重复` 断言顺序为 `['second','first']`（`core/shared-backend/error-log.js` 的 `fsPromises.appendFile` 异步写并发顺序不稳）；单独复跑该文件 **4/4 PASS**，重跑 `npm run closeout` **29/29 PASS**。未修改该测试/实现（非 H1 范围）。
2. **测试范围**：定向 + closeout 的 `test:changed`（受并发 WIP 影响覆盖 51 个 node test 文件 + 1 个前端测试文件）；未执行全量 `npm test` / `test:all:workspace`（治理默认不跑，留发布前/CI）。
3. **0.x 限制**：两包 `private: true`、`0.1.0-preview.0`，未发布/未建独立仓；H2–H5（host-tools / host-policy / host-runtime / host-sdk 组合 + 第二宿主 smoke / 1.0 冻结）未开工；Petri UI 展示摘要（`tool-events.js` / `conversationRunStore.ts`）仍留 Petri，未迁移到 `host-run-state`。
4. **协议范围**：`kernel/sdk/protocol.js` 的服务端协议实现未改（避免触碰冻结边界）；host 侧 wire core 已收敛到 `kernel-sdk-ts/protocol.js`，冻结 schema 未变。
5. **并发 WIP**：`docs/general-agent-sdk-notes-2026-12-15.md` 及 `docs/DOC-REGISTRY.json` / `docs/README.md` / `docs/post-k7-readings-single-source.json` 的未提交 notes WIP、未跟踪用户资产均零提交/零改动。

## 3. 关键文件

- `core/packages/host-protocol/index.js` / `lib/client.js` / `lib/stream.js` / `lib/node-transport.js` / `index.d.ts` / `package.json`
- `core/packages/host-run-state/index.js` / `index.d.ts` / `package.json`
- `core/packages/kernel-sdk-ts/protocol.js` / `protocol.d.ts` / `index.ts` / `package.json`
- `core/petri-server/kernel-protocol/client.js`
- `scripts/host-sdk-boundary-check.mjs` / `scripts/kernel-boundary-gates.mjs`
- `test/host-sdk-h1.test.mjs` / `test/kernel-boundary-gates.test.mjs` / `test/impact-map.json`

G0 永久 maintained · G1 进行中（六序按令推进）。
