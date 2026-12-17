# 通用 Agent 内核 SDK 边界化 — 规划（2026-12-15 · S0–S11 与 host-sdk H1–H5 已收口 / 仓内 1.0 冻结）

> **用户裁决（2026-12-15）**：「按照规划，我觉得 UPG 全部完成之后再做比较好，可以先立项，排上队。」
> **文档定位**：`AGENT-KERNEL-SDK-PLAN-2026-12-15` · canonical living-plan（**completed**：S0–S11 全部收口 + G-10 本地端点 smoke 实测通过 + 收尾整理 + 本地 protocol 回环验证 + 阿里云部署边界评审 + 阿里云部署实施 + petri-server 云端接入 + 内核工具扩展 + 工具策略/审批 + host-sdk 草案与 H1/H2/H3/H4/H5（2026-12-15；host public API 1.0 仓内冻结）；2026-12-15 已迁出 `../petri-kernel`、`../petri-host-sdk`、`../petri-runtime-kit`，2026-12-17 MAIN-REPO-EXTRACT 再扩 `../petri-pack-kit`、`../petri-shell-kit`、`../petri-skill-kit`、`../petri-copilot-ui`（7 仓 19 包）；**唯一未执行项 = 对外独立仓远端/npm 发布（G-04，待 owner 单独发令）**；2026-12-17 `BLUEPRINT-CLEANUP-2026-12-17` 状态归位）——登记方向、边界、执行级工作包与验收；逐包推进、收口后开下一包。
> **准入闸门**：UPG-P0-01 … UPG-P2-04 已全部收口（2026-12-15）；S0 起逐包发令已执行至 host-sdk H5（host public API 1.0 仓内冻结）；后续动作仍须 owner 逐包发令，对外发布/独立仓未获发令。
> **2026-12-15 细化**：吸收同日「通用 Agent SDK 讨论纪要」——分层、边界三筛、编排层、稳定与精确四件事、可迁移性、模型无关、易漏清单与抽离顺序。
> **2026-12-15 KERNEL-REPO-EXTRACT 补记**：通用 Agent 内核 + Host SDK 已迁出为同级本地独立仓 `../petri-kernel`（无远端/不 npm publish，本地 Git tag 版本控制；Petri `core/packages` 为指向该仓 `packages/` 的本地符号链接，pin 见 `kernel-repo.pin.json`、门禁 `gate:kernel-repo`；S1 已同步 Petri@61180048e 的 OBS/TOOL/ORCH/HA 改动，S2/S3/S4 见 `acceptance/kernel-repo-extract-2026-12-15/`）。此前「未建独立仓/未发布」为历史状态。

## 1. 目标与分层

把驱动 Petri 自身的「通用 agent 运行时」抽成可嵌入 SDK：任务规划、工具调用、上下文与会话、权限管控、长短期记忆——一套内核实现，可嵌入其他产品（TS / Python / Java 应用）；新产品只关注界面与内容，不重复模型交互层。

| 层 | 职责 | 归属 |
| --- | --- | --- |
| 宿主 Host | UI、权限、账号、环境 | 宿主产品自己实现（Petri Desktop / 第二宿主 CLI / 未来应用） |
| 适配层 Adapter | 模型 Provider、工具/沙箱、存储、宿主回调、审批、遥测、MCP/插件 | 每类 adapter 由宿主注入，配契约测试 |
| 内核 Kernel | ① 运行时 Loop ② 规划→执行→验证 ③ 上下文/记忆 ④ 工具契约/权限 ⑤ 编排调度 ⑥ 观测·成本·治理 | `core/packages/kernel`（SDK 本体） |
| 编排层 | 子 Agent / 蜂群协作：内核之上的内置模块，随 SDK 交付，**默认开、可关、可换**；对外只暴露一个 Task API | 内核包内模块（不另造第二套 executor/task truth） |

**边界三筛**（一项能力进 SDK 核心须同时满足）：①所有宿主都要；②与单 Agent 怎么干活直接相关；③不做会影响正确性或安全。其余放可选扩展或留给宿主。SDK ≠ 产品：账号、计费、多租户、云托管、UI 不做。

**判据**：经典公式 Agent = 模型（脑）+ Planning + Memory + Tools；管「一个 Agent 怎么干活」进内核，管「多个 Agent 怎么协作」进编排层，跟具体产品相关进 Adapter/宿主。

## 2. 现状基线（2026-12-14/15 评估，S0 开工前复核校准）

- **前置依赖已满足**：UPG-P0-01～P2-04 全部收口（含 UPG-P1-03 工具契约 2.0、UPG-P1-04 路由与成本账本、UPG-P1-05 信任产品化）。
- **体量（待 S0 实测统一口径）**：计划口径 2026-12-15 记通用内核候选 19,961 行（core/petri-server：模型交互 3,733 / 主循环+harness+审批+决策 9,992 / 工具契约与执行 2,989 / 记忆·观测·事件·任务存储 3,247）+ `core/shared-backend` 的 `llm-providers` 4,160、`loop-checkpoint` 861、`loop-repair-strategy` 971 等约 2.7 万行，≈ 全盘产品代码（325,915 行）的 8%；同日讨论纪要记 1,702 文件 / 322,798 行 / 1,411 tests（两处口径不一致，以 S0 实测为准并在证据中登记差异原因）。
- **Harness 专属**：`helpers/harness` 976 + `harness-integration` 304 + `routes/ai-agent/harness.js` 34 = 1,314 行（约 0.4%）。
- **稳定性现状（内部级，非对外 SDK 级）**：closeout 28/28、Harness HK-01 16/16、Golden Task 6/6（mock 脚本化 provider）；无 ports/协议抽象（内核直接 require `db.getDatabase()` / Express routes / 全局单例）、无版本化、无多语言 client；项目仍在 G0（v0.0.7）。
- **已有可复用能力**：工具契约 2.0（schema/权限/幂等/错误/审计回放）、模型路由与成本账本（taskId 归因/缓存/成本估算）、信任产品化（来源链/证据包/脱敏/权限边界）、上下文与记忆治理（全作用域/本地检索/防污染/出网审计）、Learning loop（opt-in/人工批准/版本化评测）。

## 3. 工作包（S0–S3 逐包发令，S0 先行；S1 起单独发令）

| 包 | 内容 | 体量 | 关键交付 | 验收（最低） |
| --- | --- | --- | --- | --- |
| KERNEL-SDK-S0 ✅ 2026-12-15 | 边界测绘（只读）：模块依赖清单 + 宿主耦合审计 + ports 草案 + 协议/状态 schema 草案 + 机械门禁设计 | S | 模块候选清单、边界分类表、ports 草案、协议草案、S1 拆包清单与风险登记 | 证据落盘；清单/口径可复核；未改运行时代码 |
| KERNEL-SDK-S1 ✅ 2026-12-15 | 仓内抽包 `core/packages/kernel` + Petri 第一宿主适配；单一真源；冻结公开边界（schema+契约测试）；零宿主依赖 lint；state 导出导入+迁移器 | M/L | kernel 包、adapter 实现、边界 lint、契约测试、状态迁移器 | 旧行为零变化：同套 HK-01 + Golden Task 全绿；无第二份实现；closeout 全绿 |
| KERNEL-SDK-S2 ✅ 2026-12-15 | 第二宿主（最小 CLI）+ 编排模块内置可用（默认开/可关/可换，单一 Task API）；跨宿主复用同一套 Golden/契约测试 | M | CLI demo、最小存储/审批适配、编排 Task API、quickstart | CLI 跑通 Golden；契约测试跨宿主通过；只写界面+内容即可（真实 Provider 条件见 §7） |
| KERNEL-SDK-S3 ✅ 仓内 2026-12-15 | 对外 SDK 面：版本化、协议 v1 schema、兼容矩阵/弃用策略、文档/quickstart/示例、多语言薄 client（TS 先行，Python/Java 走协议）；独立仓 / npm 发布单独发令 | L | 版本化包、文档、TS/Python/Java client、协议 schema、发布方案 | 仓内 SDK 面已收口；无私有提示词/凭据泄漏；发布/独立仓等待 owner |

> S0–S3 不一次开工；S0 可在 UPG 收口后先批；S1 起须逐包单独发令。

### 3.1 KERNEL-SDK-S0 边界测绘（只读）

1. **模块盘点**：内核候选模块逐文件清单（路径/行数/入出依赖/调用方/测试覆盖/所属分类），统一行数口径并与 §2 差异对账。
2. **宿主耦合审计**：逐项列出 `db.getDatabase()`、Express routes、Electron/`app`、全局单例、文件系统路径、凭据读取、系统提示词/人设硬编码；按边界三筛分类为「内核 / 编排 / 适配器 / 宿主」。
3. **术语与边界冻结**：落盘分层表、边界三筛判据、术语表（Task/Turn/Tool/Artifact/Checkpoint/Session/Memory 等既有真源术语复用，不造第二套）。
4. **ports 草案**（含方法签名、错误模型、能力协商 `capability descriptor`、版本字段）：
   - `ModelProvider`：流式/非流式、工具调用、usage/成本估算、模型能力档位（capability profile）与降级；
   - `ToolRegistry` / `ToolExecutor`：对接既有工具契约 2.0（schema/权限/幂等/错误/审计回放），保留 MCP/skills/packs 外部契约保守缺省；
   - `Policy` / `Approval`：三档审批与宿主确认回调、权限收敛（子 Agent ≤ 父级）、审计事件；
   - `Storage` / `State`：会话/任务/checkpoint/记忆/事件；schema 版本化、导出/导入与迁移器接口；
   - `Event` / `Trace` / `Usage`：事件流、trace 树、成本归集、脱敏；
   - 可选 `Memory` / `Retrieval`、`Orchestrator`（Task API）。
5. **协议与版本化草案**：契约 semver 策略、破坏性改动大版本、兼容矩阵与弃用策略、能力缺失时明确降级或报错。
6. **机械门禁设计**：内核零宿主依赖 lint/架构检查、ports/adapter 契约测试模板、eval 发版门禁（golden 集 + 回归基线：成功率、成本/任务、P95、误报率）。
7. **S1 切分清单**：先抽哪些模块（建议顺序：模型交互 → 主循环/harness → 工具契约/执行 → 上下文/记忆 → 任务/事件/成本），旧实现删除/转发策略，零行为变化的验证方式与回滚方案。
8. **风险与裁决点登记**：见 §7；S0 证据落 `acceptance/`（建议 `acceptance/agent-kernel-sdk-s0/`），仅只读脚本/报告，不改运行时代码。

> **S0 收口（2026-12-15）**：`scripts/agent-kernel-sdk-s0.mjs` 只读扫描产出 `acceptance/agent-kernel-sdk-s0/KERNEL-INVENTORY.json` + `S0-REPORT.md`：候选 **121 文件 / 24,208 行**（kernel-ready 66/11,765、needs-adapter 51/11,197、host-only 4/1,246）；生产树实测 1,509 文件 / 324,824 行（与计划 325,915 / 纪要 322,798 口径差异登记待统一）；耦合审计 db 20 文件/3,445 行、express-routes 3/1,463、host-config 9/1,884、filesystem 18/4,438、env 16/4,180、network 7/2,840、private-prompts 4/1,246、electron 0；ports 草案 7 个（ModelProvider/ToolRegistry/Policy/Storage/Event/Memory/Orchestrator）、协议/state schema v1 草案、4 类机械门禁设计、S1 抽取清单 12 文件/5,580 行（loop×8 + redaction + harness 纯模块×3）与风险 R1–R6；HK-01 `test/agent-kernel-sdk-s0.test.mjs` **3/3**；只读零运行时代码改动。

### 3.2 KERNEL-SDK-S1 仓内抽包（Petri 第一宿主）

- 建 `core/packages/kernel`（package.json / exports / 内部模块结构），公开边界按 S0 冻结的 schema + 契约测试落地。
- petri-server 改为消费 kernel，通过 adapter 注入：db/SQLite、Express/route、文件系统/资源路径、凭据、宿主审批回调、事件/遥测、系统提示词/人设（**参数化**，不进 SDK）。
- 单一真源（G5）：迁移后删除旧实现，不留第二份；静态检查内核零宿主依赖（无 `db.getDatabase()` / Express / Electron / 全局单例 / 宿主路径）。
- state 导出/导入 + 迁移器：会话/任务/checkpoint/记忆 schema 带版本，导出后可导入另一宿主（先做接口与本地适配）。
- 评估门禁：既有 1,411 tests（现读）与 Golden Task 集作为发版/回归门禁，退化即拦。
- 验收：零行为变化（抽包前后同套 HK-01 + Golden Task 全绿）、无第二份实现、边界门禁绿、closeout 全绿、证据落 `acceptance/`；打包后 `core/packages` 在 asar/extraResources 可解析（packaged 路径回归）。

> **S1 收口（2026-12-15）**：`core/packages/kernel`（28 文件，`@petri/kernel` 0.1.0 / contract v1）：首批抽取 loop×8 + `lib/redaction` + harness 纯模块×3（12 文件/5,580 行），旧路径 12 个 ≤4 行薄 shim（同源断言）；7 ports（ModelProvider/ToolRegistry/Policy/Storage/EventSink/Memory/Orchestrator）、`state.js`（schemaVersion=1/checksum 防篡改/脱敏/迁移器）、`runtime/task-runner.js`（ports 注入模型→工具→策略/审批→事件/成本→loop 记录/能力协商/取消）；Petri 生产消费者直接 require 内核（db/routes/loop-orchestrator/agent-runner/agent-tool-policy）；`scripts/kernel-boundary-check.mjs` 零宿主依赖门禁（28 文件 0 违规 + 负例必红）；HK-01 `test/agent-kernel-sdk-s1.test.mjs` **6/6**、Golden **8/8**、loop/harness/redaction 回归 **758/758**、Harness Golden Task 复跑 **6/6**；`closeout` 28/28。证据=`acceptance/agent-kernel-sdk-s1/`。

### 3.3 KERNEL-SDK-S2 第二宿主 + 编排

- 最小 CLI 宿主：不依赖 Express/Electron/主仓 DB；本地文件或 SQLite 存储 adapter、环境变量/宿主回调凭据、CLI 审批确认、trace/成本输出；复用同一套 Golden 与契约测试。
- 编排层：内置模块随 SDK 交付，默认开、可关、可换；对外只暴露一个 Task API；派发/分群/调度/汇总，预算与并发上限、权限收敛（≤ 父级）、上下文隔离、取消级联/孤儿回收/断点恢复、汇总裁决（结构化/去重/冲突裁决/证据回溯）、trace 树 + 成本归集；简单任务自动走单 Agent；常用模式（链式/路由/并行/orchestrator-workers/evaluator-optimizer）按需落地。
- 验收：CLI 跑通 Golden（真实 Provider 条件未满足时如实降级 mock 并记录，不伪造）；同一契约测试在 Petri 与 CLI 双宿主通过；证明新宿主只需界面 + 内容。

> **S2 收口（2026-12-15）**：`core/packages/kernel/orchestration/task-api.js`（单一 `createTaskApi().runTask`）：`chain/route/parallel/orchestrator-workers/evaluator-optimizer`、默认开/`false` 可关/`custom` 可换、权限收敛 child ≤ parent、预算 `maxSubagents`/并发 `maxConcurrency`、重复 id 拒绝、上下文隔离、取消级联、冲突裁决 first/last/fail、traceTree/成本归集/evidence digest；第二宿主 `core/packages/kernel-cli/`（仅 `@petri/kernel` + Node 内置）：mock provider/echo 工具/文件存储/CLI 审批（默认拒绝，`--auto-approve`）/状态导出 envelope；CLI 与内核直接 runtime 同 Golden 场景逐项 parity；HK-01 `test/agent-kernel-sdk-s2.test.mjs` **4/4**、Golden **8/8**；`closeout` 28/28。证据=`acceptance/agent-kernel-sdk-s2/`。

### 3.4 KERNEL-SDK-S3 对外 SDK（另行裁决）

- 公开 API/协议冻结 v1、semver 与兼容矩阵、弃用策略；文档、quickstart、示例；TS client 先行，Python/Java 以协议薄 client；是否独立仓 / npm 发布须 owner 单独发令。
- 安全红线：私有提示词/人设不泄漏，凭据跟人走（宿主提供），审批/权限边界不弱化；对外分发/发布另行裁决。

> **S3 收口（2026-12-15 · 仓内 SDK 面）**：`sdk/compat.js`（SDK `1.0.0-preview.1` / API v1 / Protocol v1 / Description schema v1；`COMPATIBILITY_MATRIX` + `DEPRECATION_POLICY` + `checkKernelCompatibility`）；`sdk/protocol.v1.schema.json` + `sdk/protocol.js`（createRequest/parseMessage/createResponse/createKernelServer/createInProcessTransport/createKernelClient；版本协商/结构化错误脱敏/capability_missing）；薄 client：TS `core/packages/kernel-sdk-ts/index.ts`（tsc --strict 通过，private）、Python `sdk/clients/python/petri_kernel_client.py`（实测通过）、Java `sdk/clients/java/PetriKernelClient.java`（源码就绪；本机无 Java Runtime 如实 skipped）；CLI `--protocol` JSON-lines；`core/packages/kernel/README.md` Quickstart + `examples/quickstart.mjs`；HK-01 `test/agent-kernel-sdk-s3.test.mjs` **6/6**、Golden **10/10**、边界 34 文件 0 违规；`closeout` 28/28。**独立仓 / npm publish / 对外分发按红线未执行，保持待 owner 单独发令**。证据=`acceptance/agent-kernel-sdk-s3/`。

### 3.5 后续补强工作包（S0–S3 收口后按缺口登记）

| 包 | 内容 | 状态/证据 |
| --- | --- | --- |
| KERNEL-SDK-S4 | 二批内核抽取（model/policy/agent/memory/task/loop/lib 纯模块 30 文件/3,022 行 + 薄 shim；env 耦合 2 文件留宿主） | ✅ 2026-12-15 已收口；Golden 6/6、HK 5/5；证据 `acceptance/agent-kernel-sdk-s4/` |
| KERNEL-SDK-S5 ✅ 2026-12-15 | 缺口补强：OpenAI-compatible 参考 adapter（injectable fetch）、模型自动规划 planner + CLI `--auto-plan`、模拟 packaged 布局路径加载 | ✅ 已收口；Golden 6/6、HK 5/5；证据 `acceptance/agent-kernel-sdk-s5/` |
| KERNEL-SDK-S6 ✅ 2026-12-15 | 宿主 adapter 迁移（用户裁决「先做下一批宿主 adapter 迁移」）：env 耦合 2 文件 kernel DI、providers 全套+logger/ai-usage/文件存储 → `core/packages/kernel-adapters`、db adapter（run-persistence/policy-observation-store）、route/decision adapter（tool-router）、adapter 边界门禁 | ✅ 已收口；Golden 5/5、HK 6/6；证据 `acceptance/agent-kernel-sdk-s6/` |
| KERNEL-SDK-S7 ✅ 2026-12-15 | 深层宿主组合模块迁移：harness-integration/post-turn（loop 组合）+ result-files/job-provenance（tools 组合）+ tool-result-misc（kernel/lib 纯模块）工厂化 + 宿主薄 binder/shim；边界 kernel 74/adapters 21 全 0 违规 | ✅ 已收口；Golden 5/5、HK 5/5；证据 `acceptance/agent-kernel-sdk-s7/` |
| KERNEL-SDK-S8 ✅ 2026-12-15 | 剩余深层宿主模块迁移（approval 策略/权限 4 模块 + incident-log + preflight）→ kernel-adapters 工厂 + 宿主薄 binder；边界 kernel 74/adapters 27 全 0 违规 | ✅ 已收口；Golden 5/5、HK 5/5；证据 `acceptance/agent-kernel-sdk-s8/` |
| KERNEL-SDK-S9 ✅ 2026-12-15 | G-17 剩余深层宿主模块迁移（tools-executor 核心 + 5 子模块、agent-resilience、conversation-compaction、memory-vectors、funnel-log/job-events）→ kernel-adapters 工厂 + 宿主薄 binder（11 模块/3,587 行）；边界 kernel 74/adapters 38 全 0 违规 | ✅ 已收口；Golden 5/5、HK 5/5；证据 `acceptance/agent-kernel-sdk-s9/` |
| KERNEL-SDK-S10 ✅ 2026-12-15 | G-07 安装包重打（macOS arm64 DMG，`--publish never`）+ 真实 packaged `Resources/core/packages/...` 加载实测；kernel/adapters/cli 0.2.0、kernel-sdk 1.0.0-preview.2 + 包级 CHANGELOG（不发布） | ✅ 已收口；Golden 5/5、HK 5/5；证据 `acceptance/agent-kernel-sdk-s10/` |
| KERNEL-SDK-S11 ✅ 2026-12-15 | EXTERNAL-CONDITIONS 裁决落地：G-03 Java client 实测（JDK 17，describe/run_task 通过）；G-09 protocol v1 仓内冻结（preview/不公告/breaking-only-major）；G-10 本地端点就绪待端点；G-04 确认不发布 | ✅ 已收口；Golden 4/4、HK 4/4；证据 `acceptance/agent-kernel-sdk-s11/` |
| KERNEL-SDK-G10 ✅ 2026-12-15 | G-10 本地 DeepSeek OpenAI-compatible 端点单次最小 smoke（`kernel-cli --provider openai-compatible`，`deepseek-chat`/`deepseek-flash`；key 内存解密、不落盘/不输出；completed / usage 294+2 / 792ms / output OK） | ✅ 已收口；HK 2/2；证据 `acceptance/agent-kernel-sdk-g10-smoke/` |
| REPO-CLOSEOUT-CLEANUP ✅ 2026-12-15 | 收尾整理 5 项：旧 shim/binder 台账（29+27+24，保留不擅删）；core 三层 README + 9 子包 README；canonical JSON/helper/常量/导出清理 + 本机 pyc/旧打包缓存；边界门禁统一入口（S6–S9 重复用例合并）；归档索引（阶段证据保留原点） | ✅ 已收口；HK 5/5、Golden 5/5；证据 `acceptance/closeout-cleanup-2026-12-15/` |
| LOCAL-PROTOCOL-LOOPBACK ✅ 2026-12-15 | 本地 protocol v1 回环：独立 server 进程（127.0.0.1）+ petri-server 网络 client（不回退 in-process kernel）；鉴权/事件流/tool_call 宿主回调/状态落盘重启恢复/断线重连；冻结 schema 未改 | ✅ 已收口；E2E 1/1；证据 `acceptance/protocol-loopback-2026-12-15/` |
| KERNEL-SDK-ALIYUN-BOUNDARY-REVIEW ✅ 2026-12-15 | 阿里云部署边界评审：网络/TLS+SSE nginx、鉴权/密钥/模型服务端配置、状态与 HA 边界、资源与 systemd/容器选型、发布运维/验收/风险未决项与分步方案 | ✅ 已收口（评审/方案落档，不操作云）；文档 `docs/aliyun-deployment-boundary-review-2026-12-15.md` |
| ALIYUN-DEPLOYMENT-IMPLEMENTATION ✅ 2026-12-15 | 阿里云部署实施（D1–D9 all_recommended）：Node v24.24.0 + release `03cface0f` + systemd 单实例 `127.0.0.1:47890` + nginx 443 独立 SNI（内部 CA/来源白名单）+ DeepSeek openai-compatible 服务端 env + `/healthz`/SSE 心跳/tool callback 幂等权限超时 + 每日备份 timer；TLS 端到端验收/真实 smoke/重启恢复/重连/回滚演练全过 | ✅ 已部署并验收；文档 `docs/aliyun-deployment-implementation-2026-12-15.md`；证据 `acceptance/aliyun-deployment-2026-12-15/` |
| PETRI-SERVER-CLOUD-CUTOVER ✅ 2026-12-15 | petri-server 云端 protocol 接入：env 驱动 TLS/SNI/CA/token（`PETRI_KERNEL_EXECUTION_BACKEND` + `KERNEL_PROTOCOL_*`）+ 本地 `/api/kernel-protocol/{status,describe,capabilities,state,tasks}`（JSON/SSE）+ 宿主 echo 回调 + `local` 回退开关；经真实 petri-server 连云端跑通 DeepSeek smoke/tool_call/重启恢复/断线重连/401/回退/泄漏审计 | ✅ 已收口；文档 `docs/petri-server-cloud-cutover-2026-12-15.md`；证据 `acceptance/petri-server-cloud-cutover-2026-12-15/` |
| PETRI-SERVER-KERNEL-TOOLS-EXTEND ✅ 2026-12-15 | 宿主工具扩展并对齐云端目录：共享单源 `echo + workspace_list/find/search/read`（只读）；host-tools 真实执行 petri-server 工具（D9 权限/幂等/超时/取消/结构化错误、`context.projectId` 绑定、固定 `accessMode=read`）；危险工具不进目录；云端 release `b783a4ea5` 发布与回滚备份；真实 DeepSeek+workspace_read 云端往返/错误/权限拒绝/危险排除/状态/泄漏审计/本地回归全过 | ✅ 已收口；文档 `docs/petri-server-kernel-tools-extend-2026-12-15.md`；证据 `acceptance/petri-server-kernel-tools-extend-2026-12-15/` |
| PETRI-SERVER-KERNEL-TOOLS-POLICY ✅ 2026-12-15 | 工具策略与本地审批通道：目录 capability/risk 元数据单源；host-policy 最终门（只读 allow、写/执行默认 approval、deny 开关）；持久化审批服务（指纹/幂等/一次性消费/超时/取消/防篡改）+ `/api/kernel-protocol/approvals`；开放 `workspace_write`（write/R2/workspace-write）；云端 release `f0fab04eb` 发布与回滚备份；真实 DeepSeek 云端审批通过/拒绝/权限拒绝/取消/超时/重启恢复/泄漏审计全过 | ✅ 已收口；文档 `docs/petri-server-kernel-tools-policy-2026-12-15.md`；证据 `acceptance/petri-server-kernel-tools-policy-2026-12-15/` |
| HOST-SDK-PUBLIC-API-DRAFT ✅ 2026-12-15 | host-sdk 5+1 包 public API 草案（`host-protocol`/`host-tools`/`host-policy`/`host-runtime`/`host-run-state`/`host-sdk`）：exports、TS 签名、生命周期、配置注入、错误模型、protocol v1 兼容与 0.x→1.0；D1–D9 待拍板默认值 | ✅ 已落档（reference，草案 `89b44454a`）；文档 `docs/host-sdk-public-api-draft-2026-12-15.md` |
| HOST-SDK-H1 ✅ 2026-12-15 | host-protocol + host-run-state 抽取（0.1.0-preview.0，CJS + `.d.ts`，private）；protocol v1 wire core 收敛到 `kernel-sdk-ts/protocol.js`；Petri `kernel-protocol/client.js` 薄 shim；host-sdk 边界门禁并入 kernel-boundary-gates | ✅ 已收口（代码 `351ae1db3`）；HK 7/7、定向回归 46/46、边界 75/41/5 0 违规、冻结 schema 未改；文档 `docs/host-sdk-h1-protocol-run-state-2026-12-15.md`；证据 `acceptance/host-sdk-h1-2026-12-15/` |
| HOST-SDK-H2 ✅ 2026-12-15 | host-policy + host-tools 抽取（0.1.0-preview.0，CJS + `.d.ts`，private）：规则引擎/审批/执行准入、manifest v1/registry/10 工具通用 workspace 工具包/dispatcher；剥离 projects DB/G0/Express/`PETRI_*`；Petri `host-policy/approval/host-tools` 薄适配；host-sdk 边界门禁扩展 | ✅ 已收口（代码 `1dfe86c`）；HK 6/6、定向回归 52/52、边界 75/41/19 0 违规、冻结 schema 未改；文档 `docs/host-sdk-h2-policy-tools-2026-12-15.md`；证据 `acceptance/host-sdk-h2-2026-12-15/` |
| HOST-SDK-H3 ✅ 2026-12-15 | host-runtime 抽取（0.1.0-preview.0，CJS + `.d.ts`，private，driver 注入）：SQLite 迁移器/备份恢复 + runs/toolJobs/localEvents/approvals/idempotency/artifacts/audit 存储；剥离 better-sqlite3/Electron/petri-server/`PETRI_*`；host-sdk 边界门禁扩展 | ✅ 已收口（代码 `3d7d8a0`）；HK 7/7、定向回归 59/59、边界 75/41/30 0 违规、冻结 schema 未改；文档 `docs/host-sdk-h3-runtime-2026-12-15.md`；证据 `acceptance/host-sdk-h3-2026-12-15/` |
| HOST-SDK-H4 ✅ 2026-12-15 | host-sdk 组合包（0.1.0-preview.0，CJS + `.d.ts`，private）：装配 5 能力包/requiredFeatures/start-close 生命周期/兼容矩阵/API RC 契约；第二宿主最小 Web/HTTP + Fetch/SSE 独立 UI + node:sqlite driver（仅 host-* 公共入口）真实 protocol v1 loopback smoke | ✅ 已收口（代码 `19a54cda7`）；HK 4/4、定向回归 63/63、边界 75/41/34 0 违规、冻结 schema 未改；文档 `docs/host-sdk-h4-sdk-second-host-2026-12-15.md`；证据 `acceptance/host-sdk-h4-2026-12-15/` |
| HOST-SDK-H5 ✅ 2026-12-15 | API 1.0 冻结（5+1 包 1.0.0/兼容矩阵 `^1.0.0` current/`host-sdk.v1.freeze.json`/CHANGELOG）；Petri 纯宿主迁移（service 直连 host-protocol 公共入口、退役 client shim、approval 去内部依赖）；project skills 与技能文档归属盘点（Petri 宿主专用/迁去内核仓/共享）+ 过期状态清理 | ✅ 已收口（代码 `3274f703a`）；HK 4/4、定向回归 92/92、边界 75/41/34 0 违规、protocol v1 schema 未改；文档 `docs/host-sdk-h5-1.0-pure-petri-2026-12-15.md`、`docs/project-skills-ownership-2026-12-15.md`；证据 `acceptance/host-sdk-h5-2026-12-15/` |

> 外部/裁决保留：G-03 Java Runtime 不可用（源码就绪）、G-04 独立仓/npm publish 待 owner、G-07 完整安装包重打（G0 边界）、G-09 协议正式 v1 冻结待对外发布裁决、G-10 线上 Provider 实测待凭据/网络。

> **S5 收口（2026-12-15）**：G-02 参考 adapter `kernel-cli/adapters/openai-compatible.js`（请求映射/响应归一/usage/结构化错误不回显 apiKey/缺配置 `provider_config_missing`；注入 fetch 单测 + runtime 集成 tokens 19/7；CLI `--provider openai-compatible` 缺配置报错）；G-06 `orchestration/planner.js`（`planTaskOrchestration` 通用 planner prompt→JSON 提取→validateOrchestrationSpec；错误 invalid_plan/invalid_plan_payload/duplicate_subtask_id）+ CLI `--auto-plan`（mock 实测 parallel 1 subtask → echo:echo hello）；G-05 `scripts/kernel-packaged-layout-check.mjs` 模拟 `Resources/core/packages/{kernel,std}` 复制 79 文件 → petri-server 宿主相对 require 加载并 runtime completed；HK-01 `test/agent-kernel-sdk-s5.test.mjs` **5/5**、Golden **6/6**、边界 71 文件 0 违规、`closeout` 28/28；剩余 G-03/G-04/G-07/G-09/G-10 保持外部/待 owner。证据=`acceptance/agent-kernel-sdk-s5/`。

> **S6 收口（2026-12-15）**：用户裁决「先做下一批宿主 adapter 迁移」：env 耦合 `stream-stall-watchdog`/`tool-retry-policy` → kernel/model、kernel/task（显式 env 参数；旧路径注入 process.env 宿主薄 wrapper，kernel 零 process.env）；新建 `core/packages/kernel-adapters`（17 JS 文件）：providers 10 文件（含 10 provider 注册表）+ lib/{logger,ai-usage-helper} + storage/file-storage（kernel Storage port 契约）+ loop/run-persistence（db DI 工厂）+ stores/policy-observation-store（db DI 工厂）+ routing/tool-router（decision/route DI 工厂）；旧路径 12 个薄 shim + 5 个宿主薄 binder/wrapper；`scripts/kernel-adapters-boundary-check.mjs` adapter 边界门禁（17 文件 0 违规，负例注入 petri-server/express 必红）；kernel 边界 73 文件 0 违规；HK-01 `test/agent-kernel-sdk-s6.test.mjs` **6/6**、Golden **5/5**、受影回归 222/222 + 110/110、`closeout` 28/28；剩余深层宿主组合模块（tools-executor/loop-orchestrator post-turn·harness-integration 等）登记下一批（GAP ledger G-15）；对外独立仓/npm 发布仍未执行。证据=`acceptance/agent-kernel-sdk-s6/`。

> **S7 收口（2026-12-15）**：用户发令 S7-DEEP-HOST-MODULES：迁移 `harness-integration`（304→kernel-adapters/loop 工厂+21 行宿主 binder）、`post-turn`（444→adapter 工厂+22 行 lazy-db binder）、`result-files`（427→adapter/tools 工厂+binder）、`job-provenance`（59→adapter/tools 工厂+binder）、`tool-result-misc`（104→kernel/lib 纯模块+旧 shim）；adapter 边界 21 文件 0 违规、kernel 74 文件 0 违规；HK-01 `test/agent-kernel-sdk-s7.test.mjs` **5/5**、Golden **5/5**、S0–S7 HK 40/40、受影回归 75/75、`closeout` 28/28；剩余 G-16（tools-executor 核心/job-run-finalizer/agent-resilience/conversation-compaction/memory-vectors/approval host stores 等）登记下一批；对外发布仍未执行。证据=`acceptance/agent-kernel-sdk-s7/`。

> **S8 收口（2026-12-15）**：用户确认 S7 并同意继续推进：迁移 `approval/{trust-policy,tool-approval-policy,permissions,guest-permissions}`（dataPaths/dbMod/kernel contract 注入）+ `observability/incident-log`（db/normalize/logError/env 注入）+ `tools-executor/preflight`（script-host-languages/lifecycle 注入）共 6 模块/863 行 → `core/packages/kernel-adapters` 工厂 + 宿主薄 binder；adapter 边界 27 文件 0 违规、kernel 74 文件 0 违规；HK-01 `test/agent-kernel-sdk-s8.test.mjs` **5/5**、Golden **5/5**、S0–S8 HK **45/45**、受影回归 89/89、`closeout` 28/28；剩余 G-17（tools-executor 核心/job-run-finalizer/active-job/job-support/private-file-handlers/ssh-direct-cluster、agent-resilience、conversation-compaction、memory-vectors 等）登记下一批；对外发布仍未执行。证据=`acceptance/agent-kernel-sdk-s8/`。

> **S9 收口（2026-12-15）**：用户确认继续并开工 KERNEL-SDK-S9-REMAINING-HOST-MODULES：G-17 点名 11 模块/3,587 行（tools-executor 核心与 active-job/job-support/job-run-finalizer/private-file-handlers/ssh-direct-cluster、agent-resilience、conversation-compaction、memory-vectors、funnel-log/job-events）迁入 `core/packages/kernel-adapters` 工厂 + 宿主薄 binder；`_test` 26 键与旧导出面保持；adapter 边界 38 文件 0 违规、kernel 边界 74 文件 0 违规；HK-01 `test/agent-kernel-sdk-s9.test.mjs` **5/5**、Golden **5/5**、S0–S9 HK **50/50**、受影回归 355 pass/4 skip/0 fail、`closeout` 28/28；G-17 全部收口；外部 G-03/G-04/G-07/G-09/G-10 保持待 owner；对外发布未执行。证据=`acceptance/agent-kernel-sdk-s9/`。

> **S10 收口（2026-12-15）**：用户明确「可以打安装包、做好版本控制，但不需要发布」：以 `--publish never` 重打 macOS arm64 DMG `dist/Petri-0.0.7-arm64.dmg`（220,974,162B / sha256 `277493ea...`，buildSubject sourceCommit `5104fa3ff`）；用打包 Electron（`ELECTRON_RUN_AS_NODE=1`）实测真实 `Resources/core/packages/{kernel,kernel-adapters,kernel-cli,kernel-sdk-ts,std,shared-config}` 加载：kernel 0.2.0/contract 1/7 ports/runtime completed packaged-ok、SDK 1.0.0-preview.2、旧宿主薄 binder 可用；kernel 生态包落地 semver+CHANGELOG（kernel/adapters/cli 0.2.0、kernel-sdk 1.0.0-preview.2、`private:true`；kernel 版本读 package.json 单源）；HK 5/5、Golden 5/5、S0–S10 HK 55/55、边界 74/38 文件 0 违规、`closeout` 28/28；x64 DMG 交叉构建下载超时、NSIS 未在 macOS 构建（如实登记）；未执行对外发布。证据=`acceptance/agent-kernel-sdk-s10/`。

> **S11 收口（2026-12-15）**：用户完成 KERNEL-SDK-EXTERNAL-CONDITIONS 裁决并落地：G-03 用 Homebrew `openjdk@17`（17.0.19，链接 PATH）`javac` 编译 Java client + `kernel-cli --protocol` 实测 describe/run_task 通过；G-09 按裁决 B 新增 `sdk/protocol.v1.freeze.json`（`in-repo-frozen-preview`、`announced:false`、schema sha256 锁定、`major-only`）与 `sdk.PROTOCOL_V1_FREEZE`，版本保持 preview 不公告；G-10 按裁决 C 确认参考 adapter/CLI 缺配置 fail-closed（`provider_config_missing`），本地端点待用户提供、未执行网络 smoke；G-04 按裁决 A 确认不发布（private）。HK **4/4**、Golden **4/4**、S0–S11 HK **59/59**、边界 74/38 文件 0 违规、`closeout` 28/28；未执行对外动作。证据=`acceptance/agent-kernel-sdk-s11/`。

> **G-10 本地端点 smoke（2026-12-15）**：用户确认端点（本地 Petri DeepSeek 配置：`deepseek-chat`/`openai-compatible`/`https://api.deepseek.com`/`deepseek-flash`，凭据 `credential-store.get('deepseek')` 内存解密）：单次最小 `kernel-cli --provider openai-compatible --goal "Reply with the single word OK." --json --no-orchestrator --max-steps 2` → `exitCode=0/status=completed/steps=1/toolCalls=0/usage=294+2=296/792ms/output=OK`；key 未写文件/日志/shell/输出，临时 store 已清理；元数据证据=`acceptance/agent-kernel-sdk-g10-smoke/`；HK 2/2。

> **收尾整理（2026-12-15）**：按用户 5 项推进，不改行为/0 新依赖/不发布：①旧 shim/宿主 binder 清单 `docs/shim-retirement-ledger.md`（shared-backend 29 + helpers 27 shim + 24 binder，全部保留，期限 2027-03-31/2027-06-30 或 v2.0）；②`core/README.md` 三层结构 + 9 子包 README；③canonical JSON 单源（吸收 Date/depth guard）、公共 helper（truncate/getRecordAiUsage/usageArgs//models 选项）、常量单源（EMBEDDING_DIM/MODEL、DEFAULT_BASE_URL、SDK_VERSION）、复核 78 零引用导出收缩 60 个内部导出、清本机 pycache/旧 dist 缓存；④统一边界入口 `scripts/kernel-boundary-gates.mjs` + `test/kernel-boundary-gates.test.mjs`，合并 S6–S9 重复边界用例并接入 closeout；⑤归档索引 `docs/archive/checkpoints/closeout-2026-12-15.md`（阶段证据保留原位）。HK 5/5、Golden 5/5、S0–S11+G10 HK 61/61、边界 75/41 文件 0 违规、`closeout` 见收口提交。证据=`acceptance/closeout-cleanup-2026-12-15/`。

> **本地 protocol 回环验证（2026-12-15）**：新增独立进程 `scripts/kernel-protocol-loopback-server.mjs`（127.0.0.1，Bearer 鉴权、SSE 事件流、tool-result 回调、stateFile 持久化）与 petri-server 网络 client `core/petri-server/kernel-protocol/client.js`（不 require kernel）；复用冻结 protocol v1（schema sha256 未变）；E2E `test/kernel-protocol-loopback.test.mjs` **1/1**：鉴权拒绝/通过、t1 事件 seq 无缺口 + tool_call 本地执行回传（`tool:loopback-echo`）、export_state 持久化、重启查询与 `resumeTaskId` 继续、故障 proxy 断线重连（不丢事件/不重复 tool 回调）、`after=999` → 410 `events_unavailable`；token 零落盘/零打印；边界 75/41 文件 0 违规；`closeout` 见提交。证据=`acceptance/protocol-loopback-2026-12-15/`。

> **阿里云部署边界评审（2026-12-15）**：只读评审/方案落档，不操作阿里云资源：文档 [`aliyun-deployment-boundary-review-2026-12-15.md`](./aliyun-deployment-boundary-review-2026-12-15.md)（结论/nginx TLS+SSE 配置要点/双层鉴权与 token 轮换/模型服务器端密钥与 DeepSeek 出网约束/stateFile 备份与单实例 HA 边界/服务器 1.6GiB 资源与 Node24-systemd 选型/验收与回滚/风险未决项 D1–D9/分步部署方案）。
>
> **阿里云部署实施（2026-12-15）**：D1–D9 all_recommended 落地：文档 [`aliyun-deployment-implementation-2026-12-15.md`](./aliyun-deployment-implementation-2026-12-15.md)（服务器改动清单/启动回滚轮换/验收结果/限制）；证据 `acceptance/aliyun-deployment-2026-12-15/`（`ALIYUN-DEPLOYMENT-EVIDENCE.json`、`ALIYUN-DEPLOYMENT-EVIDENCE.md`、公开 CA `kernel-protocol-ca.crt`）；代码提交 `3c220d759` + `7242d51b0` + `03cface0f`。
>
> **petri-server 云端接入（2026-12-15）**：文档 [`petri-server-cloud-cutover-2026-12-15.md`](./petri-server-cloud-cutover-2026-12-15.md)（env 配置/本地路由/回退开关/验收/限制）；证据 `acceptance/petri-server-cloud-cutover-2026-12-15/`；真实 petri-server 经 TLS 云端端点跑通 SSE+tool_call/DeepSeek smoke/重启恢复/重连/401/回退；当前出口命中白名单无需改云端。
>
> **petri-server 内核工具扩展（2026-12-15）**：文档 [`petri-server-kernel-tools-extend-2026-12-15.md`](./petri-server-kernel-tools-extend-2026-12-15.md)（对齐目录/宿主 D9 守卫/云端更新与回滚/验收/限制）；证据 `acceptance/petri-server-kernel-tools-extend-2026-12-15/`；云端 release `b783a4ea5`（上一版 `03cface0f` 保留），真实 DeepSeek+`workspace_read` 往返与错误/权限/危险排除全过；危险写入/执行工具不在最小只读目录。
>
> **petri-server 工具策略/审批（2026-12-15）**：文档 [`petri-server-kernel-tools-policy-2026-12-15.md`](./petri-server-kernel-tools-policy-2026-12-15.md)（host-policy 最终门、持久化本地审批通道、指纹/一次性消费、开放 `workspace_write`、云端 release `f0fab04eb`/回滚）；证据 `acceptance/petri-server-kernel-tools-policy-2026-12-15/`；真实 DeepSeek 云端审批通过/拒绝/权限拒绝/取消/超时/重启恢复全过；`workspace_exec` 等仍关闭。
>
> **host-sdk H1（2026-12-15）**：文档 [`host-sdk-h1-protocol-run-state-2026-12-15.md`](./host-sdk-h1-protocol-run-state-2026-12-15.md)（`@petri/host-protocol` 0.1.0-preview.0 + `@petri/host-run-state` 0.1.0-preview.0，CJS + `.d.ts`；protocol v1 wire core 收敛 `kernel-sdk-ts/protocol.js`；Petri `kernel-protocol/client.js` 薄 shim；host-sdk 边界门禁并入 `kernel-boundary-gates`）；证据 `acceptance/host-sdk-h1-2026-12-15/`；HK 7/7、回环 E2E 2/2、受影响定向回归 46/46、边界 kernel 75 / adapters 41 / host 5 0 违规；冻结 schema 未改、0 新依赖、未发布；H2–H5 未开工。

> **host-sdk H2（2026-12-15）**：文档 [`host-sdk-h2-policy-tools-2026-12-15.md`](./host-sdk-h2-policy-tools-2026-12-15.md)（`@petri/host-policy` 0.1.0-preview.0 + `@petri/host-tools` 0.1.0-preview.0，CJS + `.d.ts`；规则引擎/审批/执行准入 + manifest/registry/通用 workspace 工具包/dispatcher；Petri `kernel-protocol/{host-policy,approval,host-tools}.js` 薄适配层）；证据 `acceptance/host-sdk-h2-2026-12-15/`；HK 6/6、受影响定向回归 52/52（含回环 E2E 2/2）、边界 kernel 75 / adapters 41 / host 19 0 违规；冻结 schema 未改、0 新依赖、未发布；H3–H5 未开工。

> **host-sdk H3（2026-12-15）**：文档 [`host-sdk-h3-runtime-2026-12-15.md`](./host-sdk-h3-runtime-2026-12-15.md)（`@petri/host-runtime` 0.1.0-preview.0，CJS + `.d.ts`，driver 注入 SQLite；迁移器/备份恢复 + runs/toolJobs/localEvents/approvals/idempotency/artifacts/audit 存储；边界门禁 host 30 文件）；证据 `acceptance/host-sdk-h3-2026-12-15/`；HK 7/7、受影响定向回归 59/59（含回环 E2E 2/2）、边界 kernel 75 / adapters 41 / host 30 0 违规；冻结 schema 未改、0 新依赖、未发布；H4/H5 未开工。

> **host-sdk H4（2026-12-15）**：文档 [`host-sdk-h4-sdk-second-host-2026-12-15.md`](./host-sdk-h4-sdk-second-host-2026-12-15.md)（`@petri/host-sdk` 0.1.0-preview.0 组合包 + `examples/web-host` 最小 Web/HTTP 第二宿主 + 独立 Fetch/SSE UI + node:sqlite driver；API RC 快照落档）；证据 `acceptance/host-sdk-h4-2026-12-15/`；HK 4/4、受影响定向回归 63/63（含回环 E2E 2/2）、边界 kernel 75 / adapters 41 / host 34 0 违规；冻结 schema 未改、0 新依赖、未发布；H5（1.0 冻结 + Petri 纯净版）未开工。

> **host-sdk H5（2026-12-15 · 最后一步）**：文档 [`host-sdk-h5-1.0-pure-petri-2026-12-15.md`](./host-sdk-h5-1.0-pure-petri-2026-12-15.md)（5+1 host 包 1.0.0 仓内冻结：兼容矩阵 `^1.0.0` current + `host-sdk.v1.freeze.json` + CHANGELOG；Petri 纯宿主：service 直连 `@petri/host-protocol` 公共入口，退役删除旧 client shim，approval 去 host-policy/lib 内部依赖，行为不变；两宿主共用 host 契约断言）与 [`project-skills-ownership-2026-12-15.md`](./project-skills-ownership-2026-12-15.md)（skills/文档归属盘点 + 过期状态清理）；证据 `acceptance/host-sdk-h5-2026-12-15/`；HK 4/4、定向回归 17 文件 92/92（含回环 E2E 2/2、第二宿主 smoke、技能契约）、边界 kernel 75 / adapters 41 / host 34 0 违规；protocol v1 冻结 schema 未改、0 新依赖、未发布/未建仓/未操作阿里云；包保持 private，对外发布/独立仓待 owner 另裁。

## 4. 稳定与精确（工程硬要求）

1. **契约版本化**：semver；破坏性改动只进大版本；兼容矩阵 + 弃用策略。
2. **能力自描述 + 协商**：capability descriptor；缺能力明确降级或报错，不静默。
3. **外部依赖全走 adapter**：每个 adapter 配契约测试；内核不得直接依赖宿主实现。
4. **eval 门禁**：golden 集 + 回归基线进发版/回归门禁（成功率、成本/任务、P95、误报率），退化即拦。
5. **证据链默认开**：来源链/事件/trace/审计在 SDK 路径默认可用且脱敏。

## 5. 可迁移性与模型无关

- 能迁的是决策内核 + 记忆；文件、屏幕、网络属于宿主现场。条件：内核零宿主依赖、状态可导出导入（schema 版本化+迁移器）、能力协商降级、模型层解耦、凭据跟人走、宿主协议统一。
- 模型无关：provider 抽象不挑供应商，但认能力档位（capability 画像，按能力路由或降级）。

## 6. 非范围与红线

- 本文件是规划不是开工授权；S0 起须逐包发令、按 `WORK-PACKAGE-LAUNCH-CHECKLIST` 占串行槽位。
- 单一真源（G5）：抽包后 petri-server 不得保留第二份实现；同一套 Golden / 契约测试跨宿主跑。
- 不新增产品级依赖；不改既有裁决；不翻观感项；G1+（Provider 矩阵 / 公证签名 / GA / 远程发布）不碰。
- Petri 私有提示词 / 人设、凭据与审批安全边界必须参数化，不得泄漏或弱化进 SDK；对外发布 / 分发须 owner 发令。
- 不做账号/计费/多租户/云托管/UI；不造第二套 executor/Job/Artifact/Workflow/Loop/项目状态真值。

## 7. 依赖、风险与裁决点

- **依赖**：UPG-P0-01 … P2-04 已全部收口；S0 先批后 S1 起逐包发令。
- **风险登记**：
  1. 隐式宿主耦合（DB/Express/Electron/全局单例/路径）导致抽包后行为漂移 → S0 逐项审计 + 零宿主依赖 lint + 同套 Golden 回归；
  2. state schema 漂移/迁移失败 → 版本化 + 迁移器 + 导出导入往返测试；
  3. 私有提示词/凭据/审批边界泄漏进 SDK → 参数化 + 安全回归（脱敏/越权/审计）；
  4. 打包路径（asar/extraResources/core/packages）解析断裂 → packaged 路径回归测试；
  5. 真实 Provider 验证依赖外部网络/凭据（非 G1+ 矩阵）→ 条件未到位时如实降级 mock 并在证据中登记；
  6. 范围膨胀（S3 对外发布）→ 按包发令、对外发布单独裁决。
- **S0 需 owner 确认的裁决点**：内核首批抽取边界（是否含编排/记忆/学习闭环）、ports 命名与协议形态、状态 schema 版本号、S2 真实 Provider 凭据/网络条件、是否允许新增构建/测试工具（默认不加依赖）。

## 8. 完成语义

- **本档**：规划细化 + S0–S11 全部收口 + G-10 本地端点 smoke 实测通过 + 收尾整理 + 本地 protocol 回环验证 + 阿里云部署边界评审 + 阿里云部署实施 + petri-server 云端接入 + 内核工具扩展 + 工具策略/本地审批通道 + host-sdk 草案与 H1/H2/H3/H4/H5（host-protocol/host-run-state/host-policy/host-tools/host-runtime/host-sdk 1.0.0 仓内冻结 + Petri 纯宿主迁移 + 第二宿主 Web smoke + skills 归属盘点，仓内 SDK + 缺口补强 + 宿主 adapter/深层模块迁移 + 安装包重打/版本治理 + 外部条件裁决落地 + 阿里云 protocol server 实机部署/验收 + petri-server 云端接入 + 只读 workspace 工具对齐 + 写工具审批开放 + host-protocol/host-run-state 0.x 抽取，2026-12-15）；对外独立仓/npm 发布未执行。各子包开工须按 `WORK-PACKAGE-LAUNCH-CHECKLIST` 占串行槽位、HK-01 红绿先行、定向测试 + closeout + 证据落 `acceptance/` + 六件套回写。
- **S0 DoD**：§3.1 八项交付物齐备并可复核；不改运行时代码；证据落盘；S1 清单/契约/门禁/风险获 owner 发令后进入 S1。

G0 永久 maintained · G1 进行中（六序按令推进）。
