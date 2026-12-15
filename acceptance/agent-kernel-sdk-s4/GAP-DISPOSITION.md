# KERNEL-SDK 缺口处置台账（S3 收口后 → S4/S5/外部）

- 来源：`acceptance/agent-kernel-sdk-s3/S3-EVIDENCE.md` §5 如实缺口；用户 2026-12-15 指令「继续」。
- 原则：可补的排入 S4/S5 并执行；对外独立仓/npm 发布、真实外部条件项保持待 owner/外部条件，不伪造。

| ID | 缺口 | 分类 | 处置 | 状态 |
| --- | --- | --- | --- | --- |
| G-01 | 首批仅抽 loop×8+redaction+harness×3；providers/tools-executor/loop-orchestrator 等宿主耦合模块留宿主 | 首批未抽出的模块 | S4 二批抽取 30 文件/3,022 行（model/policy/agent/memory/task/loop.lib pure），旧路径薄 shim；env 耦合 2 文件留宿主 | ✅ S4 已收口 |
| G-02 | 真实 Provider 未联网/凭据实测，CLI 仅 mock provider | 能力/外部条件 | S5 加 OpenAI-compatible 参考 adapter（injectable fetch 契约测试 + runtime 集成，不发真实网络请求）；真实线上调用仍 external-blocked（G-10） | ✅ S5 已收口（参考 adapter）；线上 G-10 外部阻塞 |
| G-03 | Java client 因本机无 Java Runtime 未编译/运行 | 客户端/环境 | S11 按裁决：Homebrew `openjdk@17`（17.0.19）链接 `/opt/homebrew/bin` 后，`javac` 编译 `PetriKernelClient.java` + `kernel-cli --protocol` 实测 describe/run_task 通过（`ok:true`/`@petri/kernel`/`echo:echo java s11`）；S3 Java 测试由 skipped 转实际通过 | ✅ S11 已收口 |
| G-04 | 独立仓 / npm publish / 对外分发未执行 | 发布/裁决 | S11 按裁决 A 确认：不发布、不建独立仓、保持 `private: true`；未执行任何对外动作 | 确认（不发布） |
| G-05 | packaged 路径仅配置/源码断言（electron-builder + afterPack），未验证加载 | 门禁/验证 | S5 加模拟 `Resources/core/{packages/kernel,packages/std}` 布局加载测试（复制包→require→describe/runtime 最小跑通，71 内核文件 + std） | ✅ S5 已收口 |
| G-06 | 模型自动规划 subtasks（LLM planner）未启用，编排 spec 由宿主提供 | 能力 | S5 加 `orchestration/planner.js`（ModelProvider 生成/解析/校验 plan）+ CLI `--auto-plan`（mock 实测驱动编排） | ✅ S5 已收口 |
| G-07 | 完整安装包未重打（DMG/NSIS） | 打包/外部条件 | S10 已重打 macOS arm64 完整 DMG（`dist/Petri-0.0.7-arm64.dmg`，220,974,162B，sha256 `277493ea...`，`--publish never`）并实测真实 `Resources/core/packages/...` 加载（Electron RUN_AS_NODE → completed/packaged-ok）；x64 交叉构建下载超时、NSIS 未在 macOS 构建 | ✅ S10 已收口（macOS arm64 DMG） |
| G-08 | 旧路径薄 shim 保留（兼容层） | 兼容策略 | 非债务：≤4 行 re-export，同一模块对象断言；后续大版本可再评估移除 | 保留 |
| G-09 | 协议 v1 为预览（当前 SDK 1.0.0-preview.2），正式 v1 冻结未公告 | 版本/裁决 | S11 按裁决 B：新增 `sdk/protocol.v1.freeze.json`（`in-repo-frozen-preview`、`announced:false`、`breakingChangesPolicy:major-only`、schema sha256 锁定）、`sdk.PROTOCOL_V1_FREEZE` 导出、README/CHANGELOG 登记；版本保持 preview，不对外公告 | ✅ S11 已收口（仓内冻结 preview） |
| G-10 | 真实线上 Provider / 公网场景测试 | 外部条件 | 裁决 C 已用本地 Petri DeepSeek 配置（profile `deepseek-chat`/`openai-compatible`/`https://api.deepseek.com`/`deepseek-flash`；`credential-store.get('deepseek')` 内存解密）跑通单次最小 `kernel-cli --provider openai-compatible` smoke：`completed`、steps 1、usage 294/2（total 296）、792ms、output `OK`；key 未落盘/未输出 | ✅ G-10 已收口 |
| G-11 | env 耦合 stream-stall-watchdog / tool-retry-policy | 宿主 adapter | S6 迁入 kernel/model、kernel/task，改为 env 参数注入；旧路径保留注入 process.env 的宿主薄 wrapper；kernel 零 process.env | ✅ S6 已收口 |
| G-12 | providers / logger / ai-usage-helper / 文件存储 | 宿主 adapter | S6 新建 `core/packages/kernel-adapters`：providers 10 文件 + lib 2 + storage/file-storage 1；旧路径 12 个薄 shim 同源；adapter 边界门禁（17 文件 0 违规+负例红） | ✅ S6 已收口 |
| G-13 | db 耦合 run-persistence / policy-observation-store | 宿主 adapter | S6 改为 kernel-adapters 工厂（注入 db/logError 等），旧路径薄宿主 binder（惰性注入 db）；行为/锚点回归通过 | ✅ S6 已收口 |
| G-14 | route/decision 耦合 tool-router | 宿主 adapter | S6 改为 kernel-adapters 工厂（注入 askDecision/thresholdForPoint/getPointRuntime/env），旧路径薄 binder 保持 env/热调阈值行为 | ✅ S6 已收口 |
| G-15 | 深层宿主组合模块（tools-executor、loop-orchestrator post-turn/harness-integration、agent-resilience、conversation-compaction、memory-vectors、approval host stores 等） | 宿主组合 | S7 已迁移 harness-integration/post-turn/result-files/job-provenance/tool-result-misc；其余见 G-16 | 部分收口（S7） |
| G-16 | 剩余深层宿主模块：tools-executor 核心（966）+ active-job/job-run-finalizer/job-support/preflight/private-file-handlers/ssh-direct-cluster、agent-resilience、conversation-compaction、memory-vectors、approval/{permissions,guest-permissions,trust-policy,tool-approval-policy}、observability/incident-log 等 | 宿主组合 | S8 已迁移 approval 策略/权限 4 模块 + incident-log + preflight；其余见 G-17 | 部分收口（S8） |
| G-17 | 剩余深层宿主模块：tools-executor 核心（966）+ active-job/job-support/job-run-finalizer/private-file-handlers/ssh-direct-cluster、agent-resilience、conversation-compaction、memory-vectors、observability/{funnel-log,job-events} 等 | 宿主组合 | S9 已全部迁入 kernel-adapters 工厂 + 宿主薄 binder（11 模块 / 3,587 行）；边界 kernel 74/adapters 38 文件 0 违规；HK 5/5、Golden 5/5、S0–S9 HK 50/50、受影回归 355 pass/4 skip/0 fail；process-lifecycle/路由/配置装配留宿主薄依赖（非 G-17 点名） | ✅ S9 已收口 |

G0 永久 maintained · G1 进行中（六序按令推进）。
