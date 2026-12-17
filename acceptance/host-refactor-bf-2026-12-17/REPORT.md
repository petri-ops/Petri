# HOST-REFACTOR-BF-2026-12-17 收口报告

- **工作包**：`HOST-REFACTOR-BF-2026-12-17`（BLOCK 形态 · 承接 `HOST-REMAINING-REFACTOR-2026-12-17` 首包 A · 逐项 B–F）
- **用户发令**：2026-12-17「可以的 那你开整吧 按照计划逐个一次性推完」
- **结论**：`completed`（B/C/D/E/F 全部落地；行为零变化；逐项有定向测试/门禁）

## 阶段交付

| 阶段 | 交付 | 验证 |
| --- | --- | --- |
| **B 去单体** | `host/server/mcp/registry.js` **984→597** 行：抽出 `mcp/registry/skill-tools.js`（290）、`path-utils.js`（63）、`result-studio-override.js`（88）；`host/server/plugin-loader.js` **906→679** 行：抽出 `plugin-loader/manifest.js`（230）；导出面与行为不变 | MCP/plugin/skill 定向 115 tests（112 pass/3 skip）+ `test:changed` 全绿 |
| **C 薄 shim 退场** | 46 个纯 re-export 薄 shim（45 个 ≤4 行 + `shared-backend/atomic-file.js` 8 行兼容薄壳）全部删除；113 文件 157 处 require 迁至 `host/packages/*` 真源（另修 directory-require/段式 path.join/前端 vitest 路径）；24 个 kernel-adapters host binder 重新归类为宿主 adapter（保留）；`upload-domain-validation.js` 记为 Petri 宿主实现；台账 §1 已退场 46 / §2 保留 binder 24；测试/脚本/impact-map/W5a 基线同步；`src/diagnostic-redaction.js`、`src/mcp-server.js` 等运行时路径更新 | 涉及定向测试 254→2443 tests 全绿；`closeout-cleanup` / `petri-redundancy-cleanup` / `agent-kernel-sdk-s1/s4/s6` / `w8` / `loop-*` / `test-affected` / 前端 `model-capabilities|preferences` 全绿 |
| **D helpers 边界与去重** | 扫描 `helpers/**` 跨文件同名函数；收编 `defaultDeepseekKeyLookup`（5→1，`helpers/model/deepseek-key-lookup.js`）与 `sha256`（8→1，`helpers/runtime/sha256.js`）；新增 G6 单源门禁 `test/helper-single-source.test.mjs`（4 tests）；其余同名族（readStore/writeStore/storePath/lookup/normalize 等 16 族）经读实现判定为域专属，记录不合并（`helpers-duplication-scan.md`）；未新增顶层 helper 文件（60/60 不变） | 单源 4/4 + `test:changed` 全绿；code-size 台账 68→66 文件 / 66111→63747 行（删 shim + 拆单体后自然下降） |
| **E IPC 单一来源生成** | 真源 `src/ipc/channels.js`（185 通道）+ `src/preload.template`（207 处 `__IPC_CHANNEL__('group','key')__` 占位）；`scripts/generate-preload.mjs` 生成 `src/preload.js`（文件头 GENERATED；与改造前逐字一致仅多 1 行头注释；183 个 preload 实际引用通道全部来自注册表；2 个非 IPC 字符串 `petri:soft-refresh` 为 DOM CustomEvent 保留字面量）；`package.json` 增 `generate:preload` 并接入 `prebuild --check`；新增 `test/preload-generated.test.mjs`（3 tests） | 生成一致门禁 PASS；preload/clipboard/m6 18 tests 全绿 |
| **F 前端工作台拆分** | `frontend/src/components/copilot/ToolActivityList.tsx` **1029→309** 行：拆分 `tool-activity/shared.tsx`（103：RowCopyButton/常量/计时 hooks/previewSourceOf）、`tool-activity/rows.tsx`（598：ReasoningRow/TerminalBody/TerminalRow/ActivityBody/ActivityRow/QoderRow）；`frontend/src/pages/project-workspace.tsx` **1110→1071** 行：抽出 `project-workspace/useWorkspaceCloseGuards.ts`（关闭守卫状态簇：脏位图/文件面板关闭/整窗 beforeunload） | `tsc --noEmit` 0 error；vitest `ToolActivityList.test.tsx` 30 + auto-trigger 3 + generated-video 3 + `project-workspace.hook-order.test.ts` 2 全绿；生产行为/样式零变化 |
| **收尾** | `docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `skills:check`；`npm run test:changed`；`npm run closeout`（`closeout-summary.txt`）；canonical 回写 + 证据 | closeout 31/31 PASS |

## 诚实边界

- C 保留的 24 个 host binder 是 kernel-adapters 工厂的宿主注入组装，不属可删兼容 shim（台账 §2 明示）；HOST-SDK-H2 的 3 个协议宿主适配（host-policy/host-tools/approval）亦保留（§5）。旧薄 shim 0 残留。
- D 只收编可证同语义重复；其余同名函数为域内实现（不同存储路径/schema/诊断码），强合并会造第二套配置契约，故按域保留。`sha256` 统一按 Node `crypto.update` 默认语义（string=utf8，Buffer=原始字节），8 处原调用均字符串或 Buffer，行为等价。
- E 的模板 `src/preload.template` 为非 .js 扩展（避免语法/lint 门禁把占位符当可执行 JS）；`src/preload.js` 仍是 sandbox 自包含字面量文件（不 require 本地模块）。新增通道流程=登记 `channels.js` → 模板用 `__IPC_CHANNEL__` 引用 → `npm run generate:preload`。
- F 为工作台大组件拆分首轮：`ToolActivityList` 完成三段拆分；`project-workspace.tsx` 抽出关闭守卫状态簇（仍为 1071 行页面壳，进一步拆 JSX/其余副作用簇可另包发令）；UI-763 观感未触碰。
- 零新依赖；未触碰三独立仓与冻结 schema；G0 永久 maintained · G1 进行中（六序按令推进）。
