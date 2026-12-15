# TOOL-2 `workspace_exec` 与后台进程（2026-12-15）

- **工作包**：`TOOL-2-WORKSPACE-EXEC-BACKGROUND-2026-12-15`
- **输入**：用户发令「把 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` 的 P0–P3 依次推完；OBS-1、EVAL-1、REL-1、TOOL-1 已收口，现在继续 TOOL-2」。定义与验收见规划 §P1 TOOL-2（依赖 TOOL-1、OBS-1、EVAL-1）。
- **Q3 拍板（用户）**：
  - 默认风险档/审批：按文档建议——`R3` + `destructive` 标记，默认显式人工审批，不可由任务权限绕过，策略只能更严不能放宽。
  - 范围：`workspace_exec`、`workspace_exec_background`、`process_status`、`process_stop` 统一采用同一默认（同一风险档与审批）。
  - Windows 本轮不宣称完整支持（macOS/Linux 完整验证，Windows 按 D4 子集实测后再声明）。
- **状态**：`completed`（代码 `207039367` + 本收口提交；`DONE-VERIFIED`）
- **范围**：
  - 协议工具目录开放 `workspace_exec` / `workspace_exec_background` / `process_status` / `process_stop`（capability `exec` / readOnly false / destructive true / needsApproval true / riskTier `R3` / sideEffect `execution`；schema 与描述对齐 Petri `tool-defs`）；`resident_task_create` 等仍不在目录。
  - Petri 协议宿主策略：R3 从「恒拒绝」调整为「显式审批」；任务权限仅作能力上限（`*`/`exec` 不能绕过审批）；全局 `deny`/非法配置 fail-closed；`workspace.exec` 与协议简写 `exec` 视为等价能力名（不放宽审批）。
  - 宿主回调入口前置校验（不进入审批）：`command` 必填、`cwd` 仅工作区相对路径（禁绝对路径/`..`/敏感段 `.git/.ssh/.env` 等）、命令文本禁 `../` 与敏感段、`shell` 枚举、`processId`/`logTailBytes` 类型。
  - 执行复用 Petri `executeToolCall` → `workspace-tools`（`accessMode: 'full'`，已获审批后执行）：cwd realpath/符号链接逃逸校验、只读/敏感路径保护、超时、输出上限（1 MiB，超限终止）、退出码/信号、进程树终止（POSIX detached 进程组 SIGTERM→SIGKILL，Windows 未宣称完整支持）、取消（AbortSignal 终止整个进程树）、非零退出 `command_failed`+`exitCode`、超时 `tool_timeout`、取消 `tool_cancelled`。
  - 环境变量白名单（仅 `PATH/HOME/USER/LOGNAME/USERPROFILE/TMPDIR/TMP/TEMP/SystemRoot/ComSpec/PATHEXT/LANG/LC_ALL/SHELL/TERM`；`PETRI_*`/自定义变量不继承；既有交互式路径默认剥离凭据的兼容行为保留，仅协议执行类工具默认白名单）。
  - 脱敏：命令参数（审批 `argsPreview` 与 job 元数据）、stdout/stderr/logTail/错误消息统一经共享 `redactSensitiveValue`/`redactSensitiveText` + Bearer 脱敏；不落盘 token/凭据。
  - 后台进程生命周期：`workspace_exec_background` 返回 `processId/pid/status/logPath`（日志在 `.petri-agent-tmp/`）；`process_status` 查询存活/日志尾部（`logTailBytes`）；`process_stop` SIGTERM→3s 宽限→SIGKILL；会话隔离；`orphaned` 状态识别与已停止收敛（进程表持久化/重启恢复沿用既有 `background-processes.json`）。
  - job 记录：Petri 协议宿主支持注入 `toolJobs`（`host-runtime.toolJobs` 形状）记录后台启动/状态/停止（running→completed/failed/cancelled/timed_out，含 pid/processId/logPath 脱敏元数据）；`@petri/host-sdk` 第二宿主将通用 workspace pack 的 `tool_job_updated` 事件（start/exit/stop）写入 `runtime.toolJobs`（`host-tools` 不直接持库）。
  - 审批/幂等/超时/取消/审计：复用 `protocol_approval`（`approval_persistence`）、host-tools dispatcher 幂等缓存、`data.approval`、OBS-1 日志/指标（approval_requested/resolved、tool_started/finished、task 关联、无 token 泄漏）。
  - loopback mock provider 已有 JSON goal 工具参数通道继续用于真实协议 E2E。
- **非目标**：不启动 ORCH-1/ORCH-2 等后续包；不改 protocol v1 冻结 schema；不改 host-sdk 1.0 公共 exports/freeze；不改变通用 `@petri/host-tools` workspace pack 既有 manifest（1.0 兼容：exec 仍为 R2、process_status 仍为 readOnly；仅加 job 事件接线与脱敏/进程树终止增强）；0 新依赖；不发布/不建独立仓/不操作阿里云；不改交互式工具默认放行裁决（仅协议执行类默认白名单/敏感段前置拒绝）；并发 notes WIP 不提交。
- **交付物**（代码路径）：
  - `core/shared-backend/kernel-protocol-tools.js`（目录 + 元数据 + schema）
  - `core/petri-server/kernel-protocol/{host-policy,host-tools,approval,service}.js`
  - `core/petri-server/agent-tools/workspace-tools.js`、`workspace-tools/internals.js`（白名单、进程树、取消、超时/退出码、orphaned 回收）
  - `core/packages/host-tools/lib/{workspace-pack,node-adapters}.js`、`core/packages/host-sdk/index.js`（第二宿主 job 事件→`host-runtime.toolJobs`、脱敏、进程组终止）
  - `scripts/kernel-protocol-loopback-server.mjs`（能力名等价兼容）
  - `test/tool-2-workspace-exec.test.mjs`、`test/kernel-protocol-host-tools.test.mjs`、`test/tool-1-workspace-replace.test.mjs`
  - `test/impact-map.json`、`docs/README.md`、`docs/DOC-REGISTRY.json`、readings、roadmap/handoff/audit、证据 `acceptance/tool-2-workspace-exec-2026-12-15/`
- **验收门禁**：
  - HK-01 `test/tool-2-workspace-exec.test.mjs`（目录/策略、前台 exec 安全/超时/取消/脱敏/进程树、审批矩阵、后台生命周期 + `host-runtime.toolJobs` + orphaned、第二宿主 job 接线、真实协议 E2E）全绿。
  - 定向回归：`kernel-protocol-host-tools/loopback/cutover`、`tool-1`、`obs-1`、`eval-1`、`rel-1`、`host-sdk-h1..h5`、`agent-workspace-exec-*`、`accessmode-validation`、`block244`、`block511-child-env-sanitizer` 等；
  - 边界/静态门：`gate:kernel-boundaries` 0 违规；`quality:lint:ledger` warnings 不涨；`quality:knip:check`（351 键）、`gate:code-size`、`gate:tracked-consistency`、`docs:check`、`gate:asset-weight` PASS；`closeout` 全绿（如实标注 skipped/report-only）。
  - 证据 `acceptance/tool-2-workspace-exec-2026-12-15/`；代码与收口 commit 分离；并发 notes WIP 不提交。

## 验收结果（2026-12-15）

- **HK-01**：`test/tool-2-workspace-exec.test.mjs` **6/6 PASS**（目录/策略 + 前台 exec 安全/脱敏/超时进程树/取消 + 审批矩阵 + 后台生命周期/`host-runtime.toolJobs`/orphaned + 第二宿主 job 接线 + 真实协议 E2E）。
- **定向回归**：`kernel-protocol-host-tools` / `kernel-protocol-loopback` / `kernel-protocol-cutover` / `tool-1` / `obs-1` / `host-sdk-h1..h5` / `host-sdk-release-drill` / `agent-workspace-exec-*` / `accessmode-validation` / `block244` / `block511-child-env-sanitizer` / `block404` 等全绿；`eval:host-sdk:gate` 与 `release:host-sdk:pin` 复跑 PASS。
- **代码阶段 closeout**：`closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin` **31/31 PASS（exit 0）**；`test:changed` changed=127 / nodeTests=119：node **815 tests（813 pass / 0 fail / 2 skip）** + 前端 14 文件 74/74；post-h9 contracts 11 文件/187 项 PASS；`gate:arch-cycles`/`quality:arch` PASS；report-only `quality:perf`/`quality:ear` 既有红。
- **边界/静态门**：`gate:kernel-boundaries` kernel 75 / adapters 41 / host 35 0 违规；`quality:lint:ledger`（181 实际 / 116 条台账，warnings 2371 未涨）；`quality:knip:check`（351 键）；`gate:code-size`（73 文件 / 70824 行，`workspace-tools.js` +58 行 allow-grow 已留因）；`gate:tracked-consistency`（5215 引用）；`gate:asset-weight` PASS；`docs:check` 工作树 712 registered（clean 提交树 711/693）PASS。
- **最终 closeout**：收口文档定稿后跑 `closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin` **31/31 PASS（exit 0）**；`test:changed` changed=116 / nodeTests=61：node 418 tests（417 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 11 文件 187 项 PASS；asset-weight 49.87MiB/50.00MiB PASS；`gate:arch-cycles`/`quality:arch` PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红；日志 `CLOSEOUT-FINAL.log.gz`。
- **证据**：`acceptance/tool-2-workspace-exec-2026-12-15/`（`TOOL-2-EVIDENCE.md` / `TOOL-2-EVIDENCE.json` / `CLOSEOUT-FINAL.log.gz`；因 asset-weight 50MiB 余量收敛，仅保留最终 closeout 日志 gzip，代码阶段结果在本表与证据 JSON 如实记录）。


## 遗留/限制

- 仅完成 TOOL-2；ORCH-1/ORCH-2 等后续包未启动。
- 通用 `@petri/host-tools` workspace pack 保持 1.0 兼容（exec 仍 R2、process_status 仍 readOnly；未沿用 Q3 R3 默认）；协议目录/Petri 宿主路径统一 R3 + destructive + 显式审批。第二宿主 job 记录由宿主 SDK 经事件写入 `runtime.toolJobs`，不改变 manifest。
- Windows 未宣称完整支持（D4 子集待实测）；进程树终止在 POSIX 经 detached 进程组实现，Windows 仅保留既有 taskkill 路径（未新增完整验证）。
- 协议回调超时上限沿用 loopback/host 配置（默认 60s）；`workspace_exec` 内层 `timeoutMs` 可更短，更长前台命令需宿主配置配合（本轮未改协议 schema/超时契约）。
- 后台进程表仍为应用内存态 + 既有 `background-processes.json` 恢复（应用重启后记录恢复为孤儿/可停止，不重新托管 child 句柄）；`host-runtime.toolJobs` 为宿主侧 job 记录，不替代进程表。
- 不发布/不操作阿里云；不改 protocol v1 冻结 schema；并发 notes WIP 未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
