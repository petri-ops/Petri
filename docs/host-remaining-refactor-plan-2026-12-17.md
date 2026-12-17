# HOST-REMAINING-REFACTOR：主仓未抽层重构首包（2026-12-17）

- **工作包**：`HOST-REMAINING-REFACTOR-2026-12-17`（BLOCK 形态 · 主仓未抽层 · 低风险切片首包）
- **用户发令**：2026-12-17「好的 继续」（承接 `HOST-REMAINING-DESIGN-MAP-2026-12-17` 已梳理的设计模式与候选评估，批准启动主仓未抽层重构）
- **状态**：`completed`（H1–H4 完成；2026-12-17 收口）
- **truthDomain**：`host-remaining-refactor`
- **依据**：`docs/host-remaining-design-map-2026-12-17.md` §7（候选 A–F；本包只做 A 的首 slices + 基线，B/C/D/E/F 不动、另包发令）
- **非目标**：不拆 `mcp/registry.js` / `plugin-loader.js`（B）；不退场 shim/binder（C）；不做 helpers 去重（D）；不做 IPC codegen（E）；不动前端（F）；不改任何业务语义/接口/事件/权限/加载顺序；零新依赖；不触碰 UI 观感

## 1. 目标

按设计模式梳理把 `host/server/server-main.js` 的**非顺序敏感装配块**抽出为独立、可测、职责单一的 `host/server/boot/*` 模块（候选 A 首 slices），保留所有顺序敏感锚点与行为零变化，并为后续分阶段重构建立特征化测试基线。

## 2. 工作包拆分

| 阶段 | 交付 | 验收 |
| --- | --- | --- |
| **H1 基线与特征化测试** | 新建 `test/server-boot-modules.test.mjs`（退出生命周期 / 启动恢复 / 事件循环监控 的行为特征化断言）；记录改动面 | 新增测试通过；既有相关测试不回归 |
| **H2 `server-main.js` 装配拆分** | 抽出 `host/server/boot/exit-lifecycle.js`（`installBackendExitLifecycle`）、`host/server/boot/startup-recovery.js`（`runStartupRecovery`）、`host/server/boot/event-loop-monitor.js`（`startEventLoopMonitor`）；`server-main.js` 仅保留顺序装配与全部顺序敏感锚点（进程错误钩子、early-loop-guard→db→reportLoadBlock、supervisor hooks、插件装载、bootstrap/路由/metrics/错误中间件、agent-runner preload、listen/token/mobile-gateway） | 行为零变化：`test:changed` 全绿；源码扫描门禁不变绿（block328 / harness-a5 / item98 / block520 / post-h7/k4 等不放松断言）；`server-main.js` 行数下降 |
| **H3 证据与门禁** | `code-size-ledger` 指纹重打（行数下降）；`docs:check`/`docs:reconcile`/`ui:audit:check`/`hygiene:check`/`skills:check`；`npm run closeout`；证据 `acceptance/host-remaining-refactor-2026-12-17/` | 全部门禁绿 |
| **H4 收口** | canonical 回写（registry/README/AUDIT-LOG/roadmap/handoff/设计模式文档 §7 状态）；按 SHA 精确 push | 收口笔录 + 证据齐备 |

## 3. 风险与对策

| 风险 | 对策 |
| --- | --- |
| 拆出后加载顺序变化破坏启动 | 只抽顺序无关的纯装配块；`early-loop-guard`/`db`/process hooks/plugin/routes/agent-runner preload 等锚点保持原位；补充特征化测试并跑全量受影响测试 |
| 源码扫描门禁/测试锚定 `server-main.js` 文本 | 保留被扫描锚点原文；只在必要处更新读取路径且不放松断言 |
| 退出生命周期 `httpServer` 引用 | 通过 getter 注入 `getHttpServer`，保留原 try/catch 与 2000ms 兜底语义 |

## 4. 完成语义

H1–H4 全绿且证据齐备、canonical 回写完成才可标 `completed`。G0 永久 maintained · G1 进行中（六序按令推进）。

## 5. 进度记录

- 2026-12-17：**启动（P1）**——用户发令「好的 继续」；登记 work-package active；范围=候选 A 首 slices（`server-main.js` 非顺序敏感装配块抽出 + 特征化测试 + 门禁/收口）。
- 2026-12-17：**H1–H4 完成（收口）**——H1 新增 `test/server-boot-modules.test.mjs` 5 tests；H2 抽出 `host/server/boot/{exit-lifecycle,startup-recovery,event-loop-monitor}.js`，`server-main.js` 469→319 行，全部顺序敏感锚点原位（block328/harness-a5/item98/block520/upg-p1-01/post-h9-k4 扫描契约不放松全绿）；H3 `test:changed` 177 tests PASS（含 W5-12+W5-10 真后端启动回归）、`closeout` 31/31 PASS、docs/ui/hygiene/skills 全绿；H4 canonical 回写 + 证据 `acceptance/host-remaining-refactor-2026-12-17/`。B/C/D/E/F 仍为设计模式文档候选（另包发令）。G0 永久 maintained · G1 进行中（六序按令推进）。
