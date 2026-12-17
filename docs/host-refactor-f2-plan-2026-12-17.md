# HOST-REFACTOR-F2：project-workspace.tsx 页面壳 JSX/副作用簇继续拆分（2026-12-17）

- **工作包**：`HOST-REFACTOR-F2-2026-12-17`（BLOCK 形态 · 承接 `HOST-REFACTOR-BF-2026-12-17` F 首轮，继续拆 1071 行页面壳）
- **用户发令**：2026-12-17「下一步：HOST-REFACTOR-F2（Jev 不可用，按候选首位兜底）——project-workspace.tsx 剩余 1071 行页面壳继续拆 JSX/副作用簇」
- **状态**：`completed`（2026-12-17 收口；页面壳 1071→619 行，降至 700 预算内并移除尺寸例外）
- **truthDomain**：`host-refactor-f2`
- **依据**：`acceptance/host-refactor-bf-2026-12-17/REPORT.md` 诚实边界（F 首轮遗留「进一步拆 JSX/其余副作用簇可另包发令」）；`docs/host-remaining-design-map-2026-12-17.md` §7.2 候选 F；`docs/project-workspace-handoff.md`
- **非目标**：不改产品功能/API/事件/权限/启动顺序/文案/DOM/样式；零新依赖；不触碰三独立仓与冻结 schema；不代签 UI 观感

## 交付范围

| 簇 | 抽出模块 | 说明 |
| --- | --- | --- |
| 项目数据/轮询/失效流 | `project-workspace/useWorkspaceProjectData.ts` | 项目/结果/数据集加载 + 切项目竞态守卫（BLOCK-102 P2）+ jobs 失效流 + 60s 兜底 + softRefresh + conversationForked |
| harness 索引 | `project-workspace/useWorkspaceHarnessIndex.ts` | copilot 项目范围索引 + done 结果 artifact 范围索引 |
| 右栏/工作面事件 | `project-workspace/useWorkspaceSurfaceEvents.ts` | 菜单收起 + reviewOpenFile/planSurfaceOpen/model3dOpen/agentOpenInRail + review tab 已读回写 |
| 会话种子/复位/首问 | `project-workspace/useWorkspaceConversationSeed.ts` | 自动选首条会话/preselect 消费/切项目清空（mount 不清）/welcomeLaunch 一次性派发 |
| URL/右栏动作 | `project-workspace/useWorkspaceUrlActions.ts` | 旧 `?mode=` 归一化 + 模式切换 + 结果查询同步 + 打开右栏/结果进右栏 |
| 结果打开 | `project-workspace/useWorkspaceOpenResult.ts` | 跨项目 navigate + 冷启动 status 退避重试（BLOCK-185 Race B）+ 会话归属切换（BLOCK-127 BIO-3） |
| 结果选择/统计 | `project-workspace/useWorkspaceJobSelection.ts` | activeJob 匹配（含会话归属约束）+ jobStats + liveJobsPreview + 空选自动绑定 |
| copilot 上下文 | `project-workspace/useWorkspaceCopilotContext.ts` | useSetCopilotContext 投影（数据集/任务/索引摘要） |
| 早退屏 | `project-workspace/WorkspaceEarlyStates.tsx` | 加载中 / 致命错误（含返回工作台） |
| 顶部横幅 | `project-workspace/WorkspaceBanners.tsx` | 运行时缺失横幅 / 轻提示 / 轮询瞬时错误 |
| 关闭守卫弹层 | `project-workspace/WorkspaceCloseDialogs.tsx` | 整窗关闭脏守卫弹层 + 关右栏「文件」tab 脏确认弹层 |

## 验收门禁

- `tsc --noEmit`（quality:types）0 error；改动面 ESLint 0 error（存量抑制台账按搬迁同步：`project-workspace.tsx` 5→1，新增两文件 2+1=3，总债务 5→4 收缩 1 处）。
- 前端定向测试：新增 11 个测试文件 45 tests + `project-workspace.hook-order.test.ts` 2 = 47 tests 全绿；工作区目录全量前端测试 25 文件 116 tests 全绿；`npm run test:changed` 52 文件 325 tests 全绿。
- `frontend npm run build` 生产构建 PASS。
- `gate:code-size`：`project-workspace.tsx` 619 ≤ 700 预算 → 从 `acceptance/block-92/size-exceptions.json` 移除例外并重打基线（例外 16→15）。
- `closeout` 31/31 PASS（证据 `closeout-summary.txt`）；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `skills:check` 全绿。
- 行为零变化、零新依赖、无新增 UI 台账条目（纯重构零视觉，按 UI-765 注记不入 in_progress/verified）。

## 完成语义

全部验收门禁绿且证据齐备、canonical 回写完成才可标 `completed`。G0 永久 maintained · G1 进行中（六序按令推进）。

## 进度记录

- 2026-12-17：**启动**（用户发令「下一步：HOST-REFACTOR-F2（Jev 不可用，按候选首位兜底）——project-workspace.tsx 剩余 1071 行页面壳继续拆 JSX/副作用簇」）；按副作用簇与 JSX 块抽分子模块，行为零变化。
- 2026-12-17：**完成（收口）**——`project-workspace.tsx` 1071→619 行（−452）；抽出 8 个 hook 模块 + 3 个展示组件模块；新增 11 个测试文件 45 tests；类型/lint/build/test:changed/closeout 全绿；尺寸例外移除；证据 `acceptance/host-refactor-f2-2026-12-17/`。G0 永久 maintained · G1 进行中（六序按令推进）。
