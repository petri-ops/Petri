# UI-699-761-DATA-STATE-BACKLOG-2026-12-17 收口报告

- **工作包**：`UI-699-761-DATA-STATE-BACKLOG-2026-12-17`（承接 RULING-ABC-DECISION-2026-12-17 两条 unavailable 保留项）
- **用户发令**：2026-12-17「开始 UI-699-761-DATA-STATE-BACKLOG」
- **结论**：`completed`（UI-699 会话行长列表实机判据 pass；UI-761 打包态实机判据 pass；两条翻 verified）

## 判据与证据

| 条目 | 状态 | 实机判据 | 证据 |
| --- | --- | --- | --- |
| UI-699 | verified | 真实项目会话长列表 19 行；会话行 `content-visibility:auto` computed 19/19；滚动实测 rAF 120.1fps / 8 样本 / 最大帧 9.3ms / DOM 节点 1455；行无横向溢出 | `ui-699-conv-long-list.webp` |
| UI-761 | verified | 打包态真实 updater 链路（0.0.7 + `PETRI_UPDATE_FEED_URL` 本地 https feed 0.0.8）；更新说明仅前 3 条要点（第 4 条不展示）；`下载 v0.0.8` 与 `回滚到 v0.0.6` 按钮在场 | `ui-761-release-notes-rollback.webp` |

## 取证路径

- **UI-699（dev 离屏 CDP 9223）**：无窗口栈（后端 :3001 + vite :3000）+ 离屏测试实例；demo 项目树展开渲染真实会话（原 8 条 + 真实会话 API 创建 15 条临时会话 → 23 active / UI 19 行，取证后 15 条已 DELETE 恢复原状）。结果库行 `resultsLibraryItem` 实机计数 0：组件 `ResultsLibrary` 自 UI-657（`b5a72c455`）迁出 CenterPanel 后无页面挂载（仅测试引用），实机 DOM 不可达，不伪造 DOM 注入，如实记录。
- **UI-761（打包态离屏 CDP 9224）**：`dist/mac-arm64/Petri.app`（0.0.7）隔离 userData/dataDir 离屏启动（`PETRI_TEST_INSTANCE=1` + 受信来源白名单）；真实 updater 链路 `createMacOssUpdater` 经 `PETRI_UPDATE_FEED_URL` 测试覆盖入口读取本地 https feed（0.0.8 + releaseNotes 4 条 + 自签证书 `--ignore-certificate-errors`）；旧包历史由真实 `recordVerifiedDownload` 写入（0.0.6 已验证旧包）。未点击下载/回滚（避免打开 dmg 副作用）；取证后临时历史/旧包文件与实例均已清理。
- flow：`.agents/skills/petri-dev-infra/dev-verify/flows/ui-699-761-data-state.cjs`，`npm run verify -- ui-699-761-data-state` 退出码 0、2/2 断言；结构化结果 `ui-699-761-data-state-results-darwin.json` + `ui-699-761-data-state-live-darwin.json`。

## 验证

- HK-01：`test/ui-699-761-data-state-backlog.test.mjs` 先红（flow/证据缺失）→ 后绿 4/4。
- `ui:audit:check` / `docs:check` PASS；定向测试；`closeout` 全绿（见 `closeout-summary.txt`）。

## 诚实边界

- UI-699 的 `verified` 覆盖会话行长列表 cv（dev Electron 离屏实机）；结果库行组件无页面挂载面（UI-657 架构既成事实），未伪造挂载。
- UI-761 的 `verified` 是打包态边界内（真实打包产物 + 真实 updater 链路 + 测试 feed/旧包数据态）；不外推发布/GA。
- 零新依赖；未改产品功能/路由/IPC 契约；未触碰三独立仓。
- G0 永久 maintained · G1 进行中（六序按令推进）。
