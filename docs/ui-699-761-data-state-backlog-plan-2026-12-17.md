# UI-699-761-DATA-STATE-BACKLOG：UI-699 / UI-761 数据态补证（2026-12-17）

- **工作包**：`UI-699-761-DATA-STATE-BACKLOG-2026-12-17`（BLOCK；承接 RULING-ABC-DECISION-2026-12-17 两条 unavailable 保留项）
- **用户发令**：2026-12-17「开始 UI-699-761-DATA-STATE-BACKLOG」
- **状态**：`completed`（2026-12-17 收口；UI-699 会话行长列表实机判据 pass、UI-761 打包态实机判据 pass，两条翻 verified）
- **truthDomain**：`ui-699-761-data-state-backlog`
- **依据**：`acceptance/ruling-abc-decision-2026-12-17/REPORT.md`（两条保留原因）；`docs/ui-productization-audit.md` UI-699 / UI-761 段；A1（失败/降级给真实原因+下一步）与 B1（文字少、默认收敛、列宽克制、少线条）标准
- **范围**：为 UI-699（会话/结果库长列表 content-visibility）与 UI-761（更新说明 releaseNotes 前 3 要点 / 已验证旧包回滚按钮）补实机证据，能过则翻 verified，不能过如实保留
- **非范围**：不改功能语义/交互契约；不伪造 DOM 或数据态；零新依赖；不触碰三独立仓；不外推 G1+；不动他包面；新裁决点停下报用户
- **环境纪律**：无窗口栈（`host/server` :3001 + vite :3000）+ `bash scripts/start-test-instance.sh` 离屏测试实例（CDP 9223）；UI-761 打包态离屏实例（`dist/mac-arm64/Petri.app`，隔离 userData/dataDir，独立 CDP 端口）；禁 `PETRI_TEST_ONSCREEN`；跑完立即 kill；临时数据取证后恢复
- **证据**：`acceptance/ui-699-761-data-state-backlog-2026-12-17/`（flow 结果 JSON + WebP 截图 + REPORT.md）
- **验收门禁**：HK-01 红绿先行（契约测试先红后绿）；`npm run verify -- ui-699-761-data-state` 断言全过或如实 unavailable；定向测试 + `docs:check` + `ui:audit:check` + `closeout` 全绿；六件套回写；commit/push
- **完成语义**：两条逐条有判据+证据+处置；无证据不翻 verified。G0 永久 maintained · G1 进行中（六序按令推进）。

## 进度记录
- 2026-12-17：**启动**（用户发令）；串行槽位空闲（RULING-ABC-DECISION 已提交 `2de31957f`）。
- 2026-12-17：**完成（收口）**——离屏 CDP 9223/9224 flow 2/2 断言；UI-699 会话行长列表（19 行 cv auto 19/19 + rAF 滚动实测 + 截图）翻 verified（结果库行组件自 UI-657 无页面挂载，如实记录）；UI-761 打包态（真实 updater 链路 + 本地 https feed 0.0.8 + 真实旧包历史 0.0.6，更新说明前 3 条 + 回滚按钮）翻 verified；HK-01 4/4、closeout 全绿；证据 `acceptance/ui-699-761-data-state-backlog-2026-12-17/`。G0 永久 maintained · G1 进行中（六序按令推进）。
