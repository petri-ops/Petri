# TOOL-1 验收证据（2026-12-15）

- 工作包：`TOOL-1-WORKSPACE-REPLACE-OPEN-2026-12-15`
- 依据：用户发令继续 P1 TOOL-1；定义与验收见 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` §P1 TOOL-1（依赖 OBS-1、EVAL-1）。
- 代码提交：`64390fbcd`；收口提交：本次收口 commit
- 性质：仅 TOOL-1；不启动 TOOL-2 / ORCH 等后续包；不改 protocol v1 冻结 schema；0 新依赖；不发布/不建独立仓/未操作阿里云；并发 notes WIP 未提交

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| 协议工具目录 | `core/shared-backend/kernel-protocol-tools.js` | 新增 `workspace_replace`（capability write / readOnly false / needsApproval true / riskTier R2 / sideEffect workspace-write / idempotency keyed）；schema 与 `tool-defs/workspace.js` 逐字段一致（description 明示 expectedSha256 必填）；`workspace_exec`/后台/`process_*`/`resident_*` 仍不在目录 |
| Petri 宿主前置门 | `core/petri-server/kernel-protocol/host-tools.js` | `workspace_replace` 回调入口校验 path/oldText/newText 与 expectedSha256；缺失返回 `expected_sha256_required` / `invalid_arguments`（不进入审批、不写盘、不消耗幂等/审批）；通过后走既有 host-tools dispatcher + `protocol_approval` 审批 + Petri `workspace-tools.replaceText`（唯一 oldText、并发 sha 冲突、路径逃逸/敏感路径、dryRun、changeSummary） |
| Mock provider 参数 | `scripts/kernel-protocol-loopback-server.mjs` | goal 为 JSON 对象时映射为 toolCall arguments（非 JSON 保持 `{text: goal}`），用于真实协议 E2E |
| HK-01 测试 | `test/tool-1-workspace-replace.test.mjs` | 4/4：目录/策略；单工具读后替换+审批+幂等重放+审计（`data.approval`/`approval_persistence`/OBS-1 日志指标）；审批/安全全矩阵（缺失 expectedSha 早拒/拒绝/超时/取消/并发 content_conflict/oldText 非唯一/path_escape/sensitive_path/dryRun）；真实 loopback+Petri service 协议 E2E（审批通道/事件/持久化/观测/无 token 泄漏） |
| 既有契约更新 | `test/kernel-protocol-host-tools.test.mjs` | 目录 7 项、workspace_replace 元数据/描述/schema 对齐、policy approval（guardKey tool:workspace_replace、scope once、editable false、R2）、危险列表移除 replace |
| 治理回写 | plan/registry/README/readings/impact-map/roadmap/handoff/audit | `tool-1-workspace-replace` impact 规则；计划文档 `docs/tool-1-workspace-replace-open-2026-12-15.md` |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| HK-01 | **4/4 PASS** | `node --test test/tool-1-workspace-replace.test.mjs` |
| 定向回归 | **30/30 PASS**（7 文件） | TOOL-1 + kernel-protocol-host-tools/loopback/cutover + obs-1 + eval-1 + rel-1 派生测试；`npm run eval:host-sdk:gate` 与 `npm run release:host-sdk:pin` 复跑 PASS（EVAL/REL 衔接未回退） |
| 审批通过/拒绝/超时/取消 | **PASS** | 通过：file 精确替换 + `data.approval`（requestId/status/fingerprint/scope/capability/riskTier）+ `consumedAt>0`；拒绝 `approval_denied`、超时 `approval_timeout`（expired）、取消 `tool_cancelled/approval_cancelled`（cancelled），均不写盘 |
| expectedSha/安全 | **PASS** | 缺失 expectedSha 早拒（`expected_sha256_required`，无 pending 审批）；并发修改 `content_conflict` 不覆盖；oldText 非唯一 `text_not_unique`；`../` `path_escape` 不落盘；`.env` `sensitive_path`；`dryRun` 不落盘并返回目标 sha256 |
| 幂等重放 | **PASS** | 同 taskId+callId+idempotencyKey 命中宿主缓存，返回同结果，不重复审批/执行 |
| 审计留痕 | **PASS** | 结果 `data.approval`；SQLite `approval_persistence(kind=protocol_approval)` 请求/状态/consumedAt；OBS-1 JSONL/metrics 含 approval_requested/resolved、tool_started/finished、task 关联字段（traceId/taskId/toolCallId/approvalId）；协议事件流 tool_call(workspace_replace/callId/idempotencyKey/permissions)/tool_result(ok=true)；无 token 落盘 |
| 协议 E2E | **PASS** | 真实 loopback server + Petri `createKernelProtocolService`：JSON goal → mock provider tool_call workspace_replace → host callback → `protocol_approval` 待审批 → 批准 → 文件替换 + 任务 completed + 事件/持久化/观测齐全 |
| 边界/静态门 | **PASS** | boundary kernel 75 / adapters 41 / host 35 0 违规；`quality:types`；`quality:lint:ledger`（181 实际 / 116 条台账，warnings 2371 未涨）；`quality:knip:check`（351 键）；`gate:code-size`（73 文件/70766 行）；`gate:tracked-consistency`（5193 引用）；`gate:checkjs`/`gate:console`/`gate:silent-catch` PASS |
| 文档治理 | **PASS** | `docs:check` 工作树 711 registered（含并发 notes WIP）；clean 提交树 710/692 PASS；registry/README/readings/impact-map 同步 |
| closeout（最终） | **PASS（exit 0，31/31）** | 收口文档定稿后跑 `closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin`：`test:changed` changed=117 / nodeTests=60（412 tests：411 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 11 文件 187 项 PASS；asset-weight 49.80MiB/50.00MiB PASS；`gate:arch-cycles`/`quality:arch` PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红；日志 `CLOSEOUT-FINAL.log.gz`（代码阶段 29/29 见 `CLOSEOUT-CODE-STAGE.log.gz`） |

## 3. 遗留/限制

- 仅开放 `workspace_replace`；`workspace_exec` / `workspace_exec_background` / `process_*` / `resident_*` 仍关闭（TOOL-2 等未启动）。
- 通用 `@petri/host-tools` workspace pack 的 `workspace_replace` 保持 1.0 兼容（expectedSha256 可选、提供则校验）；协议/Petri 宿主路径强制必填并前置拒绝。若未来要求通用包也强制，需另裁决（影响 host-sdk 1.0 兼容）。
- 未发布/未操作阿里云；不改 protocol v1 schema；并发 notes WIP 未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
