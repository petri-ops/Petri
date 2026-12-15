# @petri/host-runtime（0.1.0-preview.0）

Petri Host SDK 宿主无关本地持久化与生命周期：SQLite schema/迁移器/备份恢复 + 宿主侧存储（runs / toolJobs / localEvents / approvals / idempotency / artifacts / audit）。不依赖 `better-sqlite3`、Electron、`petri-server` 或 `PETRI_*` 环境变量。

公开入口：`index.js` / `index.d.ts`。

- `createHostRuntime({ dataDir, driver, migrations?, databaseFileName?, clock?, idGenerator?, redact?, eventRetentionDays? })`
- `migrate()`：checksum/迁移前备份/连续性校验/降级拒绝/单迁移事务回滚；省去 `migrations` 时使用内置 `host_runtime_core` v1（创建 `host_*` 表）。
- `backup()` / `listBackups()` / `restoreBackup({ backupPath, confirmReplace: true })`：`driver.backup()` 一致性快照 + sha256/bytes `.meta.json`（`<db>.meta.json`）、恢复前完整性校验与安全备份。
- `runs`、`toolJobs`、`localEvents`（localSeq/retention/prune/游标失效 `event_cursor_unavailable`）、`approvals`（实现 host-policy ApprovalStore 形状）、`idempotency`（claim/complete/fail/get/set/delete）、`artifacts`、`audit`（redact 后链式 hash / query / export / verifyChain）。

边界：SQLite 驱动必须由宿主注入（`HostSqliteDriver` 对齐 better-sqlite3 / 同步 SQLite 接口）；不绑定具体 SQLite 包。持久化审批/幂等/事件表与内核 `state.js` / protocol `stateFile` 分离，仅通过 `taskId`/`callId` 关联。完整契约见 `docs/host-sdk-public-api-draft-2026-12-15.md` §4。
