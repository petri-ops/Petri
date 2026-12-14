# W11 验证债——本机可推进部分（2026-12-09）

## 发令与范围

owner 发令「行」（明确口径：先搞完本机部分，Mac/隧道相关挂账等条件，观感等偏好标准）。

## W11-04 测试基础设施（已收口）

**审查「矛盾」实为两层设计误读**（实机探针复现，证据=w11-04-probe.txt）：
- 窗口外框 = 1280×800（UI-410 设定生效；outerWidth 实测 1300×811=外框+chrome）
- 内容 = UI-412 固定逻辑视口 1600×1000（用户裁决「窗口拖拽应该是缩放」：zoomFactor=min(w/1600,h/1000)=0.8 等比吸收，CSS 视口恒 1600）——CDP innerWidth 实测 1602×1000 即该逻辑视口
- 两层尺寸均系用户裁决、自洽在位；契约固化 test/w11-04-test-instance-viewport.test.mjs 2/2

**截图超时当前环境不可复现**：fromSurface=true 2/2 OK（2.5-3.1s）；fromSurface=false 全败（隐藏窗无合成帧——正确模式即 true）。lib.cjs screenshotPng 加固：fromSurface 显式 true + 一次自动重试 + 失败诚实降级（HK-01 豁免登记：现状设计固化+基座加固，无行为变化，红绿由探针证据承担）。

## W11-01 前半——5 项走查复核（flow 复跑，证据链延续）

| 项 | flow | 结果 | skip 腿（如实） |
|---|---|---|---|
| UI-702 | ui702-toast-history-live | **7/7 allPass** | — |
| UI-694 | ui694-settings-live | **7/7 allPass** | pdf 真渲染腿（需 pinned 快照产物） |
| UI-698 | ui698-a11y-live | **5/5 allPass** | inert 双模态（UI 态不存在，契约 4/4 覆盖） |

**观感口令落地（2026-12-10）**：owner 逐字「**702 694 698 过**」→ UI-702/694/698 三项翻 verified（机械腿复跑 allPass 同帧证据 + 观感过目，heading 同步）；UI-697/699 未提及维持 in_progress（各有 skip 腿如实标注）；UI-754/755 未提及维持 in_progress。证据债 46→43 + BLOCK-332 快照同批重锚 + 上限棘轮同步下调。
| UI-699 | ui699-cv-live | **5/5 allPass** | 结果库行 cv（结果面板 UI 态依赖，台账原注） |
| UI-697 | ui697-viewer-fallback-live | **5/5 allPass** | 机器可读 fallback-reason（属结果面，P6 裁决后不可达） |

台账五条目已加复核注记；**状态均维持 in_progress**（观感腿归人零代签；skip 腿如实标注不伪造）。
证据=acceptance/block517-walk-batch/ui70*.json + acceptance/w11/*.webp。

## 挂账登记（不阻塞、不硬做）

- **W11-01 后半**（UI-693/663/595/593/475/482/522/650/468）：需隧道环境或真实 provider——external-blocked，等条件
- **W11-02**（UI-727 键盘焦点环/UI-728 z-index token）：pending owner 偏好标准——有标准走预审闭环，无标准维持 in_progress（**2026-12-10 基线已采：机械腿实机过，见下文专节**）
- **W11-03**（macOS 复跑/双架构包/进程存活/磁盘满/packaged 抓包/ACL）：需 macOS 硬件与真环境——external-blocked
- **W11-05**（B2 间距 token）：观察维持

## 清理纪律

9223 测试实例走查完成即 kill（PID 36408 已终止，无窗纪律遵守）。

## W11-02 观感预审基线（2026-12-10 · 机械腿实机过，观感腿 pending 标准）

owner 发令「开始 W11-02 观感预审」，但偏好标准字段为未填写占位符（`<在此填入你的一句话标准>`）；按保留情况①给两维度候选标准（焦点环 4 条/层级 3 条，带现状截图与先例）询问一次，未获应答 → 按纪律⑤不启动预审闭环、不翻 verified、UI-727/728 维持 in_progress、零代签。

**本批增量 = 实机基线采证（此前两项均为「静态契约绿、dev Electron 实机未跑」的缺位腿）**：

- **UI-727 焦点环**：9223 实例真键盘 Tab（CDP Input 域）走查 8/8 停点均有可见焦点环；环风格现读三种——welcome 9 类=2px accent token 环（B4 落地面）、TitleBar=color-mix 提亮环、composer `sc-*` 按钮=UA 默认环（细橙 rgb(229,151,0)，非仓内色值）。可见性硬底线（偏好 3.8 focus-visible）全过；风格统一属观感维度待标准。
- **UI-728 层级**：SSH 连接失败真路径 error toast 实机在案——toast viewport 计算值 z=10000/position:fixed（与 B1 契约一致）、右下角完整可见无遮挡，历史面板同框层叠正确无倒挂；「Toast 最高」已固化偏好（3.3）实机成立。
- 过程：SSH 种子项目自清理（ui702 同法，DELETE 200）；9223 实例走查完成即 kill（PID 14392，无窗纪律）；dev 主栈保持在跑（owner 可按 HANDS-ON 直接过目）；探针脚本为一次性不入库（OS temp）。

证据=`w11-02-focus-stop1..8.webp` + `w11-02-toast-live.webp` + `w11-02-history-panel.webp` + `w11-02-baseline-run-win32.json`（allPass=true，含断言明细与计算值读数）。

**重开条件**：owner 给出任一维度的一句偏好标准，即对该维度走预审闭环（实机截图逐条判据 → 优化建议 → 自动改呈现面 → 复验 → 翻 verified，≤3 轮；不改功能语义）。候选标准原文已随询问呈报（焦点环：统一 token 环（荐）/全站唯一环/可见即可/强调环；层级：现状确认（荐）/确认+细则/toast 改顶部横幅）。

## W11-02 偏好预审闭环（2026-12-10 · owner 裁决「按照你的建议推进下去」采纳两推荐候选）

**标准原话留痕**（owner 2026-12-10 逐字）＝「好的 按照你的建议推进下去 偏好标准有需要补充的层面吗」→ 采纳推荐候选：UI-727＝统一 token 环（chrome 区 color-mix 提亮变体豁免）；UI-728＝现状确认（通知最高层/弹窗不压标题栏/浮层不遮 composer）。

### UI-727 两轮实机（R1 抓真 → 优化 → R2 复验 → 翻 verified）

- **R1**（`w11-02-loop-run-win32.json`，allPass=false 如实留档）：真键盘 Tab 8 停点中 composer 7 停点 UA 默认环；**抓真** stop7＝ContextBudgetBar「上下文用量」圆钮（无类名、内联样式族）。
- **优化（呈现面）**：simple-chat.css 十类分组 `:focus-visible` token 环（HK-01 契约红→绿 4/4）；ContextBudgetBar 补 `sc-context-budget-btn` 类（W9-09 冻结基线只补类不迁移）；accent 棘轮 19→20→21 两步重锚留因；impact-map 新规则 `w11-02-composer-focus-ring`。
- **R2**（`w11-02-loop2-run-win32.json`）：亮色 8/8 solid 环 UA=0（含 stop7 复验）；暗色（prefers-color-scheme 模拟＝system 档真实通道）3/3 UA=0；theme-token 21/21＋邻域前端 17/17。**UI-727 翻 verified**（台账 heading 同步）。
- **附加实测（非已批判据，留档候裁决）**：环非文本对比（对 sc-composer 卡面）亮 **2.76:1** / 暗 **2.30:1**（WCAG 1.4.11 非文本 3:1 线下）——环色未擅改，作补充层面。

### UI-728 R2 实机（判据①③成立，判据②与现状不符 → 停下报 owner）

- 判据① toast 最高（z=10000 右下完整可见，基线帧）；判据③ 不遮 composer（右下落位，基线帧）——成立。
- **判据②「弹窗不压标题栏」不符**：Ctrl+K 命令面板（overlay 4000）打开时遮罩盖标题栏——渲染（整窗含顶条变暗）＋命中（elementFromPoint→cp-overlay）双实证（`w11-02-loop2-palette-chrome.webp`）。
- 根因诊断现读（`diagnose` 探针）：标题栏根 `_columnHeader_`（HEADER，relative z=7000＋backdrop-filter）与 overlay（fixed 4000）两链各自唯一堆叠上下文，理论 7000 胜 4000、实机反输——疑不可见 columnHeader 变体或 UI-412 缩放包裹层困 z，需专项查证。修复属层级语义变更（触 UI-412 邻域），非本包最小呈现面——**按红线停，一行裁决等 owner**（接受现状改措辞即翻 verified / 立层级修复票），维持 in_progress 零代签。

### R3 硬线落地 + 全收口（2026-12-10 · owner 两裁决「行」）

owner 对收尾报告两项裁决点回「行」（2026-12-10 逐字）：①登记「焦点环 ≥3:1」硬线，亮/暗环改 token 派生；②UI-728 接受现状，偏好原文②措辞修正为「通知不压标题栏（遮罩类浮层允许盖标题栏，Spotlight 惯例）」即翻 verified，层级修复票不立。

- **UI-727 R3**：新增 `--petri-focus-ring`（custom.css 亮暗双套 color-mix(accent)，跟随 data-accent 级联；离线验算默认 teal 与现行 celadon 双达标）→ 四处规则换用 → accent 棘轮随事实调整（simple-chat 21→19、welcome 3→2、custom.css 8→10，均留因）→ 契约 FOCUS_RULE 同步（b4b5 + w11-02 10/10、theme-token 21/21）。**R3 实机**（`w11-02-loop3-run-win32.json`）：亮 3.49/3.83/3.83、暗 3.20/5.81 全点 ≥3；UA 环=0 维持（亮 8/8 暗 3/3 solid）。verified 维持（硬线条款达标）。余量=全库另有 14 文件 15 处同构纯 accent 环，按硬线在其各自表面预审时收编。
- **UI-728 翻 verified**：偏好原文（修正版）＝①通知永远最高层 ②通知不压标题栏（遮罩类浮层允许盖标题栏，Spotlight 惯例）③浮层不遮 composer。判据①③实机帧+计算值、②=通知(10000)>chrome(7000) 契约+实机；「7000 实机输 4000」根因悬念如实留档（翻 verified ≠ 已解，改遮罩行为须先查证立票）。
- 探针断言缺陷如实登记：R3 `tokenMatchesRing` 断言拿解析值比声明原文（永不匹配），派生 token 生效由逐位吻合数学证明（亮 (97,137,141)=accent88/black12、暗 (188,212,214)=accent60/white40）。
- 证据债 47→46（UI-728 出 live-missing）+ BLOCK-332 快照同批重锚 + 上限棘轮同步下调；code-size 三文件 grow 留因（custom.css/RouteErrorBoundary/simple-chat.css）；9223 用毕即 kill（PID 34492）。

**W11-02 全项收口：UI-727 verified · UI-728 verified。**

### 探针量测缺陷如实登记（非产品 fail）

R2 中 chip 停点 `focus_moved`（module 哈希类选择器 focus 不驻留）与 budget 圆钮 `no opaque bg`（祖先链走查 14 层无不透明底到顶）两处读数弃用；代表读数取 sc-access-btn（两主题底=sc-composer 同类名可比）。探针脚本均为一次性不入库（OS temp）。

**过程**：9223 实例用毕即 kill（PID 12192，无窗纪律）；零 prefs 写入、零项目数据变更（本轮无种子）。证据面=`acceptance/w11/w11-02-loop*`（16 帧+2 run JSON）。
