# Host SDK 1.0 后续优化规划（分阶段 · 2026-12-15）

- **文档 ID**：`HOST-SDK-POST-1.0-OPTIMIZATION-PLAN-2026-12-15`
- **状态**：`reference`（2026-12-17 `BLUEPRINT-CLEANUP-2026-12-17` 归位：P0–P3 各包已全部收口，**仅剩 SEC-1 hold（公网证书/域名等外部条件，不做云上变更）与 PROTO-2 wait_feedback（等 protocol v1 反馈，未启动）** 两项挂待裁决，不占排队；docs-only 不改 protocol v1 冻结 schema、不 npm publish/建独立仓）。
- **执行进度（2026-12-15）**：P0 OBS-1 已收口（代码 `9973fa964`，见 `docs/obs-1-observability-audit-foundation-2026-12-15.md`）；EVAL-1 已收口（代码 `638902c8f`，见 `docs/eval-1-host-sdk-gate-2026-12-15.md`；真实模型小样本默认关闭、待 owner Q2 拍板）；REL-1 已收口（代码 `2640854e2`，见 `docs/rel-1-host-sdk-version-pin-canary-rollback-2026-12-15.md`；云上灰度/回滚未执行、需逐项发令）；TOOL-1 已收口（代码 `64390fbcd`，见 `docs/tool-1-workspace-replace-open-2026-12-15.md`）；TOOL-2 已收口（代码 `207039367`，见 `docs/tool-2-workspace-exec-background-2026-12-15.md`；Q3 拍板四工具统一 R3+destructive+显式审批）；ORCH-1 已收口（代码 `e193aeebf`，见 `docs/orch-1-protocol-task-orchestration-2026-12-15.md`；Q4 拍板 `payload.orchestration` → Task API 5 模式）；ORCH-2 已收口（代码 `e7eeb55d8`，见 `docs/orch-2-swarm-extension-2026-12-15.md` + ADR；Q5 路线 A swarm 扩展）；PKG-1 已收口（代码 `2859ebc7c`+`ccfc818ec`，CI run `49540280098`，见 `docs/pkg-1-packaging-x64-dmg-windows-nsis-2026-12-15.md`；Q7 路线 A build-only）；HA-1 已收口（代码 `1374af4dd`，见 `docs/ha-1-active-passive-ha-2026-12-15.md`；Q8 主备 + 独占状态卷，仅本地/方案，云上 quote_first）；SEC-1 hold（保持内部 CA，不做云上变更）；PROTO-2 wait_feedback 未启动。
- **基线**：`bdd7d5680`（HOST-SDK-H5 收口）。5+1 host 包 `1.0.0` 已仓内冻结（`host-sdk.v1.freeze.json`，全部 `private: true`）；protocol v1 schema SHA-256 `ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483` 冻结；Petri 已走纯宿主公共入口；阿里云 protocol server 已按单实例、内部 CA、静态 token 部署；打包已验证 macOS arm64 DMG，x64 DMG/Windows NSIS 未验证。
- **依据文档**：`docs/host-sdk-public-api-draft-2026-12-15.md`（§9 D1–D9、协议/兼容/兼容矩阵）、`docs/aliyun-deployment-boundary-review-2026-12-15.md`、`docs/aliyun-deployment-implementation-2026-12-15.md`、`docs/petri-server-kernel-tools-policy-2026-12-15.md`、`docs/general-agent-sdk-notes-2026-12-15.md`（并发 WIP 讨论稿，仅参考不修改）、`core/packages/kernel/orchestration/task-api.js`、`core/shared-backend/kernel-protocol-tools.js`、`scripts/kernel-protocol-loopback-server.mjs`。

## 1. 目标与原则

把 H1–H5 的「仓内可复用宿主 SDK + 单实例 protocol server」推进到可扩展、可度量、可发布（仍按 owner 发令）的版本，同时保持本地主权、可审计、证据自证：

- **契约先行**：protocol v1 冻结 schema 不改；host-sdk 1.x 只做可选字段/新能力/新 feature，破坏性变更进入 2.0（冻结记录的弃用策略：≥2 minor、≥90 天、需替代）。
- **小步可回滚**：每个工作包独立 HK-01、定向回归、closeout、证据；每次发布有版本 pin、灰度、回滚路径。
- **单源真相**：工具目录 `core/shared-backend/kernel-protocol-tools.js`、宿主工具包、审批与审计记录不造第二套。
- **默认不新增加依赖**：新依赖/外部采购/公网证书/云上变更逐项等 owner 发令。
- **优先级**：P0（先决基座、安全默认）→ P1（核心能力与协议接线）→ P2（分发与部署加固）→ P3（协议演进与高级能力）。依赖未满足的条目不强行开工。

## 2. 阶段与工作包总览

| 优先级 | 工作包 ID | 目标 | 前置依赖 | 主要影响面 |
| --- | --- | --- | --- | --- |
| P0 | OBS-1 可观测与审计基座 | 统一任务/工具/协议/审批的日志字段、指标、成本账本与告警基线 | 无（基于现有事件/审计） | protocol server、host-sdk 宿主适配、Petri 协议路由、部署 |
| P0 | EVAL-1 Eval 门禁与性能/成本基线 | 发布前机械评估门 + 性能/Token/成本基线；结果可复现、可对比 | OBS-1（指标/成本口径） | test/closeout 门、scripts、评估集、protocol server |
| P0 | REL-1 版本 pin / 灰度 / 回滚 | 版本固定与校验、灰度放量、回滚演练标准化 | EVAL-1 | 部署 runbook、nginx/systemd、发布脚本 |
| P1 | TOOL-1 工具开放第一批（`workspace_replace`） | 在审批/权限/审计下安全开放精确替换 | OBS-1、EVAL-1；审批通道现有基座 | 目录、host-tools 回调、Petri 宿主、策略测试 |
| P1 | TOOL-2 工具开放第二批（`workspace_exec` 及后台进程） | 受控执行命令 + 后台进程生命周期，跨平台边界明确 | TOOL-1、OBS-1、审批/审计 | 目录、host-tools 进程适配、沙箱/策略、跨平台测试 |
| P1 | ORCH-1 协议化编排接线（protocol server → Task API） | protocol `run_task` 可选编排字段接入 `createTaskApi().runTask`，保持 v1 兼容 | OBS-1、EVAL-1；protocol v1 冻结约束 | loopback server、protocol 路由/事件、host-sdk 事件桥、测试 |
| P2 | PKG-1 打包补齐（x64 DMG / Windows NSIS） | 两个未验证平台产物可构建、可启动、可回滚 | REL-1；构建机/网络/签名外部条件 | build 配置、CI/本地构建、验收脚本 |
| P2 | SEC-1 公网证书替换内部 CA | 正式域名 + 公共/受信证书 + 自动续期；客户端移除仓内 CA 依赖 | 外部域名/DNS/证书（owner 裁决）；云上变更需授权 | nginx、证书、客户端 TLS 配置、部署 runbook |
| P2 | ORCH-2 蜂群（swarm）缺口 | 评估并落地多 Agent 派发/汇总；明确是否可基于 Task API 组合或需协议 v2 | ORCH-1、EVAL-1、OBS-1 | kernel orchestration、protocol 事件/契约、host-sdk 状态机 |
| P3 | HA-1 多副本高可用 | 外置状态/锁/游标协调，支持多副本或主备；替换单进程/单 stateFile 假设 | OBS-1、REL-1；架构与成本裁决 | protocol server 状态层、存储、部署 |
| P3 | PROTO-2 协议 v2 | 基于 v1 反馈定义破坏性/扩展性需求、v2 schema 与双版本迁移 | ORCH-1/2、TOOL-1/2、OBS-1 反馈 | protocol schema/兼容矩阵、host-sdk 2.0、kernel-sdk clients |

## 3. 分阶段详述

### P0 — 可观测、评估与发布安全网

#### OBS-1 可观测与审计基座（P0）
- **范围**：为 protocol server 与宿主桥接统一 `traceId/taskId/toolCallId/approvalId` 贯穿日志；记录任务耗时、工具耗时/失败码、审批结果、SSE 断线重连、token/费用估算；输出可机读指标（文件/标准输出即可，默认零新依赖）与健康/告警阈值；保留现有审计事件与 `host-runtime.audit` 语义，不新造第二真相。
- **约束**：不改冻结 protocol v1 schema；如需新事件字段以可选字段或宿主本地观测承载；日志脱敏（token/key 不落盘/不输出）。
- **验收**：回环/第二宿主/Petri 真实路径均能按 `taskId` 关联日志与指标；负测不泄漏 secret；`OBS-1` 契约测试 + 定向回归 + 边界门禁。
- **依赖**：无；EVAL-1/REL-1/TOOL-*/ORCH-* 依赖其口径。

#### EVAL-1 Eval 门禁与性能/成本基线（P0）
- **范围**：建立可重复的发布前评估集（协议握手/任务流/工具回调/审批/取消/重连/恢复 + 可选真实模型小样本），记录成功率、延迟、输入/输出 token、成本；形成基线 JSON 与阈值门，接入发布前检查与 `closeout` 可选项（不替代既有 closeout 必跑门）；失败/超预算阻断发布。
- **约束**：模型凭据只从环境/密钥注入；评测脚本不把密钥写入日志/仓库；新依赖默认不加（先基于 Node 内置与现有脚本）；真实模型评估按 owner 授权与成本预算运行。
- **验收**：基线可复现（同一 commit/Node 版本/协议 schema SHA）；阈值门红/绿样本；报告落 `acceptance/` 或指定证据目录；性能/成本数字与 OBS-1 口径一致。
- **依赖**：OBS-1。**拍板点**：真实模型评测是否允许、成本上限、评估集范围。

#### REL-1 版本 pin / 灰度 / 回滚（P0）
- **范围**：把现有 runbook 固化为可执行/可检查流程：代码 commit/tag、Node 绝对路径版本、protocol schema SHA、host-sdk freeze 记录校验；灰度放量（小流量/白名单 → 全量）；服务/客户端版本回滚与 state 快照回滚演练；发布记录与回滚演练证据。
- **约束**：不引入自动发布到公网；云上操作需逐项发令；回滚必须可验证（服务进程、nginx、state 保留/恢复）。
- **验收**：pin 校验脚本可在启动前 fail-closed；灰度/回滚演练记录（含恢复后任务/state 保留）；与 `aliyun-deployment-implementation-2026-12-15.md` §4 现有流程对齐。
- **依赖**：EVAL-1（发布门）。

### P1 — 能力开放与协议化编排

#### TOOL-1 `workspace_replace` 开放（P1）
- **现状**：目录 `core/shared-backend/kernel-protocol-tools.js` 已有 `echo` + 只读 workspace 工具 + 经审批的 `workspace_write`；`workspace_replace` 及执行类仍在「危险/执行类不在目录」名单中。通用 `@petri/host-tools` 已有完整 10 工具包（含 replace/exec/background/process）。
- **范围**：把 `workspace_replace` 加入协议目录（带 capability/riskTier/审批元数据），宿主回调映射到 host-tools dispatcher 的既有实现；要求先读后替换指纹/幂等/审批/超时/取消，路径逃逸与敏感路径拒绝；Petri 侧路由/审批 UI/证据复用现有 `protocol_approval` 通道。
- **验收**：审批通过/拒绝/超时/取消/幂等重放/路径逃逸/并发修改失败/审计留痕全测；`workspace_replace` 单工具与协议 E2E；不改冻结 schema。
- **依赖**：OBS-1、EVAL-1；审批/目录测试基座现有。

#### TOOL-2 `workspace_exec` 与后台进程（P1）
- **范围**：分两步：① `workspace_exec` 前台受控命令（cwd 限定 workspace root，超时、输出上限、退出码/信号、进程树终止、环境变量白名单）；② `workspace_exec_background` / `process_status` / `process_stop` 生命周期与 job 记录（`host-runtime.toolJobs`）。先在 macOS/Linux 完整验证，Windows 按 D4 子集实测后再声明支持。
- **安全默认**：执行类高风险（建议 R3/destructive 或显式审批 + 策略收紧只能变严不能放宽）；默认禁危险环境/敏感段（`.git/.ssh/.env` 等）与路径逃逸；命令参数/结果脱敏与输出截断；幂等/取消/超时语义明确。
- **验收**：跨平台定向测试（macOS/Linux；Windows 子集如未实测则不在发布说明写全支持）；审批/拒绝/超时/取消/孤儿进程回收/背景任务查询与停止；审计/成本/日志可追。
- **依赖**：TOOL-1、OBS-1、EVAL-1；需 owner 确认默认风险档/审批语义。

#### ORCH-1 协议化编排接线（protocol server → Task API）（P1）
- **现状**：`core/packages/kernel/orchestration/task-api.js` 已实现 5 种模式（`chain` / `route` / `parallel` / `orchestrator-workers` / `evaluator-optimizer`）与 limits/conflictPolicy/trace；`scripts/kernel-protocol-loopback-server.mjs` 的 `executeTask` 仍直接调用 `kernel.runtime.runAgentTask`，未走 Task API。protocol v1 `payload` 是开放 object（schema 不改），但新增语义需契约与能力协商。
- **范围**：在 protocol `run_task` 的 `payload` 中定义可选的编排请求（mode/subtasks/limits 等），服务端在能力声明中标识支持（如可选 feature，具体名以设计评审为准），处理失败/取消/超时/事件映射与 usage/trace 汇总；未提供编排字段时保持现有单任务路径行为完全不变；客户端旧版本可忽略未知字段/按能力协商 fail-closed。
- **风险控制**：不改变 v1 任何既有字段语义；若需要新增事件类型或审批回调扩展，不硬塞进 v1，留待 PROTO-2；编排产生的子任务成本/步数限额、工具权限继承按最小权限收紧。
- **验收**：5 模式各有契约/回环/心跳/取消/失败传播测试；旧客户端兼容回归；事件序列与审计可追；schema SHA 不变；host-sdk 事件桥正确消费。
- **依赖**：OBS-1、EVAL-1。**拍板点**：编排字段命名/feature 能力名、预算与并发上限默认值。

#### ORCH-2 蜂群（swarm）缺口（P2，与 P1 编排衔接）
- **现状**：只读核对结论为「未实现 swarm」；现有仅 Task API 的 5 种子 Agent 编排模式，协议层尚未接线；`docs/general-agent-sdk-notes-2026-12-15.md` 已将蜂群列为讨论项。
- **范围**：先出设计/ADR 判定是否能用 `orchestrator-workers`/`parallel` 组合满足蜂群需求（动态子 Agent 生成、角色/任务分配、汇总与冲突策略、预算/终止条件、可审计血缘）；若需要新协议事件/控制语义，则明确放 PROTO-2；若不是，则作为 ORCH-1 的扩展子任务实现并补齐测试。
- **验收**：设计评审结论 + HK 测试（派发/汇总/失败重试/预算耗尽/取消/审计血缘）；不得把未实现的 swarm 写成已支持。
- **依赖**：ORCH-1、OBS-1、EVAL-1。

### P2 — 分发与部署加固

#### PKG-1 打包补齐（x64 DMG / Windows NSIS）（P2）
- **现状**：S10 已验证 macOS arm64 DMG 与真实 packaged 加载；x64 DMG 下载超时、Windows NSIS 受 macOS 构建环境限制未完成（见 `agent-kernel-sdk-plan` S10 记录）。
- **范围**：准备可用构建环境/CI 或本机交叉构建条件，产出 x64 DMG 与 Windows NSIS；验证启动、核心流程 smoke、升级/卸载/版本号/发布说明；签名/公证按 G1 可选非硬门处理（未签不翻 `supported`、不伪造证据、限制写进发布说明）；不自动发布。
- **验收**：两平台实机/CI 证据（构建哈希、启动日志、冒烟用例）；打包后 `Resources/core/packages` 加载与 protocol 客户端 smoke；已知限制如实记录。
- **依赖**：REL-1；外部条件=构建机/网络/可能的新构建工具（新依赖需 owner 裁决）。

#### SEC-1 公网证书替换内部 CA（P2）
- **现状**：阿里云当前使用内部 CA + `.internal` SNI + 来源 IP 白名单；客户端需分发仓内 CA 证书；证书 2029-03-19 到期需人工续签（见 `aliyun-deployment-implementation-2026-12-15.md` §5）。
- **范围**：有正式域名后配置公网 DNS，申请 ACME/云证书（优先复用服务器现有证书体系），nginx 443 独立 SNI 替换证书与域名，配置自动续期与到期监控；客户端移除对仓内 CA 的硬依赖（保留可选自定义 CA 能力），更新部署 runbook/负测（无 token 401、错域名/证书失败、续期后平滑 reload）。
- **约束**：域名/DNS/云资源/nginx 变更属于云上操作，须 owner 明确授权逐项执行；不直接公网暴露 47890。
- **验收**：公网证书链校验（`ssl_verify=1`）、SNI/白名单生效、续期演练、客户端配置文档更新；回滚到内部 CA 路径明确。
- **依赖**：外部域名/证书（owner 裁决）；OBS-1/REL-1。

### P3 — 高可用与协议演进

#### HA-1 多副本高可用（P3）
- **现状**：protocol server 为单进程单写者、单 `stateFile`，无跨副本锁；明确禁止多副本共享 NFS stateFile；当前为 systemd 自动重启而非 HA。
- **范围**：先做架构取舍（外置事件日志/状态库如 SQLite 单写者+锁、Postgres/Redis Stream；或主备+独占状态卷），再实现状态抽象、任务/事件游标协调、在途工具回调/幂等/审批跨实例一致性、故障切换与恢复演练；同时保持单实例模式可降级运行。
- **验收**：双副本/主备故障注入测试（切换不丢事件/不重复工具执行/幂等保持/审批不重复消费）；容量与成本评估；回滚到单实例方案明确。
- **依赖**：OBS-1、REL-1；外部资源与成本需 owner 裁决；可能引入新依赖/外部服务，需单独审批。

#### PROTO-2 协议 v2（P3）
- **范围**：汇总 v1 运行反馈（编排/swarm 所需事件与控制语义、审批回调/更新的输入、HITL 提问、流式产物、鉴权短期令牌/轮换、取消/恢复语义、可观测字段），形成 v2 设计 RFC 与新 schema（**不改 v1 schema 与 freeze 文件**）；定义能力协商/双版本兼容矩阵、host-sdk 2.0 重大版本升级路径、弃用窗口与迁移说明；kernel-sdk TS/Python/Java 客户端同步评估。
- **验收**：面向 v1 冻结约束的缺口清单；v2 schema 与 freeze 记录（单独文件）；双版本服务端/客户端契约测试；host-sdk 2.0 breaking 变更按冻结弃用策略审批后发布（发布仍需 owner 发令）。
- **依赖**：ORCH-1/ORCH-2、TOOL-1/TOOL-2、OBS-1；v2 不应在缺乏真实反馈前抢先冻结。

## 4. 依赖关系（简图）

```
OBS-1 ──► EVAL-1 ──► REL-1 ──► PKG-1 (打包/发布)
  │          │           │
  │          ├──► TOOL-1 ──► TOOL-2
  │          ├──► ORCH-1 ──► ORCH-2
  │          └──► SEC-1（另需外部域名/证书授权）
  ├──► HA-1（另需存储/成本/架构裁决）
  └──► PROTO-2 ◄── ORCH-1/2 + TOOL-1/2 的反馈
```

## 5. 跨阶段验收与治理门

- 每个工作包：HK-01 红绿先行；定向测试 + 相关 E2E（回环/第二宿主/Petri 路由）；`kernel-boundary-gates` 0 违规；`docs:check` / `ui:audit:check` / `quality:knip:check` / `gate:code-size` / lint 台账无新增；`closeout` 全绿；证据落 `acceptance/<包>/`；plan/roadmap/handoff/audit、registry/readings、impact-map 回写。
- 冻结守护：`protocol.v1.schema.json` SHA-256 不变且与 `protocol.v1.freeze.json` 一致；`host-sdk.v1.freeze.json` 的 exports 不改（1.x 只加可选/新 feature）；`host-*` 包保持 `private: true`。
- 对外动作：npm publish、独立仓、公网 DNS/证书变更、云上发布/配置修改、新依赖或外部采购，逐项等待 owner 明确发令；不得由本规划自动推断授权。
- 证据边界：定向通过不表述为全量通过；`pending_human_eye` 不代签；未实测平台/能力不写成已支持。

## 6. 风险与待决问题（需 owner 拍板）

| ID | 问题 | 影响 | 建议 / 拍板点 |
| --- | --- | --- | --- |
| Q1 | 先开哪个工作包 | 串行槽位 | 建议首个工作包 OBS-1（或 OBS-1+EVAL-1 合并为首包，视 owner 发令）；它解锁其余门禁与安全基线 |
| Q2 | 真实模型 eval 的成本与凭据范围 | EVAL-1 阈值/评估集 | 明确允许的模型端点、调用预算、是否纳入发布门 |
| Q3 | 执行类工具默认风险档/审批策略 | TOOL-2 安全默认 | 建议默认要求显式审批且不可由任务权限绕过；Windows 先不宣称完整支持（D4） |
| Q4 | 编排字段/能力名与预算默认值 | ORCH-1 协议兼容 | 建议以可选 payload 字段 + 能力声明 + 默认限额，不经 v1 schema 改动 |
| Q5 | swarm 的定位 | ORCH-2/PROTO-2 范围 | 先设计 ADR；能用 Task API 组合则实现为扩展，否则纳入 v2 |
| Q6 | 公网域名/证书与云上变更授权 | SEC-1 是否可开工 | 域名归属/DNS/证书方式 + 逐项授权 |
| Q7 | x64 DMG/Windows NSIS 的构建环境与工具 | PKG-1 外部条件 | 可用构建机/CI、可接受的新构建依赖、签名是否后置 |
| Q8 | HA 技术路线与预算 | HA-1 架构/成本 | 单实例强化 vs 主备 vs 外部存储多副本；需要存储/成本与运维约束 |
| Q9 | protocol v2 触发时机 | PROTO-2 排期 | 等 ORCH/TOOL 真实反馈再冻结，避免提前设计 |
| Q10 | A 冗余清单的清理是否先做/并行 | 工单槽位与风险 | 建议低风险文档/配置先确认，零引用 shim 与审批/迁移合并另包，不与主线混做 |
| Q11 | 新依赖与外部服务 | 全阶段 | 默认不加；任何新增按 `DEPENDENCY-CHANGE-CHECKLIST` 单独裁决 |

## 7. 建议首个波次（草案，待发令）

1. **P0 OBS-1 + EVAL-1 基座**（可拆两个连续工作包）：先统一 trace/指标/成本口径，再落评估集与发布门；产出可复用到所有后续包的基线。
2. 之后按 P1：TOOL-1 → TOOL-2 → ORCH-1 → ORCH-2；P2：PKG-1 / SEC-1 按外部条件推进；P3：HA-1 与 PROTO-2 等反馈成熟再排。

> 本文件是 docs-only 规划，不启动任何实施；所有工作包开工前需 owner 发令并占用串行槽位。
