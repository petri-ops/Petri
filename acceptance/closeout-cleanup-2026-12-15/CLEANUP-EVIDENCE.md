# 收尾整理工作包（2026-12-15）— 证据

- 约束：不改行为、不新增依赖、不对外发布；未跟踪 WIP 零触碰。
- 证据：本文件 + `CLEANUP-EVIDENCE.json`（Golden **5/5**）+ `test/closeout-cleanup-2026-12-15.test.mjs`（HK **5/5**）+ `test/kernel-boundary-gates.test.mjs`。

## 1. 旧 shim / 宿主旧路径清点（不擅删在用兼容层）

- 新增 [`docs/shim-retirement-ledger.md`](../../docs/shim-retirement-ledger.md)：列出 **shared-backend 29 个 shim**、**petri-server/helpers 27 个薄 shim**、**24 个 kernel-adapters 宿主 binder**（共 80 项），逐项标注目标实现、生产/测试引用数、去留与期限。
- 处置：全部保留（在用/测试契约/零引用观察）；零引用观察项 2027-03-31 复核，其余 2027-06-30 或 v2.0 先到者复核；本次删除 0 个。

## 2. 文档补齐

- 新增 [`core/README.md`](../../core/README.md)：三层结构（`core/packages` / `core/petri-server` / `core/shared-backend`）依赖方向、约束与门禁入口。
- 9 个子包 README 齐全：`kernel`（既有）、`kernel-adapters`、`kernel-cli`、`kernel-sdk-ts`、`shared-config`、`shared-copilot`、`shared-pack-assets`、`shared-telemetry`、`std`。

## 3. 冗余清理（行为保持）

- **canonical JSON 合并**：以 `core/packages/kernel/lib/canonical-json.js` 为准，吸收 `Date → ISO` 处理与 8 层 depth guard；`loop-contract`/`harness-state`/`state`、`artifact-profiles`/`execution-admission`/`result-edit-intent`/`result-ref-transaction-schema`/`result-studio-table-query`、`g0-*`、`workflow-script`/`scene3d` 等本地副本改为统一引用；自包含 replay wrapper 同步同语义。
- **公共 helper**：新增 `kernel/lib/truncate.js`（loop-checkpoint/loop-failure-diagnoser/mcp server 共用，MCP 保留原 `\n... (已截断)` 后缀）；`ai-usage-helper.getRecordAiUsage()` 统一 3 个 provider；`providers/provider-usage.js` 统一 `usageArgs`（deepseek/responses）；`providers/provider-request.js` 统一 `/models` 选项与端点解析（deepseek/anthropic）。
- **常量单源**：`EMBEDDING_DIM`/`EMBEDDING_MODEL` 收至 `kernel/memory/embedding-dim-guard.js`（dashscope/memory-vectors/knowledge-space/memory-policy 共用）；`DEFAULT_BASE_URL` 收至 `providers/provider-constants.js`（deepseek/responses/anthropic/openai 兼容注册共用）；`SDK_VERSION` 由 `protocol.v1.freeze.json` 单源读取（`compat.js` 不再重复字面量）。
- **过度导出收缩**：只读复核 `core/packages` 78 个零引用导出（生产+测试解析），收缩 60 个明显内部 helper/常量导出（保留 port 契约、state API、公共常量与测试引用面：`thinking-budget-headroom` 等引用已回归）。
- **本机缓存**：清理 `core/packages/kernel/sdk/clients/python/__pycache__`、`resources/model3d/__pycache__`、包内 pycache、`dist/mac`（旧 unpacked x64 缓存）、`dist/mac.tmp.lock`、`dist/.DS_Store`；S3 Python 测试加 `PYTHONDONTWRITEBYTECODE=1` 防再生。

## 4. 测试 / CI 入口统一

- 新增 `scripts/kernel-boundary-gates.mjs`（聚合并行 kernel/adapter 边界门禁）与 npm 脚本 `gate:kernel-boundaries` / `test:kernel-boundaries`；`gate:kernel-boundaries` 已加入 `closeout` 门链。
- 新增统一测试 `test/kernel-boundary-gates.test.mjs`（正例 + adapter 宿主注入负例 + 可编程调用）；**S6–S9 重复的边界禁用例已合并移除**（S9 保留 11 模块迁移面断言为普通用例）。
- 当前结果：kernel **75 文件 / 0 违规**、adapters **41 文件 / 0 违规**。

## 5. 归档 acceptance 证据与文档（阶段证据保留）

- 新增归档索引 [`docs/archive/checkpoints/closeout-2026-12-15.md`](../../docs/archive/checkpoints/closeout-2026-12-15.md)（并在 `docs/archive/README.md` 登记）。
- `acceptance/` 阶段证据（KERNEL-SDK S0–S11、G-10 smoke、UPG 等）**保留原位**，不移动/不改写；未移动带活跃引用/测试锚点的 canonical 文档。

## 验证

- HK `test/closeout-cleanup-2026-12-15.test.mjs` **5/5**；Golden **5/5**；S0–S11 + G-10 HK **61/61**；定向回归（provider/loop/canonical/model/result/g0 等 **697 tests，0 fail**）；边界 75/41 文件 0 违规；`closeout` **29/29** 门链全绿（含新增 `gate:kernel-boundaries`）。
- 未新增依赖；未发布；未跟踪 WIP 零触碰。

G0 永久 maintained · G1 进行中（六序按令推进）。
