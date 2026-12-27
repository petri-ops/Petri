---
capability: milestone-2-browser-security
status: completed
goal: 实现内置浏览器人机共享控制权无阻塞接管、网页文本防 Prompt Injection 消毒与登录墙/人机校验识别。
acceptance:
  - 后端共享控制权状态机与非阻塞等待/超时交还隔离单测、网页消毒与登录墙识别单测、BrowserPanel 接管条组件测、主题契约、离屏 Electron 实机截图、影响面与治理门禁。
reopen: 扩展外部 Chrome 原生消息驱动或改变私网出网硬边界须重新评审。
---
# 里程碑 2 · 内置浏览器人机共享控制权与网页安全

M2-BROWSER-SECURITY-2026-12-27 · completed · P1

2026-12-27 owner 验收原话「行。」→ `UI-847`（`cd94e2060`）翻 `verified`（dev Electron 边界内），本包正式收口，0 新依赖、0 棘轮放宽；证据归入 [acceptance/m2-browser-security-2026-12-27/](../acceptance/m2-browser-security-2026-12-27/evidence.json)。

2026-12-27 用户发令「确定，开始干吧」。承接[交接 §5](./handoff-2026-12-27.md)与[对标参考 §4.3](./industrial-agent-desktop-benchmark-2026-12-27.md)，单包串行。未知 `CLAUDE-2.md` 不触碰。G0 永久 maintained · G1 进行中（六序按令推进）。

## 范围与验收

1. **网页安全单源守卫（`server/helpers/web/web-content-guard.js`）**：
   - 不可信网页文本消毒：剥离零宽与双向控制字符（防隐形指令走私）、转义边界突破/角色伪造标记、结构化标出 Prompt Injection 信号类别，并用显式不可信数据边界包裹浏览器 `read_text` 正文；`web_fetch` 同步返回结构化 `webSecurity` 与 `pageBarrier` 诊断（保留原有 `text` 与 `guardedFetch` 硬边界契约）。
   - 页面阻断识别：确定性识别登录墙（`auth_wall`）、反爬/人机验证（`captcha_challenge`）与付费/合规墙（`paywall_or_consent`），命中 `auth_wall` / `captcha_challenge` 时绝不尝试绕过，强制转人工接管。
2. **人机共享控制权状态机（`helpers/browser-connector.js` + `agent-tools/browser-tools.js` + `routes/browser-connector.js`）**：
   - 在现有 `browser-connector` 单一会话真源上扩展 `control` 状态机（`agent` ↔ `human`、原因、URL、活动时间戳、默认 2 分钟无活动自动交还、本地可审计流转历史）。
   - 遇到登录墙/人机校验自动切入人工接管并经 `event-bus` 广播 `browser-control` 事件；仅暂停该浏览器会话后续 `browser_act`（异步等待交还或按参返回 `human_takeover_active`），绝不阻塞事件循环及其他后台 Agent/任务。
   - 新增薄 REST 入口：`/api/browser-connector/takeover/start`、`/takeover/release`、`/takeover/activity`（均走 `requireUser`）。
3. **前端内置浏览器接管面（`UI-847`：`BrowserPanel.tsx` + `BrowserTakeoverBar.tsx` + `BrowserPanel.module.css` + `browser-action-bridge.ts`）**：
   - 工具栏保持单行精炼，仅增轻图标「接管控制权」开关；仅在人工接管激活、检测到登录墙/人机验证或网页注入消毒告警时，在地址栏下方展开单行收敛接管条（展示原因、不阻塞后台提示、剩余自动交还倒计时与「完成并交还」主按钮）。
   - 全量 `--petri-*` token，零裸色、零新增 `--petri-accent`、零新增 `xs/sm` 字号，亮/暗/窄屏无溢出。
4. **先测后验与收口边界**：
   - 新增 HK-01 后端隔离单测 `test/m2-browser-security.test.mjs`、扩展 `browser-action-bridge.test.ts` 与 `BrowserPanel.test.tsx`，验证既有 `w7-14-input-validation.test.mjs`、`block247-web-tools.test.mjs`、`qoder-l1l2-wiring.test.mjs`、`theme-token-contract.test.ts`。
   - 离屏 Electron `:9223` 实拍内置浏览器默认态、登录墙人工接管态（亮/暗/窄窗）与网页注入消毒提示态，证据归入 `acceptance/m2-browser-security-2026-12-27/`；观感零代签，交付时 `UI-847` 保持 `in_progress` 待 owner 过目。

## 边界

0 新依赖。不新建第二套浏览器引擎或外部爬虫，不放宽私网/回环 SSRF 硬边界，不改 7 个独立仓与 `model-surface-baselines.json`。
