# CROSS-LAYER-STABILITY-2026-12-19 S-07 收口报告

- 工作包：CROSS-LAYER-STABILITY-2026-12-19（动态包 · planned · S-07 单条发令）
- 用户发令：2026-12-19「可以的 直接搞完 S02-08」；续接「行 你确定好了之后 把工作接上」
- 基线：HEAD = origin/main = `d3ae2aaf1`（S-06 收口后；S-07 实现 WIP 续接并收口）
- 范围：server 子域双向边收编 + 死代码/断链 shim 清理 + port-guard 本地化 + 版本号单源收编

## 1. 红态（实测）

`test/cross-layer-stability-2026-12-19.test.mjs` 新增 S-07 三条断言 → 修复前 `s07-hk01-red.txt`（17 pass / 3 fail）：

- `S-07 server 子域：无新增双向边`：命中 17 条方向（agent-tools↔helpers、agent-tools↔packs、agent-tools↔mcp、domain↔governance、helpers↔routes、helpers↔packs、packs↔routes、packs↔mcp、mobile-gateway↔routes）；
- `S-07 死代码/断链 shim 清理 + port-guard 本地化 + 迁移落位`：文件未删 / port-guard 仍引壳层包 / 收编落位未齐；
- `S-07 台账回写 + 证据落盘`：台账与证据未落。

## 2. 双向边收编（8 对归零 → 仅登记留存 helpers ↔ packs）

| 双向对 | 处理 |
| --- | --- |
| `agent-tools ↔ helpers` | `agent-loop-control` / `security-boundaries` / `tool-metadata` / `vision-image-io` / `workspace-tools/internals` 迁 `server/helpers/agent/`（`workspace-tools-internals.js`）；`helpers/trajectory-events` → `agent-tools/trajectory-events.js`；`helpers/trust/trust-overview` → `agent-tools/trust-overview.js`；`helpers/approval/approval-input-revalidation` → `agent-tools/approval-input-revalidation.js`；`harness-integration` 的 agent-tools 依赖（registry / agent-tool-policy）改由 `server/loop-orchestrator.js` 经 `createHarnessIntegrationWithAgentTools` 注入（`post-turn` 等纯消费面走 base）；新增 `helpers/agent/run-tool-slot.js` 注入槽 |
| `agent-tools ↔ packs` | `packs/domain-availability.js` → `agent-tools/domain-availability.js`；`result-selection-tools` 经 `run-tool-slot` 取 `runTool`（`agent-tools/registry.js` 组合根注入 `configureRunTool`）；packs 不再 require agent-tools |
| `agent-tools ↔ mcp` | `mcp/registry` 改引 `helpers/agent/tool-metadata`；`mcp/registry/run-plugin-script` 改引 `helpers/agent/security-boundaries`（`checkAllowedDownstream` 单源迁 security-boundaries，agent-tool-policy 保留兼容导出）；mcp 不再 require agent-tools |
| `domain ↔ governance` | 域契约版本号（`SCIENTIFIC_TASK_SPEC_VERSION` 等 6 个）收编 `libs/libcore/schema-versions.js` 单一登记处；`governance/g0-baseline` 与 `domain/*` 均从该处取版本（governance 不再 require domain；domain→governance 仅余 `project-run-layout → g0-baseline` 单向） |
| `helpers ↔ routes` | `buildProgressDigest` / `clip` 抽到 `helpers/agent/agent-progress-digest.js`（`routes/ai-agent/resume` 原样 re-export 兼容；`helpers/agent-fallback` 直引新模块） |
| `mobile-gateway ↔ routes` | `mobile-gateway` 不再 require `../routes`，全量路由注册改由 `server/server-main.js` 注入 `mountFullRoutes` |
| `packs ↔ routes` | `packs/media/generate-tools` 改引 `domain/generated-artifact-path`（`buildGeneratedArtifactUrl` 单源），不再 require `routes/generated-file` |
| `packs ↔ mcp` | `packs/result/result-edit-tools` 的 `callTool` 改由 `agent-tools/registry.js` 注入 `configureCallTool`（不再 require `mcp/registry`） |

唯一登记留存：`helpers ↔ packs`（`helpers/tools-executor/job-run-finalizer.js` → `packs/result/result-archive` 1 条，result-archive 归 `packs/result` 属 W10-01 领域桶契约，不可回迁）。

## 3. 死代码 / 断链 shim / port-guard / 版本号

- 删 `server/mcp/branch-context.js`（旧布局动态 require，零引用死代码）。
- 删 `src/owned-backend-supervisor.js`（MAIN-REPO-EXTRACT E2 断链 shim，零引用）。
- `server/port-guard.js` 本地化：不再 require `host/packages/electron-backend/src/port-guard.js`，本地实现同语义 `tryBindPort` / `PORT_IN_USE_EXIT_CODE = 77`（零依赖仅 node:net）；后端对壳层包引用归零。
- 版本号收编 `libs/libcore/schema-versions.js`（6 个常量）；`g0-baseline` / `scientific-task-spec` / `scientific-replay-package` / `artifact-profiles` / `agent-workflow` 同步。

## 4. 契约测试（HK-01 红→绿）

追加 3 断言（S-01 5 + S-09 4 + S-02 1 + S-05 3 + S-04 2 + S-06 2 + S-07 3 = 20）：

- server 子域无新增双向边（唯一登记留存 `helpers ↔ packs`；8 方向归零；`helpers→packs` 仅 1 条）；
- 死代码/断链 shim 清理 + port-guard 本地化 + 收编落位 + 版本号收编；
- 台账回写 + 证据落盘。

绿态：`s07-hk01-green.txt`（20/20 PASS）。

## 5. 基线 / 既有红登记

- `acceptance/block-92/size-baseline.json` 重打（搬迁文件路径/行数同步）。
- `acceptance/post-s7-2026-11-10/h9/big-file-anchor.json` 经 `node scripts/post-s7-big-file-ratchet.mjs --write` 收紧：`server/loop-orchestrator.js` 962→959（S-07 注入改一行 require，−3）；`frontend/src/pages/project-workspace.tsx` 619→612（S-05 barrel 归位，−7）；`test/loop-orchestrator-subdomains.test.mjs` 行数锚同步 959 并留因。
- `test/helpers-placement-baseline.json` 顶层 60→59（`trajectory-events.js` 迁 agent-tools）。
- `test/impact-map.json`：`cross-layer-stability` 规则补 S-07 note + 收编路径；移除 3 条已删 shim `src/owned-backend-supervisor.js` 的悬空 pattern（block457 / runtime-hotswap / main-repo-extract，`gate:tracked-consistency`）；重跑 `node scripts/post-k7-readings-generate.mjs`（497 规则 / 52 未映射）。
- `test/knip-baseline.json` 保持 HEAD 不动（撤销 WIP 中移除 `owned-backend-supervisor` 键的改动）：既有红「保留面 249→248 未下调」如实登记；改动它会经 impact-map 选中 `test/host-sdk-h5.test.mjs` 既有 stale 断言红（不代修）；`knip-ratchet` 检查 PASS（仅提示可下调 2 处：`resolveCoreRoot`、`src/owned-backend-supervisor.js`）。
- 既有红不代修：`quality:perf` / `quality:ear` 报告级红；`test/host-sdk-h5.test.mjs` 未选中不阻断。

## 6. 影响面 / 红线

- server 子域搬迁/收编 + 壳层 1 删 + libs 版本号登记 + 测试/脚本/基线/文档/证据；行为不变（注入同函数、port-guard 同语义、re-export 兼容）；零新依赖；未动独立仓/pin；未放宽门禁（新增子域双向边门禁）。

## 7. 验证

- HK-01 20/20（红→绿）；改动测试 24 文件 208 断言（收口前 207 pass，唯一失败=待回写台账）；收口过程修复 2 处：`server/routes/ai-agent/resume.js` 删未用 `clip` 解构（block404 lint 门红）、impact-map 移除 3 条已删 shim 悬空 pattern（`gate:tracked-consistency` 红）。
- `test:changed`（changed=110 / nodeTests=272 / frontendTests=131 / syntax=70）全绿：2140 tests / 2134 pass / 6 skip / 0 fail（含 `test/block404-l0-criteria-gates.test.mjs` 15/15）。
- `docs:check` PASS（287 文档）；`docs:reconcile` 0 候选 / 0 issues；`ui:audit:check` PASS；`hygiene:check` PASS。
- `npm run closeout` PASS — 35 门禁全绿（`gate:tracked-consistency` / `gate:code-size` / `quality:arch` / `quality:lint` / `quality:knip:check` / `gate:post-h9-contracts` 等）；报告级既有红 `quality:perf` / `quality:ear` 如实登记；证据 `acceptance/cross-layer-stability-2026-12-19/s07-closeout.txt`。

G0 永久 maintained · G1 进行中（六序按令推进）。
