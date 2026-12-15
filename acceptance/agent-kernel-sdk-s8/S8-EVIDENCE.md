# KERNEL-SDK-S8 剩余深层宿主模块迁移（approval / observability / preflight）— 收口证据

- 日期：2026-12-15；基线 `main@2d8d893be`（S7 收口）；用户确认 S7 收口并同意继续推进下一工作包。
- 约束：对外独立仓/npm 发布不执行；0 新依赖；未跟踪 WIP 零触碰；kernel 零宿主依赖、adapter 仅注入依赖。
- 证据：本文件 + `KERNEL-SDK-S8.json`（Golden **5/5**）+ `test/agent-kernel-sdk-s8.test.mjs`（HK-01 **5/5**）。

## 1. 本批迁移（6 模块 / 863 行实现迁入 adapter 层 + 宿主薄 binder）

- `approval/trust-policy.js`（198）→ `kernel-adapters/approval/trust-policy.js` 工厂 `createTrustPolicy({ dataPaths })`（fs/path + shared-config/std 直连；旧路径宿主薄 binder 注入 dataPaths）。
- `approval/tool-approval-policy.js`（137）→ `kernel-adapters/approval/tool-approval-policy.js` 工厂 `createToolApprovalPolicy({ dataPaths })`（provider-tool-names 直连 kernel；旧路径薄 binder）。
- `approval/permissions.js`（159）→ `kernel-adapters/approval/permissions.js` 工厂 `createPermissions({ dbMod, getGuestPermissions })`（permissions-contract 直连 kernel/policy；旧路径薄 binder + lazy 游客权限）。
- `approval/guest-permissions.js`（162）→ `kernel-adapters/approval/guest-permissions.js` 工厂 `createGuestPermissions({ dbMod })`（permissions-contract 直连 kernel；旧路径薄 binder）。
- `observability/incident-log.js`（101）→ `kernel-adapters/observability/incident-log.js` 工厂 `createIncidentLog({ normalizeIncidentFingerprint, getDatabase, logError, env })`（无 shared-backend/process.env 直连；旧路径薄 binder 注入 normalize/lazy db/error-log/process.env）。
- `tools-executor/preflight.js`（106）→ `kernel-adapters/tools/preflight.js` 工厂 `createPreflight({ interpreterLabel, missingRuntimeCommandName, resolveLifecycleDurations })`（常量由注入生命周期计算；旧路径薄 binder）。

## 2. 边界与门禁

- adapter 边界门禁：**27 文件 0 违规**（新增 approval/observability/preflight 实现零 petri-server/shared-backend/db 直连）。
- kernel 零宿主依赖门禁：**74 文件 0 违规**。
- 源码锚点同步：`scripts/lib/post-h9-k1-mainline.mjs` 权限源码路径改指 adapter 实现（保留 tools_only 历史注释语义）；旧路径 binder 均保留导出面（tests/旧 consumers 通过）。
- `quality:lint` 0 error；`quality:lint:ledger` PASS（warnings 域未涨）；`gate:silent-catch` PASS（303）；`gate:checkjs` 131/131；`quality:knip:check` PASS；`gate:arch-cycles` 0 环；`closeout` 28/28。

## 3. 验证结果

- HK-01 `test/agent-kernel-sdk-s8.test.mjs` **5/5**：approval 策略工厂/旧 binder；permissions/guest 工厂+模块门（游客拒绝/用户放行）；incident-log 工厂（白名单/失败计数/DEBUG 留痕）；preflight 工厂（存在/缺失 bin + 常量）；边界 74/27 文件 0 违规。
- Golden `scripts/agent-kernel-sdk-s8.mjs` → `KERNEL-SDK-S8.json` **5/5**：approval_policy_adapters、permissions_guest_adapters、incident_log_adapter、preflight_adapter、boundary_gates。
- 回归：S0–S8 HK 合并 **45/45**；受影回归 **89/89**（block207 trust-policy / block244 tool-approval-policy / block232 permissions / upg-p2-03 learning-loop(incident) / evo1-observe-wiring / post-h9-k1-mainline / block337 / block130 / block126 等）；`closeout` 28/28。

## 4. 剩余项（G-17，下一批）

- `tools-executor.js`（966 行宿主工具执行编排）与 `tools-executor/{active-job,job-support,job-run-finalizer,private-file-handlers,ssh-direct-cluster}.js`。
- `agent-resilience.js`、`conversation-compaction.js`、`memory/memory-vectors.js`。
- `observability/{funnel-log,job-events}.js` 等其余 host store/config 模块。
- 外部/待 owner：G-03 Java Runtime、G-04 独立仓/npm 发布、G-07 完整安装包重打、G-09 协议正式 v1 冻结、G-10 真实线上 Provider 实测。

G0 永久 maintained · G1 进行中（六序按令推进）。
