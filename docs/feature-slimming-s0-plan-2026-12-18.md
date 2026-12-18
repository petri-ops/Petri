# 功能面证据化盘点 S0（2026-12-18）

- **工作包**：`FEATURE-SLIMMING-S0-2026-12-18`（BLOCK 形态 · 单包串行 · 只读零产品代码）
- **用户发令**：2026-12-18「是否够彻底呢 开整还是说再复核一次？」——选择开整 S0：不再人工泛读复核，把复核固化为可复算证据
- **状态**：`completed`（证据 `acceptance/feature-slimming-2026-12-18/`：inventory.json、REPORT.md、closeout-summary.txt）
- **truthDomain**：`feature-slimming-s0`
- **前置**：`de18431e5`（`feature-surface-slimming-audit-2026-12-18` 落档）
- **非目标**：不删任何文件/端点/工具；不改产品代码/测试/构建；不重开已裁决冻结项；不把静态引用当真实使用

## 1. 为什么是 S0 而不是再次泛读

审计文档已给出功能面清单和四类冗余分级，但删除决策缺三类证据：①REST/IPC 端点的实际引用面；②knip 250 冻结键中哪些真死；③UI 路由的导航可达面。S0 用只读脚本把这三类证据一次产出，避免“看起来没人用”误判。

## 2. 范围与产物

| 项 | 方法 | 产物 |
| --- | --- | --- |
| REST 端点 | 扫描 `host/server/routes/**` 的 `app.get/post/put/delete/patch`，与前端/主进程/脚本/测试语料做静态串匹配 | `inventory.json::rest`（总数、分类、链式候选、无静态引用样本） |
| knip 冻结面 | 逐键分类：`.agents`/`acceptance` 动态入口与历史证据 / 符号在代码语料静态可见 / 保留文件 / 真死候选 | `inventory.json::knip`（250 键分类 + 真死候选样本） |
| UI 路由 | 解析 `frontend/src/App.tsx` 的 `<Route path=...>`，统计导航/快捷键/设置面板语料引用 | `inventory.json::ui` |
| 工具分层 | 读 `UPG-P0-04-TOOL-TRIAGE.json`（单一真源），输出 124/53/69/2 与删除候选 | `inventory.json::tools` |
| 规模 | 设置分区、技能、内置包、注册文档状态、脚本/源码文件数 | `inventory.json::scale` |

## 3. 验收

- 脚本 `scripts/feature-surface-inventory.mjs` 只读；`inventory.json` 可复算（两次运行同值）。
- HK-01 `test/feature-surface-inventory.test.mjs` 对契约（总数/分类/冻结项/只读）先红后绿；impact-map 规则 `feature-slimming-s0` 登记。
- `docs:check` / `docs:reconcile` / `closeout` 全绿；证据落盘；commit/push。
- **完成语义**：S0 完成 ≠ 已瘦身；S1–S3 仍需按证据和门禁另包推进，S4 需改判旧裁决。

G0 永久 maintained · G1 进行中（六序按令推进）。

## 4. 收口结果（completed）

- S0 只读盘点完成：REST 374（81 前端引用 / 292 无静态引用 / 1 有意链式）；knip 250（82 动态证据 / 151 静态可见 / 17 保留文件 / **0 真死候选**）；UI 17 路由；工具 124/53/69/2；规模与冻结项在册。
- 结论：S2 无候选可删；S1 收敛到 `/api/ai/interpret` 410 桩一项；S3 仅注记/索引化；S4 不启动。
- 契约测试 `test/feature-surface-inventory.test.mjs` 5/5；脚本两次运行除 generatedAt 外同值；docs:check 269、closeout 全绿（报告级既有红如实登记）；零删除零产品代码。

G0 永久 maintained · G1 进行中（六序按令推进）。
