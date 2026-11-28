---
capability: BLOCK-521
status: active
kind: work-package
canonical: true
truthDomain: block521-ui-visual-polish
entrypoint: docs/README.md
registeredAt: 2026-11-28
owner: main-agent
phase: P0-LAUNCH
---

# BLOCK-521 · UI 门禁回归修复与视觉质感优化（plan）

> 立项来源：主人裁决「对软件 UI 进行评估，确定视觉效果是否有优化的地方」→「再次精准核对后再落地方案」→「把落地方案落地，立个 block 保存到文档中，后面会换 agent 开发」（2026-11-28）。
> 性质：**planned 工作包**（纯规划落档，零产品代码改动；待主人发令或交棒下一位 Agent 按单工作包串行纪律启动 `planned → active`）。
> 阶段纪律：G0 永久 `maintained` · G1 进行中（六序按令推进）；观感零代签，不外推 packaged / Provider / GA。

---

## §1 开工前核码基线（2026-11-28 现读实测真值）

> 注：先纠偏此前复查中的过时截图误判，以当前 `HEAD`（`5b641feb9`）与 `2026-11-25`–`11-28` 实测为准，**避免重复改造已完成能力**：
> - **水印系统已落地新版本**：`GlobalWatermarkAI.tsx` + `WatermarkControl.tsx` + `watermarkPrefs.ts` 已实现 6 套内置水墨图样（`mountain`/`bamboo`/`plum`/`koi`/`pine`/`lotus`）+ 自定义图片上传/路径 + 浅底转透明 + 0–30% 透明度滑杆（`acceptance/settings-speech-section/speech-section.png` 2026-11-25 实拍已印证，非旧版圆圈线稿）。
> - **设置页测试条重叠已不存在**：2026-11-25 实拍中顶部测试横幅与返回栏分离，旧 `ui-704`（11-17）重叠属历史已过时图。

当前代码与门禁实测暴露出的**真实待修问题**如下：

| # | 问题域 | 现读真值（2026-11-28） | 影响面 / 根因文件 |
|---|---|---|---|
| 1 | `theme-token-contract.test.ts` **FAIL（18/19）** | `components/workspace-panels/OrchestrationGraph.tsx` 内联颜色字面量 **12 > 棘轮上限 8** | `0ce698282` 新增五态 `STATUS_COLOR` 映射时携带 `#xxxxxx` fallback，触犯 BLOCK-413 L-67 棘轮；且组件 `legend` 仍仅列 3 态（运行中/完成/失败），缺 `needs-user`/`queued` |
| 2 | `npm run gate:ui-layout` **FAIL（703 → 705）** | 全仓容器规则 `>3` 处热点由 `703` 升至 `705` | `5ddbaec75` 新增 `WorkbenchOverviewSurface.module.css`（`.root` 6 / `.section` 5 / `.sectionHead` 5）带入 +3 热点；另 `gate:css-modules` 报 `watermark.css` 已删但白名单（13→12）未收缩 WARN |
| 3 | 总览页悬浮窗遮挡 + 同图双份渲染 | 右下角 `ToolActivityDock` 出现子任务时默认 `expanded=true`（`position: fixed; right: 16px; bottom: 60px; width: min(520px, ...)`），在右栏打开「项目总览」时直接压住「执行轨迹」正文，且与 `WorkbenchOverviewSurface` 同屏画两张编排图 | `SimpleChat.tsx:1695`、`ToolActivityDock.tsx:182-208`、`ToolActivityDock.module.css:3-17` |
| 4 | 编排图弹性高度断裂与窄栏裁剪 | `WorkbenchOverviewSurface.module.css` `.graphWrap` 为弹性区，但 `OrchestrationGraph.module.css:3` 写死 `height: 260px`，放大窗口/独立页 `/overview` 时下方留白；`ReactFlow` 的 `fitView` 无 padding、`layerWidth=260` 易在窄右栏贴边 | `OrchestrationGraph.module.css:1-8`、`OrchestrationGraph.tsx:83-138` |
| 5 | 暗色自定义水印反色失真 | `watermark-ai.css:22-25` 在 `[data-theme='dark']` 下对 `.petri-watermark-global` 无条件 `filter: invert(1)`，用户上传彩色自定义图片时会被反相 | `frontend/src/styles/watermark-ai.css:18-25` |
| 6 | 设置页外围框线与新控件内联样式 | `.petri-settings-content` 全局外框让少字段分区显空；`WatermarkControl.tsx`（`borderRadius: 6`、`var(--petri-border)`）与 `AppearanceSection.tsx` 存在内联样式，未统一走 `--petri-border-input` / 控件类 | `settings-redesign.module.css:265-284`、`WatermarkControl.tsx:42-49`、`AppearanceSection.tsx:51-54` |
| 7 | 长期视觉预算与最新截图缺口 | `var(--petri-accent)` 现扫 ~271 处（宪章上限 ≤130，`targetMet: false`）；`focus-visible` 存量缺口 11 文件 / 14 处；`ui:scorecard` 综合 4.0（目标 4.4）；11-25 之后多项 UI 缺最新 9223 实机截图 | `design-charter.md`、`ui-design-a11y.mjs`、`ui-productization-audit.md` |

---

## §2 分波落地方案（单工作包串行，逐波推进）

### 波次 W1 · P0 门禁修绿 + 总览遮挡与水印暗色收口（体量 S–M，零新依赖，优先启动）

1. **修绿 `theme-token-contract.test.ts`（18/19 → 19/19）**：
   - 修改 [OrchestrationGraph.tsx](file:///Users/zhangdiandian/Documents/1.WorkDir/Petri/frontend/src/components/workspace-panels/OrchestrationGraph.tsx)：移除 `STATUS_COLOR`、节点 `style`、`Edge` 与 `legend` 中多余的 `#xxxxxx` 内联 fallback（`--petri-info`、`--petri-status-success`、`--petri-danger`、`--petri-warning`、`--petri-text-muted`、`--petri-bg`、`--petri-text`、`--petri-border` 均已在 `custom.css` 定义），将内联颜色字面量降至棘轮 `≤ 8`（目标 `0`）。
   - 同步完善 `legend`：补齐五态可见图例（「运行中 / 已验收 / 待确认 / 排队中 / 阻塞·失败」或按 `STATUS_COLOR` 一一对应），消除「图有五态、图例只写三态」的不一致。
2. **修绿 `gate:ui-layout`（705 → ≤ 703）与 `gate:css-modules` WARN**：
   - 按 `$petri-css-theme` §5 精简 [WorkbenchOverviewSurface.module.css](file:///Users/zhangdiandian/Documents/1.WorkDir/Petri/frontend/src/components/work-surface/WorkbenchOverviewSurface.module.css) 的容器属性（剥离冗余容器属性或下沉内容样式，不追加覆盖规则）；若仍需补齐收敛空间，从既有热点中按同口径安全去重至 `≤ 703`（不放宽 `CONTAINER_HOTSPOT_BASELINE`）。
   - 运行 `node scripts/css-modules-ratchet.mjs --write` 收缩已移除的 `watermark.css` 陈旧白名单（13 → 12）。
3. **消除 `ToolActivityDock` 遮挡与 `OrchestrationGraph` 弹性高度断裂**：
   - 在右栏「项目总览」激活或 `/overview` 独立路由时，`ToolActivityDock`（[ToolActivityDock.tsx](file:///Users/zhangdiandian/Documents/1.WorkDir/Petri/frontend/src/components/copilot/ToolActivityDock.tsx)）仅因 `subAgentTasks.length > 0` 触发时保持折叠图标态（不自动弹出 `position: fixed` 浮卡遮挡总览轨迹与重复渲染编排图）；仅在存在真实 `agentBackgroundProcess` 后台进程日志或用户手动点击展开时弹浮层。
   - 修改 [OrchestrationGraph.module.css](file:///Users/zhangdiandian/Documents/1.WorkDir/Petri/frontend/src/components/workspace-panels/OrchestrationGraph.module.css)：改固定 `height: 260px` 为在宿主弹性容器内自适应（如 `height: 100%; min-height: 220px`，并保留独立嵌入时的可用最小高度，按 `$petri-css-theme` §6 完整高度链路核对）；给 `<ReactFlow>` 补 `fitViewOptions={{ padding: 0.16 }}` 并验证窄右栏与 `/overview` 宽屏均无裁剪。
4. **修复暗色自定义水印反色与控件边框语义**：
   - 修改 [watermark-ai.css](file:///Users/zhangdiandian/Documents/1.WorkDir/Petri/frontend/src/styles/watermark-ai.css)：仅对内置水墨模式（`[data-theme='dark']:not([data-watermark-mode='custom'])` 或显式 `builtin:*`）启用 `filter: invert(1)`，避免用户自定义彩色图在暗色下反色失真。
   - 收敛 [WatermarkControl.tsx](file:///Users/zhangdiandian/Documents/1.WorkDir/Petri/frontend/src/components/desktop/DesktopSettingsPanel/sections/WatermarkControl.tsx) 与 [AppearanceSection.tsx](file:///Users/zhangdiandian/Documents/1.WorkDir/Petri/frontend/src/components/desktop/DesktopSettingsPanel/sections/AppearanceSection.tsx) 的控件边框至 `--petri-border-input`（走 CSS module 类而非散落内联边框）。
5. **9223 隔离栈实机验证与最新截图取证**：
   - 在 9223 隔离栈复拍当前真实画面：欢迎页（亮/暗）、设置页外观与水印（亮/暗 + 自定义）、`/overview` 与右栏「项目总览」（含演示/多子任务场景下 `ToolActivityDock` 不压正文、`getBoundingClientRect()` 四块几何 G1–G4 断言全绿），证据落 `acceptance/block521-ui-visual-polish/`，跑完即 kill 9223。

### 波次 W2 · P1 构图质感与静态预算收敛（体量 M，W1 收口后按令推进）

1. **设置页与欢迎页构图精修（先出对比预审，不动 IA 骨架）**：
   - 评估取消 `.petri-settings-content` 整页外围边框或改轻量分组底色，收紧少字段分区（「外观」「语音」）视觉节奏；强化欢迎页主区与快捷行动层的视觉重心（对照 `acceptance/visual-refresh-2026-11-25/VISUAL-DIRECTION-2026-11-25.md`）。
2. **强调色稀缺化与 a11y 收尾**：
   - 清理次级交互与装饰面中的 `var(--petri-accent)`（重点：`project-workspace.module.css`、`simple-chat.css`、`desktop.css`），向宪章目标 `≤ 130` 推进并同步下调 `theme-token-contract.test.ts` 棘轮。
   - 补齐 `gate:ui-a11y` 剩余 11 文件 / 14 处 `focus-visible` 缺口与浏览器原生面细节（`caret-color` / `tabular-nums`）。
   - 若涉及布局/观感取舍（如设置页去外框），按观感偏好预审闭环留痕，**无偏好裁决绝不代签 `verified`**。

---

## §3 非范围（exclusions）与红线

- **不重复造已完成功能**：不推翻当前六图样水印系统（UI-725）、不重开已收口的 `C-53` 八期结构、不替换 `SimpleChat`。
- **绝对不碰**：工作区内既有未跟踪 WIP（如 `docs/settings-ia-channels-section-plan.md`、`petri-informal-paper.md`、logo 概念文件等 23 项）与 owner 当前预览/dev 进程；不改 `build/afterPack*` 与凭据段。
- **纪律红线**：HK-01 红绿先行（先复现 `theme-token-contract` / `gate:ui-layout` / `ToolActivityDock` 重叠测试红，再修绿）；**零新依赖**；禁止放宽任何棘轮阈值；观感签字归主人，Agent 零代签；不触碰 G1+（Provider 矩阵 / 公证 / GA）。

---

## §4 验收门禁清单（收口逐项对账）

| 类别 | 门禁 / 断言 | 预期终态 |
|---|---|---|
| 契约测试（HK-01） | `OrchestrationGraph` 内联色 + 五态图例 / `ToolActivityDock` 总览激活不遮挡 / `watermark-ai` 暗色 `custom` 不 `invert(1)` | 红 → 绿（含前端组件/CSS 契约单测） |
| 主题与布局门禁 | `npx vitest run src/styles/theme-token-contract.test.ts`、`npm run gate:ui-layout`、`npm run gate:css-modules`、`npm run gate:ui-visual`、`npm run gate:ui-a11y`、`npm run gate:ui-breakpoints` | 全部 PASS（0 fail / 0 warn） |
| 类型与质量 | `npm run quality:types`、`npm run quality:lint`（涉及 `.ts/.tsx` 必加 `--no-cache`）、`npm run closeout` | 绿（既有存量红如 P6 须核对归属、不得新增） |
| 实机与几何 | 9223 离屏实机 flow（欢迎页 / 设置外观水印 / `/overview` + 右栏总览）：`getBoundingClientRect()` G1–G4 零重叠零溢出 + PNG 截图裁剪过目 | allPass + 截图存 `acceptance/block521-ui-visual-polish/` |
| 文档与台账 | `docs/ui-productization-audit.md` 同步实机记录（观感保持 `in_progress` 待过目）、`npm run docs:check`、`npm run ui:audit:check` | PASS |

---

## §5 下一任 Agent 接手启动指引

> 接手本包时，按 `$petri-project-governance` 立项检查单执行：

1. **恢复上下文**：先读 [docs/AUDIT-LOG.md](file:///Users/zhangdiandian/Documents/1.WorkDir/Petri/docs/AUDIT-LOG.md) → 跑 `npm run state` → 核对 `BLOCK-520` 槽位状态（若 `BLOCK-520` 仍为 `active`，启动前先确认其收口或取得主人并行/切换口令），再将本文件与 `DOC-REGISTRY.json` 的 `BLOCK-521` 由 `planned` 翻为 `active`（`phase: P0-LAUNCH`）并登记 `AUDIT-LOG.md`。
2. **建议优先只开 W1**（S–M 体量，一次会话可干净收口）；W1 收口提交并出最新实机截图给主人过目后，再按主人指令决定是否接续 W2。
3. **可直接使用的接手提示词**：

```text
你是 Petri Desktop 执行 Agent。用户发令「开始 BLOCK-521 W1」。先读 docs/AUDIT-LOG.md 头部、docs/block521-ui-visual-polish-plan.md 全文与 git status（严禁触碰无关 WIP），核对串行槽位后将 BLOCK-521 翻 active 并登记启动。按 plan §2 W1 推进：HK-01 红绿先行，修绿 theme-token-contract（OrchestrationGraph）与 gate:ui-layout（WorkbenchOverviewSurface）/ gate:css-modules，解决 ToolActivityDock 压住总览轨迹及高度弹性链路问题，修复暗色自定义水印反色与边框语义，跑 9223 隔离实机补拍最新截图与四块几何验证，通过 closeout + eslint --no-cache + docs:check 后回写台账（观感零代签）并提交本地（push 等口令）。
```
