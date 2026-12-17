# UI-OBSERVATION-BATCH-2026-12-17 收口报告

- **工作包**：`UI-OBSERVATION-BATCH-2026-12-17`（BLOCK；用户发令「开工这次搞定」）
- **结论**：`completed`（16 条逐条完成判据+证据+处置：4 条翻 verified，12 条保留并出一次性裁决材料）
- **纪律**：观感零代签；仅对有偏好标准原话/已定稿通用标准且实机判据 pass 的条目翻 verified。

## 实机证据

- 离屏 CDP 9223 dev-verify flow：`.agents/skills/petri-dev-infra/dev-verify/flows/ui-observation-batch.cjs`；`npm run verify -- ui-observation-batch` 最终退出码 0、17/17 断言通过。
- 结构化结果：`acceptance/ui-observation-batch-2026-12-17/ui-observation-results-darwin.json`（summary: pass 4 / fail 0 / unavailable 12）；runner `ui-observation-batch-live-darwin.json`；WebP 截图同目录（按 `gate:asset-weight` 先例由 cwebp 压缩，flow 内同步转换，PNG 不入库）。
- 测试实例用 `--no-sandbox --disable-gpu` 起在当前 OS 沙箱限制下（主窗 Electron 因 GPU/沙箱初始化崩溃），未设置 `PETRI_TEST_ONSCREEN`，未导航/触碰 owner 主窗。

## 逐条处置

| 状态 | 条目 | 判据/证据 |
| --- | --- | --- |
| verified | UI-738 | 搜索框/返回按钮 computed `borderTopWidth=0px`、拖拽把手 `cursor=ew-resize` 宽 8px；截图 `ui-738-settings.webp`。根因=后段通用 `input[type='search']` 特异性高于模块 `border:0`，已改为 `:not([data-testid='settings-search-input'])` 排除。 |
| verified | UI-759 | 任务级成本账本在场、布局克制无溢出；`ui-759-usage.webp`。 |
| verified | UI-747 | SSH 面板展开与新建任务预选在场；`ui-747-projects-ssh.webp`、`ui-747-welcome-preselect.webp`。 |
| verified | UI-763 | 运行时与自进化控制面在场；`ui-763-about-runtime.webp`。 |
| 保留（unavailable） | UI-697/699/726/734/740/741/742/746/757/758/760/761 | 缺特定 UI 态/数据态（binary 降级产物、长列表行、浮卡悬浮、工具菜单打开、最大化窗口、空/载/错态、项目作用域摘要、provenance 态、releaseNotes/回滚态）或纯诊断面无呈现；判据与截图/原因逐条见结果 JSON。 |

## 一次性裁决材料

- `acceptance/ui-observation-batch-2026-12-17/RULING-MATERIAL.md` 把 12 条归为 3 个维度，每维给 3 个候选偏好标准（含仓库先例/证据），推荐 A1（失败/降级给真实原因+下一步）、B1（沿用文字少/收敛/少线条通则）、C1（红绿灯正常可见/最大化隐藏 + 开关勾选即生效）。
- 未批前这 12 条维持 `in_progress`/`deferred`，不代签、不改状态。

## 验证

- `ui:audit:check` PASS；`docs:check` PASS（259 docs）；`test/test-affected` 22/22；closeout 31/31（见 `closeout-summary.txt`）。
- 前端受影响面 `SettingsToolbar.test.tsx` 3/3、`theme-token-contract.test.ts` 21/21；CSS 改动仅去描边与排除选择器，零功能/路由/交互变化。

## 诚实边界

- `verified` 的 4 条是 **dev Electron 边界内 verified**（有实机截图+断言），不外推 packaged/Provider/GA。
- 12 条 unavailable 不是失败，是判据所需状态未在场；未补拍、未伪造。
- 主窗 Electron 在当前沙箱不可用，证据全由独立离屏测试实例采集；不把环境限制写成产品缺陷。
- 零新依赖，未触碰三独立仓与冻结 schema。
- G0 永久 maintained · G1 进行中（六序按令推进）。
