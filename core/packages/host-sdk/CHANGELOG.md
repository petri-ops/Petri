# Changelog

## 1.0.0 (2026-12-15)

- Host SDK 1.0 public API freeze：组合装配/start-close 生命周期/兼容矩阵冻结为 `^1.0.0`（current）；公开 five+bundle 包版本统一 1.0.0（private，不发布）；API freeze 记录 `host-sdk.v1.freeze.json`。

## 0.1.0-preview.0 (2026-12-15)

- Initial 0.x composition package per Host SDK public API draft §6: assembly of host-protocol/host-tools/host-policy/host-runtime/host-run-state, requiredFeatures merging, fail-closed start/close lifecycle, compatibility matrix, and run-state store/bridge wiring.
- Added independent minimal Web/HTTP second-host example under `examples/web-host/` (Node built-ins + host-* public entries only; `node:sqlite` driver adapter; Fetch/SSE UI).
