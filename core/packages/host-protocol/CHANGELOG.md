# Changelog

All notable changes to `@petri/host-protocol` are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-15

- Host SDK 1.0 public API freeze（公开 exports/类型/错误模型与 0.1.0-preview.0 契约兼容；private，不发布）；兼容矩阵 current；protocol v1 冻结 schema 未改。

## [0.1.0-preview.0] - 2026-12-15

### Added

- HOST-SDK-H1 抽取：protocol v1 网络 client（RPC/SSE/tool_call 回调/重连/握手/能力协商/TLS+SNI/tokenProvider）。
- `createHostProtocolClient`、`createNodeHttpTransport` 与 protocol v1 常量/错误码导出（CJS + `.d.ts`）。
- 线协议核心复用 `@petri/kernel-sdk` 的 `protocol.js`，Petri 旧 `kernel-protocol/client.js` 改为薄 shim。

### Notes

- 仅仓内 0.x 预览，`private: true`；未发布、未建独立仓；protocol v1 冻结 schema 未改。
