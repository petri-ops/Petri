# Changelog

All notable changes to `@petri/kernel` are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-12-15

### Added

- 二批内核模块迁入：`model/`、`policy/`、`agent/`、`memory/`、`task/`、`lib/`（含 `tool-result-misc`）与 `loop/result-cards`。
- 模型自动规划 `orchestration/planner.js`（`planTaskOrchestration`）。
- 显式 env 注入的 `model/stream-stall-watchdog` 与 `task/tool-retry-policy`（kernel 零 `process.env`）。
- SDK 协议 v1 预览、兼容矩阵/弃用策略、`kernel/lib/tool-result-misc` 等公共导出。

### Changed

- 内核版本改为读取 `package.json` 作为单一真源（`kernel-version.js`）。
- Protocol v1 仓内冻结基线（`sdk/protocol.v1.freeze.json`，`in-repo-frozen-preview`，不对外公告，SDK 保持 preview；破坏性改动只进大版本）。
- 协议 v1 server 支持注入式 `stateStore` 持久化与 `capabilities.features` 传输能力声明（本地回环使用，冻结 schema 不变）。
- 7 ports、state schema v1、orchestration Task API 与 SDK 面保持兼容（contract v1）。

## [0.1.0] - 2026-12-15

### Added

- 首批抽取：loop×8、`lib/redaction`、harness 纯模块×3、7 ports、state v1 与 runtime。
