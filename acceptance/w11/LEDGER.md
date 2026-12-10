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
| UI-699 | ui699-cv-live | **5/5 allPass** | 结果库行 cv（结果面板 UI 态依赖，台账原注） |
| UI-697 | ui697-viewer-fallback-live | **5/5 allPass** | 机器可读 fallback-reason（属结果面，P6 裁决后不可达） |

台账五条目已加复核注记；**状态均维持 in_progress**（观感腿归人零代签；skip 腿如实标注不伪造）。
证据=acceptance/block517-walk-batch/ui70*.json + acceptance/w11/*.png。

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

证据=`w11-02-focus-stop1..8.png` + `w11-02-toast-live.png` + `w11-02-history-panel.png` + `w11-02-baseline-run-win32.json`（allPass=true，含断言明细与计算值读数）。

**重开条件**：owner 给出任一维度的一句偏好标准，即对该维度走预审闭环（实机截图逐条判据 → 优化建议 → 自动改呈现面 → 复验 → 翻 verified，≤3 轮；不改功能语义）。候选标准原文已随询问呈报（焦点环：统一 token 环（荐）/全站唯一环/可见即可/强调环；层级：现状确认（荐）/确认+细则/toast 改顶部横幅）。
