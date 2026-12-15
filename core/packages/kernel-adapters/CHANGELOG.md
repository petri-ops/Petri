# Changelog

All notable changes to `@petri/kernel-adapters` are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-12-15

### Added

- 深层宿主模块工厂：loop/harness-integration、post-turn；tools/result-files、job-provenance、tools-executor 核心与 active-job/job-support/job-run-finalizer/private-file-handlers/ssh-direct-cluster；agent/agent-resilience、conversation-compaction；memory/memory-vectors；observability/{incident-log,funnel-log,job-events}；approval/{trust-policy,tool-approval-policy,permissions,guest-permissions}；tools/preflight。
- 全部 adapter 通过显式工厂注入宿主依赖，保持旧宿主路径薄 binder/shim 兼容。

### Changed

- 适配器边界门禁覆盖 38 文件（禁止直连 petri-server/shared-backend/express/electron/better-sqlite3）。

## [0.1.0] - 2026-12-15

### Added

- S6 首批：providers 10 文件、lib/{logger,ai-usage-helper}、storage/file-storage、loop/run-persistence、stores/policy-observation-store、routing/tool-router。
