# Changelog

All notable changes to `@petri/kernel-sdk` are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [1.0.0-preview.2] - 2026-12-15

### Changed

- 包元数据/版本与 `@petri/kernel` `sdk/compat.js` 同步；补充包级 CHANGELOG 与 MIT/Petri 元数据。
- 协议 v1 仓内冻结基线（不对外公告，版本保持 preview；破坏性改动只进大版本）。
- 新增 protocol v1 扩展类型（事件帧/tool_call 回调/重连选项）；网络 loopback client 位于 `core/petri-server/kernel-protocol/client.js`（不改变冻结 schema）。
- 协议仍为仓内预览（API v1 / Protocol v1）；对外独立仓 / npm 发布未执行。

## [1.0.0-preview.1] - 2026-12-15

### Added

- 协议 v1 薄 TS client（零依赖 transport 注入）。
