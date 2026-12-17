# HOST-REFACTOR-F2-2026-12-17 收口报告

- **工作包**：`HOST-REFACTOR-F2-2026-12-17`（BLOCK 形态 · 承接 `HOST-REFACTOR-BF-2026-12-17` F 首轮遗留项）
- **用户发令**：2026-12-17「下一步：HOST-REFACTOR-F2（Jev 不可用，按候选首位兜底）——project-workspace.tsx 剩余 1071 行页面壳继续拆 JSX/副作用簇」
- **结论**：`completed`（页面壳 1071→619 行；8 hook + 3 展示组件抽出；行为零变化；700 预算内并移除尺寸例外）

## 交付

| 簇 | 模块 | 行数 |
| --- | --- | --- |
| 项目数据/轮询/失效流/跨项目刷新 | `frontend/src/pages/project-workspace/useWorkspaceProjectData.ts` | 122 |
| harness 索引（项目 + done 结果） | `frontend/src/pages/project-workspace/useWorkspaceHarnessIndex.ts` | 62 |
| 右栏/工作面事件与菜单收起 | `frontend/src/pages/project-workspace/useWorkspaceSurfaceEvents.ts` | 64 |
| 会话种子/切项目复位/欢迎页首问 | `frontend/src/pages/project-workspace/useWorkspaceConversationSeed.ts` | 78 |
| URL 归一化/模式切换/结果查询同步/打开右栏 | `frontend/src/pages/project-workspace/useWorkspaceUrlActions.ts` | 93 |
| 结果打开（含冷启动 status 退避重试） | `frontend/src/pages/project-workspace/useWorkspaceOpenResult.ts` | 120 |
| 当前结果选择/统计/空选自动绑定 | `frontend/src/pages/project-workspace/useWorkspaceJobSelection.ts` | 67 |
| copilot 上下文投影 | `frontend/src/pages/project-workspace/useWorkspaceCopilotContext.ts` | 53 |
| 早退屏（加载中/致命错误） | `frontend/src/pages/project-workspace/WorkspaceEarlyStates.tsx` | 28 |
| 顶部横幅（运行时缺失/轻提示/瞬时错误） | `frontend/src/pages/project-workspace/WorkspaceBanners.tsx` | 53 |
| 关闭守卫弹层（整窗 + 文件页） | `frontend/src/pages/project-workspace/WorkspaceCloseDialogs.tsx` | 105 |

- 页面壳：`frontend/src/pages/project-workspace.tsx` **1071 → 619 行（−452）**；`project-workspace.hook-order.test.ts` 不变量保持（所有 hook 仍在 `if (loading)` 早退之前）。
- 尺寸台账：`gate:code-size` 619 ≤ 700 预算 → 从 `acceptance/block-92/size-exceptions.json` 移除该路径例外（例外 16→15）并重打 `size-baseline.json`。
- Lint 台账：搬迁导致存量抑制随文件移动（`eslint-suppressions.json`：`project-workspace.tsx` 5→1；新增 `useWorkspaceProjectData.ts` 1 + `useWorkspaceHarnessIndex.ts` 2；总实际错误 5→4 收缩 1 处，均为 verbatim 搬迁的既有 `react-hooks/set-state-in-effect` 存量）；新增 warnings 0（回调依赖数组归一后无新增）。
- 测试：新增 11 个测试文件 45 tests（hooks 8 + 展示组件 3）；工作区目录全量前端测试 25 文件 116 tests；`npm run test:changed` 52 文件 325 tests；`frontend npm run build` PASS。
- 文档：`docs/host-refactor-f2-plan-2026-12-17.md` 登记 `docs/DOC-REGISTRY.json`（truthDomain `host-refactor-f2`，status `completed`）；`docs/README.md` 514c；`docs/next-steps-roadmap.md` / `docs/project-workspace-handoff.md` 当前状态；`docs/ui-productization-audit.md` UI-765 纯重构注记；`docs/AUDIT-LOG.md` 启动/收口行；`test/impact-map.json` 新增 `host-refactor-f2` 归类规则。
- 验证记录：`docs:reconcile` 0 候选/0 未登记/0 校验问题；`docs:check` PASS（257 docs）；`ui:audit:check` PASS；`hygiene:check` PASS；`skills:check` PASS；`closeout` 31/31 PASS（`closeout-summary.txt`）。

## 诚实边界

- 纯行为保持重构：所有 effect/回调依赖逐字保留（仅将已稳定 setter/ref 补入 deps 消除新文件 warnings，无实际触发面变化）；DOM/样式/文案/交互零变化；不新增/变更任何 UI 观感状态（UI-765 仅公告注记，不入 in_progress/verified）。
- 新抽模块内部分 effect 注册顺序相对原单文件有局部前移/后移（同类独立订阅与异步加载，无相互状态依赖）；hook 调用次数与早退前不变量不变，全部既有前端测试与新增行为测试绿。
- closeout 31/31 门禁全绿；报告级非阻塞项 `quality:perf` / `quality:ear` 为红（0 条，存量环境报告项，不改变退出码，如实登记）。
- 零新依赖；未触碰三独立仓与冻结 schema；未运行打包态/实机观感验收（本包为纯重构，非观感项）。
- G0 永久 maintained · G1 进行中（六序按令推进）。
