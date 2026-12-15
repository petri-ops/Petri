# Changelog

All notable changes to `@petri/kernel-cli` are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-12-15

### Added

- `--protocol` JSON-lines 协议模式（S3）与薄 Python/Java 客户端对接。
- `--provider openai-compatible` 参考 adapter（注入 fetch 可测，错误不泄漏 apiKey）。
- `--auto-plan` 模型自动规划 subtasks 并交给 Task API 编排执行。

## [0.1.0] - 2026-12-15

### Added

- S2 第二宿主最小 CLI：mock provider、echo 工具、文件存储、审批默认拒绝与状态导出。
