# @petri/host-policy

Host SDK 宿主策略、审批与一次性执行准入（`0.1.0-preview.0`，CJS + `.d.ts`，`private: true`）。

- `createPolicyEngine({ rules, defaultDecision, defaultApprovalTtlMs, admission, clock, onDecision })`
  - 规则动作 `allow / ask / deny / observe` → kernel `Policy` 三值 `allow | approval | deny`
  - 能力上限（`context.grantedPermissions`）、信任天花板（`applyTrustCeiling`）、accessMode 只读限制；规则按 priority 降序/声明序先匹配先赢
  - `evaluate(input)` 兼容 kernel `Policy` port；`decide(input)` 返回 risk/approval/observation 富字段
- `createApprovalService({ store, presenter?, onEvent?, clock?, idGenerator?, defaultTtlMs?, defaultScope?, redact? })`
  - `create / get / listPending / decide / wait / requestAndWait / cancel / cancelTask / sweepExpired / asApprovalHandler`
  - 指纹 `sha256(canonical({name,args}))` 前 32 hex；同 `taskId+fingerprint+guardKey` pending 幂等；`updatedInput` 仅 `inputEditable=true` 允许并绑定 effectiveFingerprint；`scope='always'` 默认拒绝（需 `allowPersistentApproval`）；presenter 抛错/中止不自动批准（按 cancelled/denied）
  - 事件 `approval_requested / approval_resolved`（供 host-run-state `source:'host'` 消费）；store 接口同步/异步均可（host-runtime 在 H3 提供持久化实现）
- `createExecutionAdmissionService({ mode:'observe'|'enforce', ttlMs, clock })`
  - `issue / consume / inspect`；0.1 nonce 仅进程内（沿用 execution-admission 语义）

边界：不含 Petri 用户/模块权限、项目库、Express、UI、文件路径/env 解析（Petri 适配层留在 `core/petri-server/kernel-protocol/`）；不依赖 `@petri/host-tools` 运行时；不读取 `PETRI_*`。

G0 永久 maintained · G1 进行中（六序按令推进）。
