# Petri 功能面冗余核查与瘦身计划（2026-12-18 · 只读审计）

- **文档性质**：`reference`（advisory · 只读审计 + 瘦身建议；本轮不改产品代码/不删文件/不执行瘦身）
- **基线**：`a996fbf4c`（`DECISIONS-EXECUTION-2026-12-18` 收口）
- **口径**：现读代码 + 既有验收证据 + DOC-REGISTRY；所有“可删”结论均需 HK-01 红绿 + 定向测试 + closeout 全绿才成立
- **冻结红线**：上一轮已裁决的“不重开”项（工具 2 条删除候选、按需加载、主路径 4 入口、18 项 WIP 清单、RS 遗留工具、G1 外部项、G2 阶段项）本计划**不重开**

## 1. 功能面现读盘点

| 面 | 现读规模 | 说明 |
| --- | --- | --- |
| UI 主路由 | 10 条（`/`、`/projects`、`/extensions`、`/settings`、`/knowledge`、`/overview`、`/review`、`/project/:id/*` + 3 条重定向） | `/skills`、`/plugins`、`/project/:id/results` 为历史深链兼容重定向；主路径 4 入口已裁决维持现状 |
| 窗口路由 | 4 条（`/window/terminal`、`/window/command-center`、`/window/side-chat`、`/window/rail`） | 原生多窗形态；CommandCenter 与 Cmd+K CommandPalette 是不同能力（作业墙 vs 命令面板） |
| 设置分区 | 15 个（core 5：models/appearance/desktop/usage/maintenance；advanced 10） | UI-704 IA v2 已收敛；进一步合并需 owner 偏好裁决 |
| 工具契约 | 124（golden-core 53 / domain-pack 69 / compat-legacy 2）；dev 窗 1,887 次调用覆盖 38 个工具名 | 87 个工具 dev 窗 0 调用（单人开发窗 ≠ 无用）；2 条删除候选已裁决不删 |
| REST 端点 | 374 个（扫描 `host/server/routes/**`）；1 处“重复”路径为有意链式 `next()` 分流 | `POST /api/ai/agent/task/:taskId/resume` 双注册有回归测试锁住，不可删 |
| IPC 通道 | 29 组 / 185 通道（`src/ipc/channels.js`） | 注册表 + preload 双向机械门 |
| 技能 / 包 | 14 个内置技能（obsidian 家族 6）；4 个内置包（3 标杆 + create） | 依赖 preflight 治理；标杆包是交付资产 |
| 后端源码 | `src` 121、`host/server` 503、`host/shared-backend` 171（排除 node_modules） | 前端 `frontend/src` 623 源码 + 468 测试文件 |
| 死代码冻结面 | knip 保留面 250 键（104 exports / 84 files / 62 types） | 样本：dev-verify `lib.cjs` 导出被 flow 动态 require；84 files 多为 acceptance 历史脚本 |
| 文档 / 脚本 / 证据 | 267 注册文档（completed 170 / reference 54 / archived 28 / active 15）；229 脚本；acceptance 仓内 ~45MiB | 历史证据受治理保护，不按“文件数”判冗余 |

## 2. 冗余核查结论（分级）

### A. 明确冗余（低风险候选，建议进入瘦身）

1. **`/api/ai/interpret` 410 退役桩**：`host/server/routes/ai-legacy.js` 注册，前端明确注释“不接遗留 interpret 模板”，全仓零活消费者；helper `host/server/helpers/agent/interpret.js` 仍被 `scripts/block111-p0-calibrate.mjs` 与 `test/block111-marker-classification.test.mjs` 消费（历史决策原语证据）。建议：**只删 410 路由桩 + 注册**，helper/测试/脚本保留作历史证据（不删）。
2. **命名错位的可复用工具**：`src/macos-oss-updater.js` 的 `compareVersions` 被 `src/windows-release-updater.js` 复用。不是功能冗余，是命名/归属冗余；建议加注记或抽公共 util，低优先级。
3. **knip 104 exports / 62 types 逐案甄别**：样本多为 dev-verify 动态入口与前端组件内部类型，大概率真死比例低；需先做“引用可达性 + 证据引用”两维分类，再只删真死项并 `knip-ratchet --update`。
4. **历史文档/脚本的“发现面”冗余**：170 completed 文档 + 229 脚本常驻检索面；`docs:reconcile` 归档候选 0（retain_stable_path）。建议索引化/折叠，不删除（与已固化治理冲突）。

### B. 伪冗余（看起来重复，实际有约束，**不建议删**）

- 3 条重定向路由（`/skills`、`/plugins`、`/project/:id/results`）：深链兼容。
- 双注册 resume 端点：`next()` 链式分流 paused / interrupted 两态，有回归测试。
- 24 个 host binder + 3 个 H2 宿主适配 + 1 个 H5 退役 client：注入式 adapter，不是未清理 shim。
- 87 个 dev 零调用工具：单人开发窗口径，且 69 个属 domain-pack；按需加载已裁决不做。
- Result Studio 组件目录（`frontend/src/components/result-studio/`）：产品面已退役，但 84 个共享底层改定位为 artifact 内核，仍被 viewer/血缘/选择总线使用；只改注记，不改目录名（重命名风险 > 收益）。
- 4 个窗口路由：多屏形态与右栏 tab 复用同一组件（如 `CommandCenterJobsWall`），不是重复实现。
- 2 个 updater + release-notes + update-history：职责不同（平台更新 / 说明注入 / 回滚历史）。

### C. 结构性冗余（需改判才能动，本计划不启动）

- 工具 124 全量下发 vs 53 golden-core 的按需裁剪（已裁决不做）。
- 设置 15 分区再合并（UI-704 已收敛，进一步合并需偏好裁决）。
- 多入口同能力（总览/指挥中心/侧聊/轨道/终端）：主路径 4 入口已裁决维持现状。
- 374 REST / 185 IPC 的“无使用遥测”问题：没有端点级调用计数，删端点无证据支撑；应先量化再裁。

### D. 已裁决冻结（不重开）

工具 2 条删除候选、按需加载、主路径入口、18 项 WIP 清单、RS 遗留工具、G1 外部项、G2/Evidence Graph、C-50/i18n/远程市场/L3 等。

## 3. 瘦身计划（候选波次，未执行）

| 波次 | 范围 | 优先级 | 依赖 / 门禁 |
| --- | --- | --- | --- |
| S0 证据化盘点 | 只读脚本：REST/IPC 端点使用计数（日志/DB）、knip 250 键两维分类、入口可达性表；输出 `acceptance/feature-slimming-2026-12-18/inventory.json` | **P0** | 无；为后续所有删除提供证据 |
| S1 低风险退役 | 移除 `/api/ai/interpret` 410 桩 + 注册点（helper/test/script 保留）；加命名注记 | **P1** | S0 确认零活消费者；HK-01 先红后绿、定向测试、closeout |
| S2 死代码逐案清理 | 仅删 S0 判定“真死且无证据引用”的 exports/types；`knip-ratchet --update` 下调基线 | P2 | S0；不得动 dev-verify flows / acceptance 脚本 |
| S3 发现面折叠 | 文档/脚本索引化（不删文件）；Result Studio 内核资产加退役注记 | P3 | 与现有治理兼容，`docs:check` 绿 |
| S4 结构性瘦身 | 工具按需加载、设置分区合并、入口收敛 | **不启动** | 需 owner 改判旧裁决 |

## 4. 判断结论

- **确实有冗余，但多为“兼容/证据/已裁决保留”型**；可直接低风险删的只有 1 个已退役 410 桩，以及待 S0 甄别的少量 knip 真死项。
- **高价值动作是量化而非立刻删**：124 工具 / 374 REST / 185 IPC / 15 设置分区目前缺少使用计数，先做 S0 才能把“看起来没人用”与“真没人用”分开。
- 本轮未删任何文件、未改任何产品代码；S0–S3 均按单工作包串行、HK-01 + closeout 门禁执行，S4 需先改判。

G0 永久 maintained · G1 进行中（六序按令推进）。
