# HOST-REFACTOR-BF：主仓未抽层重构 B–F（2026-12-17）

- **工作包**：`HOST-REFACTOR-BF-2026-12-17`（BLOCK 形态 · 承接 `HOST-REMAINING-REFACTOR-2026-12-17` 首包 A 之后逐项推进 B–F）
- **用户发令**：2026-12-17「可以的 那你开整吧 按照计划逐个一次性推完」
- **状态**：`completed`（B–F 全部完成；2026-12-17 收口）
- **truthDomain**：`host-refactor-bf`
- **依据**：`docs/host-remaining-design-map-2026-12-17.md` §7.2 候选 B–F
- **非目标**：不改产品功能/API/事件/权限/启动顺序；零新依赖；不触碰三独立仓与冻结 schema；不代签 UI 观感

## 阶段与验收

| 阶段 | 交付 | 验收 |
| --- | --- | --- |
| **B 去单体** | `mcp/registry.js` 抽 `registry/skill-tools.js`、`registry/path-utils.js`、`registry/result-studio-override.js`（984→597 行）；`plugin-loader.js` 抽 `plugin-loader/manifest.js`（906→679 行） | 既有 MCP/plugin/skill 定向测试全绿；导出面不变 |
| **C shim 退场** | 45 个纯 re-export 薄 shim 全部退场：引用迁移到 `host/packages/*` 真源并删除旧文件（`upload-domain-validation` 属宿主实现、24 个 binder 属宿主 adapter 重新归类）；台账/测试/影响图同步 | 旧薄 shim 0 个存在；tracked-consistency/test:changed/closeout 绿 |
| **D helpers 边界与去重** | 扫描并收编已确认重复的 helper 实现（如 defaultDeepseekKeyLookup/sha256/readStore 等按证据取低风险族）；新增 helper 重复门禁基线（只减不增） | 定向测试 + 门禁绿；重复族数量留证 |
| **E IPC 单一来源生成** | `src/ipc/channels.js` 为单一来源 + `src/preload.template.js` → `scripts/generate-preload.mjs` 生成 `src/preload.js`（generated 标记）；prebuild/门禁校验生成物与源一致 | 生成一致门禁绿；IPC/desktop-bridge/前端相关测试绿 |
| **F 前端工作台拆分** | `project-workspace.tsx` 与大块工作台组件按功能抽分子模块/纯 helper（不改行为与样式） | 前端 typecheck/lint/定向测试/build 绿；UI 台账不代签 |
| **收尾** | test:changed / closeout 全绿、证据 `acceptance/host-refactor-bf-2026-12-17/`、canonical 回写、commit/push | 全部门禁绿 |

## 完成语义

B–F 全绿且证据齐备、canonical 回写完成才可标 `completed`；如某阶段发现不成立/高风险，如实关闭并写明理由。G0 永久 maintained · G1 进行中（六序按令推进）。

## 进度记录

- 2026-12-17：**启动**（用户发令「可以的 那你开整吧 按照计划逐个一次性推完」）；B–C–D–E–F 逐项推进。
- 2026-12-17：**B–F 完成（收口）**——B：`mcp/registry` 984→597、`plugin-loader` 906→679（抽 skill-tools/path-utils/result-studio-override/manifest）；C：46 纯 re-export 薄 shim 删除（113 文件 157 处 require 迁移 host/packages 真源；24 binder 归类宿主 adapter；台账/测试/影响图同步）；D：`defaultDeepseekKeyLookup` 5→1、`sha256` 8→1 + `test/helper-single-source.test.mjs` G6 门禁 + 重复扫描证据；E：`channels.js` + `preload.template` → `scripts/generate-preload.mjs` 生成 `src/preload.js`（207 占位/183 通道；`--check` 入 prebuild；`test/preload-generated.test.mjs`）；F：`ToolActivityList` 1029→309（tool-activity/shared+rows）+ `project-workspace` 抽 `useWorkspaceCloseGuards`（1110→1071）。验证：`test:changed` 全绿；`closeout` 31/31 PASS；`docs:check`/`docs:reconcile`/ui/hygiene/skills 全绿；证据 `acceptance/host-refactor-bf-2026-12-17/`。行为零变化、零新依赖。G0 永久 maintained · G1 进行中（六序按令推进）。
