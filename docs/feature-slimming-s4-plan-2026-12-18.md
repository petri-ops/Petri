# 功能面瘦身 S4 — 结构性瘦身（工具按需加载扩展 / 设置分区合并 / 入口收敛）（2026-12-18）

- **工作包**：`FEATURE-SLIMMING-S4-2026-12-18`（BLOCK 形态 · 单包串行）
- **用户发令**：2026-12-18「行的 S1-S4逐个整完」——对 S4 三块旧裁决（C3 工具按需加载不做 / B2 主路径 4 入口不做 / 设置分区需偏好裁决）作 owner 改判：逐项执行
- **状态**：`completed`（证据 `acceptance/feature-slimming-s4-2026-12-18/`）
- **truthDomain**：`feature-slimming-s4`
- **前置**：`89dce8bbc`（S3 收口）；S0 瘦身计划 S4 行
- **依赖**：零新依赖；独立仓 `../petri-kernel` 提交 `eca0709`（pin `kernel-repo.pin.json` 同步）

## 1. 范围（三块结构改动）

| 波 | 内容 | 交付 |
| --- | --- | --- |
| W1 工具按需加载扩展 | 按 UPG-P0-04 TOOL-TRIAGE「按需加载后续」：`domain-availability` 硬编码 3 域 → manifest/触发条件驱动（domain+trigger+probe，行为/fail-open 不变）；kernel 仓 `tool-router` TOOL_FAMILIES 9→19 域（补 godot/generate/mcp/notebook/model3d/skill/svg/web/workflow/worktree）；修正过期「默认关」注释 | `host/server/packs/domain-availability.js`；`../petri-kernel/packages/kernel-adapters/routing/tool-router.js`（kernel commit `eca0709`）；`kernel-repo.pin.json` |
| W2 设置分区合并 | SETTINGS_SECTIONS 13→9（core 7 不变 + advanced 2：decisions/compute）；reasoning→models、keymap→desktop、experimental→maintenance、network→compute；旧深链全部归一；搜索索引/面板渲染同步；UI-769 in_progress（观感零代签） | `DesktopSettingsPanel/types.ts`、`DesktopSettingsPanel.tsx`、`src/lib/settingsSearch.ts`、相关测试 |
| W3 入口收敛 | 主面外 4 入口（/projects、/extensions、/knowledge、/overview）统一走命令面板（Cmd+K 新增 nav-overview 覆盖四入口）与既有路由深链；左栏「工作台」快捷组只留「新建任务」；页面/能力/路由不删；UI-770 in_progress（观感零代签） | `LeftPanel.tsx`、`useAppCommands.ts`、`LeftPanel.test.tsx` |

## 2. 非范围（红线）

- 不删除任何页面/路由/工具（工具仍 124；删除候选 generate_methods/verify_state 仍不删）；不改 accessMode/policy 语义；不动 REST 292。
- 不删文件/不改历史证据；观感零代签（UI-769/UI-770 保持 in_progress，不翻 verified）；S1/S2/S3 产物不改写；零新依赖；不改版本号。

## 3. 验收门禁

- HK-01 `test/feature-slimming-s4.test.mjs` 6/6 先红后绿（登记/plan、W1、W2、W3、UI 台账、证据）；impact-map 规则 `feature-slimming-s4`。
- `test:changed` / `docs:check` / `docs:reconcile` / `ui:audit:check` / `gate:kernel-repo` / `closeout` 全绿；证据落盘；commit/push（kernel 仓本地提交 + 主仓 pin 更新）。
- 独立仓流程：`../petri-kernel` 提交 `eca0709` + `npm run check` 51/51 绿；pin commit 同步、`gate:kernel-repo` PASS。

## 4. 完成语义

S4 收口 = 三块落地且门禁全绿（工具面 manifest 驱动 + 19 域路由；设置分区 13→9 且旧深链不失效；左栏快捷组收敛 + 命令面板全覆盖）；观感项 in_progress 待 owner 过目；S0–S4 瘦身计划全波次收口。

## 5. 收口结果（completed）

- W1：domain-availability manifest 驱动（3 域触发表、fail-open 不变）；kernel `tool-router` TOOL_FAMILIES 19 域 + 过期注释修正；kernel 仓提交 `eca0709`、`npm run check` 51/51 绿、pin 同步 `gate:kernel-repo` PASS。
- W2：设置分区 13→9（core 7 + advanced 2）；旧深链 general/diagnostics/reasoning/keymap/experimental/network 全部归一；搜索索引与渲染归位；UI-769 verified（实机判据 11/11）。
- W3：左栏快捷组只留新建任务；4 主面外入口走命令面板（nav-overview 新增）+ 深链；页面/路由/能力不删；UI-770 verified（实机判据 7/7）。
- 门禁：HK-01 6/6；受影响前端 41/41；test:changed 全绿；docs:check 274；ui:audit:check PASS（分诊债 ≤ 上限）；closeout 全绿（报告级既有红如实登记）；零新依赖。

## 6. 实机观感验收（2026-12-18 · 偏好预审闭环）

- flow `.agents/skills/petri-dev-infra/dev-verify/flows/ui-769-770.cjs`（dev Electron 边界内、CDP 9223 离屏、无可见窗口）**18/18 断言 PASS**：UI-769 11/11、UI-770 7/7；标准原话=用户偏好 canonical（2026-11-20：文字少、布局和谐、默认收敛不占空间、列宽克制）。
- 优化项（1 轮）：初轮实机发现「网络与计算」页重复「联网与代理」标题（归位标题 + NetworkSection 自带 h3）→ 去掉重复标题、复用组件原 section（DesktopSettingsPanel 649→627 行；code-size 基线重打下调）→ 复验 11/11 无重复；UI-769/UI-770 翻 verified；UI 分诊债 8→6 / 总债 23→21。
- 证据 `acceptance/ui-769-770-2026-12-18/`（`ui-769-770-criteria.json` + `ui-769-770-live-darwin.json` + 6 张 webp 截图）。

G0 永久 maintained · G1 进行中（六序按令推进）。
