# Changelog

## 1.0.0 (2026-12-15)

- Host SDK 1.0 public API freeze（运行时/迁移器/备份恢复/8 类存储公开 exports 与类型冻结；private，不发布）；兼容矩阵 current。

## 0.1.0-preview.0 (2026-12-15)

- Initial 0.x extraction per Host SDK public API draft §4: injected-driver SQLite runtime with migrator (checksum/backup/downgrade rejection/transactional migrations), backup/list/restore primitives, and host_* stores for runs, tool jobs, local events (retention/cursor invalidation), approvals, durable idempotency, artifact metadata, and redacted hash-chained audit log.
- No concrete SQLite dependency, no Electron/petri-server/PETRI_* environment reads; default `host_runtime_core` migration creates the `host_*` schema when `migrations` is omitted.
