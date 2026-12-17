# RULING-ABC-DECISION-2026-12-17 收口报告

- **工作包**：`RULING-ABC-DECISION-2026-12-17`（承接 UI-OBSERVATION-BATCH；用户原话「行」一次性批准 A1+B1+C1）
- **结论**：`completed`（12 条按批准标准补证：10 条翻 verified，2 条数据态不可达保留；不代签）

## 批准标准

- **A1** 失败/降级给真实原因 + 下一步动作，不静默、不猜测。
- **B1** 文字少、默认收敛、列宽克制、少线条（2026-11-20 定稿审美通则）。
- **C1** 红绿灯正常态可见/最大化隐藏；联网开关勾选即生效。

## 交付

| 状态 | 条目 | 证据 |
| --- | --- | --- |
| verified | UI-697 | `ui-697-binary-reason.webp`：binary 降级原因（推荐 R/RStudio、下载副本）与动作在场 |
| verified | UI-726 | console.error `reasonCode=A1_ACK_SUBMIT_FAILED`（纯诊断面无截图面，结构化 JSON） |
| verified | UI-734 | `ui-734-float-handle.webp`：悬浮把手在场，背景透明、无灰线 |
| verified | UI-740 | `ui-740-tool-menu.webp`：四组菜单（主工作区/分析治理/审计证据/环境入口）在场 |
| verified | UI-741 | `ui-741-toggle-effective.webp`：勾选 false→true 即时生效提示在场，测后恢复 false |
| verified | UI-742 | `ui-742-merged-jobs.webp`：右栏合并任务/工作流布局在场，无溢出 |
| verified | UI-746 | `ui-746-normal.webp` / `ui-746-maximized.webp` / `ui-746-restored.webp`：正常态三灯可见、最大化隐藏、恢复后回来 |
| verified | UI-757 | `ui-757-empty/loading/error.webp`：三态在场，错态为中文原因+下一步，`rawLeak=[]` |
| verified | UI-758 | `ui-758-memory-scope.webp`：项目作用域前缀 `[p_...]` 在场 |
| verified | UI-760 | `ui-760-trust-network.webp` / `ui-760-provenance.webp`：信任只读块与 provenance 在场 |
| 保留 | UI-699 | demo 工作区未渲染会话/结果库长列表行，`content-visibility` computed 计数 0；不伪造 DOM 注入 |
| 保留 | UI-761 | updater IPC disabled 且桥冻结，无 `releaseNotes` / `rollbackVersion` 数据态；不启停栈造态 |

- **A1 呈现面修复**：新增 `frontend/src/lib/friendlyError.ts` 单源，把 `Failed to fetch` 等裸错误映射为「原因 + 稍后重试」；接入 `UsageCostPanel` / `DecisionUsagePanel` / `UsageResourcePanel` 三处 `usage-mine` 消费者，新增 3 tests，最终实机 `rawLeak=[]`。
- 证据截图按 `gate:asset-weight` 以 1280 宽 / q55 转 WebP（目录 30MiB→908KiB），flow 内压缩参数同步；仓内可提交证据 PASS。
- 离屏 CDP 9223 flow：`.agents/skills/petri-dev-infra/dev-verify/flows/ruling-abc-decision.cjs`，最终 `npm run verify -- ruling-abc-decision` 退出码 0、13/13 断言；16 张 WebP + 结构化结果在同目录。
- 临时数据（fetch fixture、联网开关值、viewport override）均已恢复；未改产品功能/路由/IPC 契约。

## 验证

- `ui:audit:check` / `docs:check` PASS；`test/test-affected` 22/22；`ui-ledger-status-contract` 5/5；`test:changed` 全绿；`closeout` 31/31（见 `closeout-summary.txt`）。

## 诚实边界

- 10 条 `verified` 是 dev Electron 边界内（离屏实机截图/断言），不外推 packaged/Provider/GA。
- 2 条 unavailable 不是失败，是判据所需数据态未在场；未补拍、未伪造、未代签。
- UI-746 的 CDP `Browser.setWindowBounds` 在测试实例不可用（`-32601`），改用应用自身 `window.maximize()` 驱动真实最大化事件，三态截图在场；如实标注路径差异。
- 零新依赖；未触碰三独立仓与冻结 schema。
- G0 永久 maintained · G1 进行中（六序按令推进）。
