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
- **W11-02**（UI-727 键盘焦点环/UI-728 z-index token）：pending owner 偏好标准——有标准走预审闭环，无标准维持 in_progress
- **W11-03**（macOS 复跑/双架构包/进程存活/磁盘满/packaged 抓包/ACL）：需 macOS 硬件与真环境——external-blocked
- **W11-05**（B2 间距 token）：观察维持

## 清理纪律

9223 测试实例走查完成即 kill（PID 36408 已终止，无窗纪律遵守）。
