# FEATURE-SLIMMING-S4-2026-12-18 收口报告 — 结构性瘦身（W1/W2/W3）

- 基线：`89dce8bbc`（S3 收口）；用户发令「行的 S1-S4逐个整完」（改判 S4 旧裁决）
- 形态：BLOCK 单包串行；证据 `acceptance/feature-slimming-s4-2026-12-18/`

## 1. W1 工具按需加载扩展

- `host/server/packs/domain-availability.js`：3 域硬编码 → `DOMAIN_AVAILABILITY_MANIFEST`（domain + trigger + probe）驱动；导出形状与 fail-open/TTL/`PETRI_TOOL_DEFS_FULL` 语义不变；域集合仍为 model3d / godot / generate。
- 独立仓 `../petri-kernel`：`packages/kernel-adapters/routing/tool-router.js` TOOL_FAMILIES 9→19 域（补 godot/generate/mcp/notebook/model3d/skill/svg/web/workflow/worktree），并修正过期「默认关」注释；kernel 仓 `npm run check` 51/51 绿，本地提交 `eca0709`；主仓 `kernel-repo.pin.json` commit 同步，`gate:kernel-repo` PASS。
- 工具契约 124 未增未删；删除候选（generate_methods / verify_state）仍不删。

## 2. W2 设置分区合并

- `SETTINGS_SECTIONS` 13→9：core 7（models/speech/appearance/desktop/usage/maintenance/about）不变 + advanced 2（decisions/compute）；compute 更名「网络与计算」。
- 合并：reasoning→models、keymap→desktop、experimental→maintenance、network→compute；`normalizeInitialSection` 旧深链全部归一（旧链接不失效）；`DesktopSettingsPanel.tsx` 组件归位；`settingsSearch.ts` 索引与关键词同步。
- 测试：`SettingsNav.test.tsx` / `settingsSearch.test.ts` 更新；受影响前端 41/41 绿；UI-769 in_progress（观感零代签）。

## 3. W3 入口收敛

- 左栏「工作台」快捷组移除 overview/extensions/knowledge 三项（只留「新建任务」）；`useAppCommands.ts` 新增 `nav-overview`，命令面板覆盖 /overview、/projects、/knowledge、/extensions 四入口；路由/页面/能力不删。
- 测试：`LeftPanel.test.tsx` 同步收敛断言；UI-770 in_progress（观感零代签）。

## 4. 边界与门禁

- 红线守住：工具 124 不删、REST 292 未碰、S1–S3 产物不改写、零新依赖、零外部动作；观感按偏好预审闭环实机判据验收（UI-769/UI-770 verified）。
- 门禁：HK-01 `test/feature-slimming-s4.test.mjs` 6/6（红 0/6 → 绿 6/6）；`test:changed` / `docs:check` / `docs:reconcile` / `ui:audit:check` / `gate:kernel-repo` / `closeout` 结果见 targeted-tests.txt / closeout-summary.txt。

## 5. 实机观感验收（2026-12-18 · 偏好预审闭环）

- flow `.agents/skills/petri-dev-infra/dev-verify/flows/ui-769-770.cjs`（dev Electron 边界内、CDP 9223 离屏、无可见窗口）**18/18 断言 PASS**：UI-769 11/11、UI-770 7/7；标准原话=用户偏好 canonical（2026-11-20：文字少、布局和谐、默认收敛不占空间、列宽克制）。
- 优化项（1 轮）：初轮实机发现「网络与计算」页重复「联网与代理」标题（归位标题 + NetworkSection 自带 h3）→ 去掉重复标题、复用组件原 section（DesktopSettingsPanel 649→627 行；code-size 基线重打下调）→ 复验 11/11 无重复；UI-769/UI-770 翻 verified；UI 分诊债 8→6 / 总债 23→21。
- 证据 `acceptance/ui-769-770-2026-12-18/`（`ui-769-770-criteria.json` + `ui-769-770-live-darwin.json` + 6 张 webp 截图）。

G0 永久 maintained · G1 进行中（六序按令推进）。
