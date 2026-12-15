# TOOL-2 验收证据（2026-12-15）

- 工作包：`TOOL-2-WORKSPACE-EXEC-BACKGROUND-2026-12-15`
- 依据：用户发令继续 P1 TOOL-2 + Q3 拍板（执行类四工具统一 R3 + destructive + 显式人工审批，不可由任务权限绕过，策略只能更严不能放宽；Windows 本轮不宣称完整支持）。
- 代码提交：`207039367`；收口提交：本次收口 commit
- 性质：仅 TOOL-2；不启动 ORCH 等后续包；不改 protocol v1 冻结 schema；不改 host-sdk 公共 exports；0 新依赖；不发布/不建独立仓/未操作阿里云；并发 notes WIP 未提交。

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| 协议工具目录 | `core/shared-backend/kernel-protocol-tools.js` | 新增 `workspace_exec` / `workspace_exec_background` / `process_status` / `process_stop`（capability `exec` / readOnly false / destructive true / needsApproval true / riskTier `R3` / sideEffect `execution`；schema 与描述对齐 Petri tool-defs）；`resident_task_create` 仍关闭 |
| 宿主策略 | `core/petri-server/kernel-protocol/host-policy.js` | R3 显式审批（`risk_tier_r3_requires_approval`），`*` 权限不可绕过；全局 deny/非法配置 fail-closed；`exec`/`workspace.exec` 能力名等价不改审批 |
| 宿主执行适配 | `core/petri-server/kernel-protocol/{host-tools,host-tools-exec}.js` | 前置校验 command/cwd/敏感段/path escape/shell/processId；复用 `executeToolCall` + `workspace-tools`（审批后 accessMode full）；命令与结果脱敏；结果/错误码归一（`command_failed`/`tool_timeout`/`tool_cancelled`）；`host-runtime.toolJobs` 可选注入记录后台生命周期 |
| 审批/服务 | `core/petri-server/kernel-protocol/{approval,service}.js` | argsPreview 增补 Bearer 脱敏；service 透传可选 toolJobs |
| 受控执行 | `core/petri-server/agent-tools/workspace-tools.js`、`workspace-tools/internals.js` | 环境变量白名单（协议执行类）；超时/取消杀死 POSIX detached 进程组（进程树）；非零退出/超时/取消错误字段；`orphaned` 状态识别与 stop 已停止收敛；保留既有交互默认行为 |
| 第二宿主 job 接线 | `core/packages/host-sdk/index.js`、`host-tools/lib/{workspace-pack,node-adapters}.js` | workspace pack 后台 start/exit/stop 发 `tool_job_updated`（含 taskId/callId/tool/pid/status）；host-sdk 写入 `runtime.toolJobs`；命令/结果脱敏；foreground/background 进程组终止；manifest 保持 1.0 兼容 |
| loopback 能力别名 | `scripts/kernel-protocol-loopback-server.mjs` | `exec` ↔ `workspace.exec` 等价能力名（权限仅上限，审批由宿主门负责） |
| HK-01 测试 | `test/tool-2-workspace-exec.test.mjs` | 6/6：目录/策略；前台 exec（审批/幂等/白名单/cwd/脱敏/非零退出/超时进程树/取消/安全早拒）；审批矩阵；后台生命周期 + `host-runtime.toolJobs` + orphaned；第二宿主 job 接线；真实协议 E2E |
| 既有契约更新 | `test/kernel-protocol-host-tools.test.mjs`、`test/tool-1-workspace-replace.test.mjs`、`test/host-sdk-h5.test.mjs` | 目录 11 项与 R3 显式审批对齐；TOOL-1 关闭名单收敛到 resident；H5 kernel-protocol 文件清单纳入 `host-tools-exec.js` |
| code-size ledger | `acceptance/block-92/size-baseline.json` | `workspace-tools.js` 1629→1687（+58）显式 allow-grow 留因（协议执行类受控执行功能） |
| 治理回写 | plan/registry/README/readings/impact-map/roadmap/handoff/audit | `tool-2-workspace-exec` impact 规则；计划文档 `docs/tool-2-workspace-exec-background-2026-12-15.md` |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| HK-01 | **6/6 PASS** | `node --test test/tool-2-workspace-exec.test.mjs` |
| 目录/策略 | **PASS** | 11 工具；四工具统一 `exec`/R3/destructive/needsApproval/execution；schema/描述对齐 tool-defs；`*`/exec 权限不可绕过审批；缺 capability/deny 策略拒绝 |
| 前台 exec | **PASS** | 审批通过后 `pwd`（cwd=sub）返回 exitCode 0/signal null/durationMs/approval 信息；幂等缓存重放；env 白名单（自定义/PETRI_* 不继承，PATH 保留）；审批预览与结果 stdout 脱敏（token= / Bearer）；`exit 7` → `command_failed`+exitCode 7；超时 450ms 杀死进程树且子进程无孤儿；abort 取消返回 `tool_cancelled` 并杀进程树；cwd `../`/`.git`、命令 `.env`/`../`、空命令前置拒绝且不进审批 |
| 审批矩阵 | **PASS** | 拒绝/审批超时/审批取消（均不执行命令、不产生 marker）；全局 deny 策略拒绝；无审批通道 approval_unavailable |
| 后台生命周期 | **PASS** | `workspace_exec_background` 返回 processId/pid/status/logPath；`process_status` 审批后查存活+日志尾部；`process_stop` 审批后 SIGTERM 终止进程树并收敛；重复 stop alreadyStopped；未知进程 not_found；`orphaned` 状态识别与 stop 返回已停止 |
| host-runtime.toolJobs | **PASS** | 后台启动 job 写入 toolJobs（running + pid + metadata.processId/logPath）；status/stop 后翻 cancelled + finishedAt；幂等重放不重复 job；第二宿主 host-sdk 经事件写入 runtime.toolJobs 并随 stop 翻 cancelled |
| 审计/观测/脱敏 | **PASS** | `data.approval`、`approval_persistence(protocol_approval)`、OBS-1 approval_requested/resolved + tool_started/finished + task 关联；日志/指标不泄漏 token；R3 显式审批留痕 |
| 协议 E2E | **PASS** | 真实 loopback + Petri service `workspace_exec`：JSON goal → mock provider tool_call → 宿主回调 → protocol_approval（capability exec/R3/execution/guardKey）→ 批准 → 任务 completed；事件 permissions granted read/write/exec required exec；无 token 泄漏 |
| 边界/静态门 | **PASS** | boundary kernel 75 / adapters 41 / host 35 0 违规；lint ledger 181/116 warnings 2371 未涨；knip 351；code-size 73/70824；tracked-consistency 5215；checkjs PASS |
| 文档治理 | **PASS** | `docs:check` 工作树 712 registered（含并发 notes WIP）；clean 提交树 711/693 PASS；registry/README/readings/impact-map 同步 |
| closeout（代码阶段） | **PASS（31/31，exit 0）** | `test:changed` changed=127 / nodeTests=119：node 815 tests（813 pass / 0 fail / 2 skip）+ 前端 14 文件 74/74；post-h9 11 文件 187 项 PASS；`gate:arch-cycles`/`quality:arch` PASS；asset-weight 49.86MiB/50MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红；最终收口日志 `CLOSEOUT-FINAL.log.gz`（因资产权重预算仅保留最终日志 gzip，代码阶段数据如实记录于本表与 JSON） |
| closeout（最终） | **PASS（31/31，exit 0）** | 收口文档定稿后跑 `closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin`：`test:changed` changed=116 / nodeTests=61：node 418 tests（417 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 11 文件 187 项 PASS；asset-weight 49.87MiB/50.00MiB PASS；`gate:arch-cycles`/`quality:arch` PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红；日志 `CLOSEOUT-FINAL.log.gz`（因资产权重预算仅保留最终日志 gzip，代码阶段数据如实记录于本表与 JSON） |

## 3. 遗留/限制

- 仅完成 TOOL-2；ORCH-1/ORCH-2 等后续包未启动。
- 通用 `@petri/host-tools` workspace pack 保持 1.0 兼容（exec 仍 R2、process_status 仍 readOnly；未沿用 Q3 R3 默认）；协议目录/Petri 宿主路径统一 Q3 R3 + destructive + 显式审批；第二宿主 job 记录由 host-sdk 经事件写入 `runtime.toolJobs`，不改 manifest。
- Windows 未宣称完整支持（D4 子集待实测）；POSIX 进程树终止在 macOS 实测（detached 进程组 SIGTERM→SIGKILL），Windows 仅保留既有 taskkill 路径。
- 协议回调超时上限沿用 loopback/host 配置（默认 60s）；更长前台命令需宿主配置配合；不改 protocol v1 schema。
- 后台进程表仍为内存态 + 既有 `background-processes.json` 恢复（重启后记录为孤儿/可停止，不重新托管 child 句柄）；`host-runtime.toolJobs` 为宿主侧 job 记录，不替代进程表。
- 未发布/未操作阿里云；不改 host-sdk 公共 exports/freeze；并发 notes WIP 未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
