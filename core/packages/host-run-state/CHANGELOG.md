# Changelog

All notable changes to `@petri/host-run-state` are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-15

- Host SDK 1.0 public API freeze（reducer/事件桥/阶段与状态枚举公开面冻结；private，不发布）；兼容矩阵 current。

## [0.1.0-preview.0] - 2026-12-15

### Added

- HOST-SDK-H1 抽取：`createRunStateStore`（headless reducer / `RUN_PHASES` / `RUN_STATUSES` 常量）与 `createEventBridge`。
- 内核 SSE `seq`（`source:'kernel'`）与宿主本地事件 `localSeq`（`source:'host'`）分离；审批/工具作业/断流/快照重建事件映射。
- `stalled` / `requiresSnapshot` 状态：断流重试耗尽、410/游标失效不伪造终态。

### Notes

- 仅仓内 0.x 预览，`private: true`；未发布、未建独立仓；无 UI/网络/存储依赖。
