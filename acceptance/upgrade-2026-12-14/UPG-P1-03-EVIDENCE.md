# UPG-P1-03 工具契约 2.0（M）— 收口证据

- 日期：2026-12-15；基线：`main@f54c7363f`（UPG-P1-02 收口提交）；用户连续推进终局发令：「行，按 P1-02 开始连续推进」。
- 约束：不删历史 / 不改模型可见 schema 与 prompt / 不删不改名工具（124 保持，删除仍须 owner 裁决）；18 项既有未跟踪 WIP 零触碰；0 新依赖；无 UI 视觉变更。
- 证据：本文件 + `UPG-P1-03-TOOL-CONTRACT.json`（Golden 静态契约 9/9 门禁）+ `test/upg-p1-03-tool-contract.test.mjs`（HK-01 **9/9**）。

## 1. 工具契约 2.0 侧车（`agent-tools/tool-contract-v2.js`）

- 在既有四表之上提供单一查询面，不复制/不改写模型 schema：
  - **typed schema**：来自 `TOOL_DEFS`（124 个内置工具 JSON Schema；`schemaSummary` 给出 type/required/propertyKeys）。
  - **权限声明（permission/capability）**：`readOnly / destructive / concurrentSafe / needsApproval / riskLevel / timeoutMs`（来自 `TOOL_METADATA`）+ `riskTier / sideEffect / resources / cancellable`（来自 registry CONTRACTS）+ 新增 `capability` 单源派生（如 `workspace.read/workspace.write/workspace.exec`、`network.egress`、`knowledge.read`、`agent.orchestration`、`skill.invoke`、`mcp.call` 等）。
  - **幂等标记（idempotency）**：`pure / keyed / idempotent / non-idempotent` 新事实单源；只读工具 → `pure`；`workspace_write/workspace_replace/workspace_exec` → `keyed`（与 P1-01 harness 动作键语义对齐）；`todo_write/process_stop` → `idempotent`；其余写类保守 `non-idempotent`。
  - **errorModel**：统一错误码表（`invalid_arguments / unknown_tool / permission_denied / approval_required / tool_cancelled / tool_failed / timeout / external_error`）与可重试分类；`structuredToolError` 产 `{code,message,tool,retryable,details}`。
  - **audit / replay**：`buildToolAuditRecord`（脱敏 argsSummary + capability/idempotency/replayKey + status/terminationReason/durationMs，不落原文秘密）；`buildReplayPlan` 把 `pure/keyed/idempotent` 列为可回放、`non-idempotent` 列 `require_confirmation`、未知工具 `blocked`；`summarizeToolContract` 接入 `toolTraceStore`（trace 记录附加 contract 摘要：capability/idempotencyMode/replayable/riskTier/sideEffect）。

## 2. 统一调用协议（兼容 MCP / skills / packs）

- `normalizeToolInvocation({name, arguments, callId, source}, opts)`：
  - 名称归一回规范名（provider 投影别名 `generate_image` → `generate.image`，经 `provider-tool-names` 单源）；
  - 参数支持对象或 JSON 字符串；非法 JSON / 非对象 / 缺必填 / 类型错 / 枚举错 → 结构化 `invalid_arguments`（`retryable:false`，带 `details` 路径）；
  - 未知内置工具 → `unknown_tool`；
  - 外部工具（MCP/skills/packs）无静态 `TOOL_DEFS` 时经 `describeExternalToolContract({name, kind, schema, permission})` 提供同形契约：保守缺省 `needsApproval:true`、`non-idempotent`、`riskTier:R2`、`capability: mcp.call|skill.invoke|pack.invoke`；显式 `readOnly:true` 才升为 `pure`；传入外部 `schema` 后同样走参数校验。
- **旧工具兼容迁移说明**（不改既有调用路径语义）：
  - 124 内置工具零删除、零改名、模型可见 schema/prompt 零变更；分层保持 53 golden-core / 69 domain-pack / 2 compat-legacy。
  - compat-legacy 两件（`generate_methods`、`verify_state`）保留并纳入 v2 契约（非只读、非幂等、需审批），删除仍待 owner 裁决。
  - 旧执行链（`interceptAgentToolCall` / `executeToolCall` / `toolTraceStore` / task_events）继续原样工作；v2 仅以侧车查询、trace 附加 `contract` 摘要与纯辅助协议层叠加，不改变 allow/deny 裁决与返回 envelope 结构。
  - 动态 MCP/skill/pack 工具接入方只需提供 `schema` + 权限声明（或省略走保守缺省）即可获得同一契约/错误/回放语义。

## 3. 验证

- HK-01：`node --test test/upg-p1-03-tool-contract.test.mjs` **9/9 PASS**（核心 53/53 标记 / 124 完整性与一致性 / 合法·非法·未知·别名协议 / 外部 MCP·skill·pack 契约 / 审计脱敏 / 回放计划 / trace 契约字段 / 证据门禁）。
- Golden：`node scripts/upg-p1-03-tool-contract.mjs` 门禁 **9/9 allPass**（核心工具 schema/权限/幂等 53/53；124/124 契约完整；readOnly⇒pure 一致性；分层 53/69/2；协议+别名；外部兼容；审计+回放）。
- 相关回归：`agent-tool-result` / `agent-tool-registry` / `block109-p2-tool-metadata` / `tool-contract-prompt` / `block346-ide-tool-contracts` / `block157-skill-visibility` / `agent-tool-policy` 共 **63 pass / 0 fail（1 skip）**。
- 门禁：`closeout` 全绿；0 新依赖；18 项 WIP 零触碰；无 UI 变更。
- 如实缺口：① 静态契约与纯协议校验，未起真实 MCP server / skill 执行；`skill_execute` 不在 `TOOL_DEFS`，以外部契约提供的 schema 路径验证；② 幂等标记为保守声明，实际回放仍经既有 loop/harness 恢复链（P1-01）；③ 未改模型可见 schema/prompt（模型所见过 124 工具与描述不变）。

## 4. 文件变更（显式清单）

- 新增：`core/petri-server/agent-tools/tool-contract-v2.js`、`scripts/upg-p1-03-tool-contract.mjs`、`test/upg-p1-03-tool-contract.test.mjs`、`acceptance/upgrade-2026-12-14/UPG-P1-03-EVIDENCE.md`、`acceptance/upgrade-2026-12-14/UPG-P1-03-TOOL-CONTRACT.json`。
- 修改：`core/petri-server/agent-tools/tool-trace-store.js`（trace 记录附加 contract 摘要）、`core/petri-server/agent-tools/tool-execution.js`（appendTrace 传 summarizeToolContract）、`test/impact-map.json`、canonical 文档回写（plan / roadmap / handoff / AUDIT-LOG）。

G0 永久 maintained · G1 进行中（六序按令推进）。
