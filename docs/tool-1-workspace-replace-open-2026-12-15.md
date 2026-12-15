# TOOL-1 `workspace_replace` 工具开放（2026-12-15）

- **工作包**：`TOOL-1-WORKSPACE-REPLACE-OPEN-2026-12-15`
- **输入**：用户发令「把 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` 的 P0–P3 依次推完；OBS-1、EVAL-1、REL-1 已收口，现在继续 TOOL-1」；定义与验收见规划 §P1 TOOL-1（依赖 OBS-1、EVAL-1；审批/目录测试基座现有）。
- **状态**：`completed`（代码 `64390fbcd` + 本收口提交；`DONE-VERIFIED`）
- **范围**：把 `workspace_replace` 加入协议工具目录（`core/shared-backend/kernel-protocol-tools.js`，capability `write` / riskTier `R2` / `needsApproval` / sideEffect `workspace-write` / idempotency `keyed` / schema 对齐 Petri `tool-defs/workspace.js`）；Petri 宿主回调经 `@petri/host-tools` dispatcher 既有实现与 `protocol_approval` 审批通道；要求先 `workspace_read` 取 `expectedSha256` 后替换（缺失 expectedSha256 前置早拒、不进入审批），唯一 oldText、并发修改冲突、路径逃逸/敏感路径拒绝、幂等重放、拒绝/超时/取消、审计留痕；loopback mock provider 支持 JSON goal 工具参数以驱动真实协议 E2E。
- **非目标**：不启动 TOOL-2（`workspace_exec` / 后台进程）及 ORCH 等后续包；不改 protocol v1 冻结 schema；不改 host-sdk 1.0 公共 exports/通用 workspace pack 既有行为（`workspace_replace` 1.0 兼容：提供 expectedSha 时校验，不强制）；0 新依赖；不发布/不建独立仓/不操作阿里云；并发 notes WIP 不提交。

## 1. 设计口径与默认处理（Q1–Q11 相关）

- **目录元数据**（与 `workspace_write`/Petri registry 对齐）：`capability:'write'`、`readOnly:false`、`destructive:false`、`needsApproval:true`、`riskTier:'R2'`、`sideEffect:'workspace-write'`、`idempotency:'keyed'`；schema 与 `core/petri-server/agent-tools/tool-defs/workspace.js` 逐字段一致（`path/oldText/newText/expectedSha256/dryRun`，required `path/oldText/newText`，描述明示 expectedSha256 必填）。
- **Petri 宿主前置门**：`kernel-protocol/host-tools.js` 的 `workspace_replace` 回调在进入审批/缓存前校验 `path/oldText/newText` 与 `expectedSha256`（缺失返回 `expected_sha256_required`，`invalid_arguments` 同理），不消耗审批/不写盘；审批通过后由 Petri `workspace-tools.replaceText` 执行唯一匹配替换 + `expectedSha256` 冲突校验、路径逃逸/敏感路径拒绝、`dryRun`、changeSummary。
- **审批/幂等/审计**：沿用现有 `protocol_approval` 通道（`guardKey: tool:workspace_replace`、`scope: once`、`inputEditable: false`、指纹 `sha256(canonical{name,args})` 前 32 hex、一次性消费、重启恢复）；复用 host-tools dispatcher 幂等缓存/超时/取消；审批结果随 `data.approval` 返回（requestId/status/fingerprint/scope/capability/riskTier）；OBS-1 记录 `task/tool/approval` 日志与指标（含 `taskId/traceId/toolCallId/approvalId`，无 token）；Petri 侧 `approval_persistence(kind=protocol_approval)` 留存请求/决定/消费时间；不新建第二审计真相（host-runtime 的 Web Host 路径继续用既有 runtime.audit）。
- **协议 E2E 驱动**：loopback mock provider 在 `goal` 为 JSON 对象时将其作为工具参数（其余字符串 goal 保持 `{text: goal}` 既有行为）；tasks 传 `tools:['workspace_replace']` + `permissions:['read','write']` + JSON goal 即可经真实 loopback → Petri service → 审批 → 替换 → 事件流完成。
- **待拍板**：无阻塞项；默认按现有 `workspace_write`/Petri registry 的 R2 + 一次审批 + 不可编辑参数口径执行。若未来要求通用 `@petri/host-tools` workspace pack 也强制 expectedSha（会破坏 1.0 兼容），另立裁决。

## 2. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| 协议目录 | `core/shared-backend/kernel-protocol-tools.js` | 新增 `workspace_replace` 条目/schema/元数据；执行/后台危险工具仍关闭 |
| Petri 宿主前置校验 | `core/petri-server/kernel-protocol/host-tools.js` | workspace_replace args/expectedSha256 前置 fail-closed（不进入审批） |
| Mock provider 工具参数 | `scripts/kernel-protocol-loopback-server.mjs` | JSON goal → toolCall arguments（兼容原 `{text: goal}`） |
| TOOL-1 测试 | `test/tool-1-workspace-replace.test.mjs` | 目录/策略、单工具审批/幂等/审计、安全/拒绝/超时/取消/并发/dryRun、真实协议 E2E |
| 既有契约测试更新 | `test/kernel-protocol-host-tools.test.mjs` | 目录 7 项、workspace_replace 元数据/schema 对齐、policy approval；危险列表移除 replace |
| 证据 | `acceptance/tool-1-workspace-replace-2026-12-15/` | 验收结果与 closeout 记录 |

## 3. 验收

- HK-01 `node --test test/tool-1-workspace-replace.test.mjs` 4/4：目录/策略元数据；读后替换 + 审批 + 幂等重放 + `data.approval` + `approval_persistence` + OBS-1 日志/指标；缺失 expectedSha 早拒（无审批）/ 拒绝 / 超时 / 取消 / 并发修改 `content_conflict` / oldText 非唯一 / `path_escape` / `sensitive_path` / dryRun；真实 loopback + Petri service 协议 E2E（审批通过、文件替换、事件流、持久化、观测、无 token 泄漏）。
- 既有回归：`kernel-protocol-host-tools`、`kernel-protocol-loopback`、`kernel-protocol-cutover`、`obs-1`、`eval-1`、`rel-1` 等定向全绿；边界门禁 0 违规；静态门/closeout 全绿。
- 证据 `acceptance/tool-1-workspace-replace-2026-12-15/`；plan/roadmap/handoff/audit、registry/readings、impact-map 回写；代码与收口 commit 分离；并发 notes WIP 不提交。

**验收结果（2026-12-15）**：HK-01 `test/tool-1-workspace-replace.test.mjs` **4/4**；定向回归 7 文件 30/30 PASS（含 kernel-protocol-host-tools/loopback/cutover、obs-1、eval-1、rel-1 派生）；`eval:host-sdk:gate` 与 `release:host-sdk:pin` 复跑 PASS。closeout `test:changed` changed=117 / nodeTests=60（412 tests：411 pass / 0 fail / 1 skip）+ 前端 7/7；post-h9 187 PASS；`gate:arch-cycles`/`quality:arch` PASS；边界 75/41/35 0 违规；lint ledger 181/116 warnings 2371 未涨；knip 351；code-size 73/70766；tracked-consistency 5193；asset-weight 49.80MiB/50.00MiB；`docs:check` 工作树 711 registered（clean 提交树 710/692）PASS；`closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin` **31/31 PASS**（含 EVAL gate 与 REL pin 专项门；report-only perf/ear 既有红）；代码阶段日志 `CLOSEOUT-CODE-STAGE.log.gz`（29/29）、最终日志 `CLOSEOUT-FINAL.log.gz`（31/31）。证据 `acceptance/tool-1-workspace-replace-2026-12-15/`。

## 4. 遗留/限制

- 仅开放 `workspace_replace`；`workspace_exec` / `workspace_exec_background` / `process_*` 等执行/后台工具仍不在目录（TOOL-2 未启动）。
- 通用 `@petri/host-tools` workspace pack 的 `workspace_replace` 仍是 1.0 兼容语义（expectedSha256 可选，提供则校验）；协议/Petri 路径已强制必填并前置校验。
- 未发布/未操作阿里云；不改 protocol v1 schema；并发 notes WIP 未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
