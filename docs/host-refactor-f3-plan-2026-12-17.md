# HOST-REFACTOR-F3：主仓剩余超预算大文件拆分（2026-12-17）

- **工作包**：`HOST-REFACTOR-F3-2026-12-17`（BLOCK 形态 · 承接 `HOST-REFACTOR-F2-2026-12-17`）
- **用户发令**：2026-12-17「好的 搞完宿主的优化」
- **状态**：`completed`（2026-12-17 收口；13 个目标文件全部 ≤700 行，尺寸例外 15→0）
- **truthDomain**：`host-refactor-f3`
- **依据**：`acceptance/block-92/size-exceptions.json` 剩余例外；`docs/host-remaining-design-map-2026-12-17.md` §7.2 F 续片
- **非目标**：不改产品功能/API/事件/权限/文案/DOM/样式；零新依赖；不触碰三独立仓与冻结 schema；不代签 UI 观感
- **范围**：宿主/壳层侧 8 个 + 前端侧 5 个超 700 行文件拆至预算内；移除已达标例外（tools-executor.js / mcp/registry.js）；同步尺寸台账/测试/影响图

## 完成语义
所有目标文件 ≤700 行、行为零变化、定向测试 + closeout 全绿、例外移除/台账同步、证据与 canonical 回写完成才可标 completed。G0 永久 maintained · G1 进行中（六序按令推进）。

## 进度记录
- 2026-12-17：**启动**（用户发令「好的 搞完宿主的优化」）；并行拆分 13 个文件。

- 2026-12-17：**完成（收口）**——宿主/壳层 8 + 前端 5 个超预算文件全部拆至 700 行预算内；新增 30+ 真模块；尺寸例外 15→0（清零）；`tsc`/lint 台账/`test:changed`（Node 1120 + 前端 322/1053）/closeout 31/31 全绿；行为/文案/DOM 零变化。G0 永久 maintained · G1 进行中（六序按令推进）。
