# Changelog

## 0.1.0-preview.0 (2026-12-15)

- Initial 0.x extraction per Host SDK public API draft §4: injected-driver SQLite runtime with migrator (checksum/backup/downgrade rejection/transactional migrations), backup/list/restore primitives, and host_* stores for runs, tool jobs, local events (retention/cursor invalidation), approvals, durable idempotency, artifact metadata, and redacted hash-chained audit log.
- No concrete SQLite dependency, no Electron/petri-server/PETRI_* environment reads; default `host_runtime_core` migration creates the `host_*` schema when `migrations` is omitted.
