# Changelog

All notable changes to `@petri/host-policy` are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-15

- Host SDK 1.0 public API freeze（规则引擎/审批服务/执行准入公开 exports 与类型冻结；private，不发布）；兼容矩阵 current。

## [0.1.0-preview.0] - 2026-12-15

### Added

- HOST-SDK-H2 抽取：`createPolicyEngine`（规则/能力上限/信任天花板/observe）、`createApprovalService`（异步审批生命周期/幂等/updatedInput/事件/presenter/kernel ApprovalHandler 适配）、`createExecutionAdmissionService`（issue/consume/inspect）与常量导出（CJS + `.d.ts`）。
- Petri 旧路径 `kernel-protocol/host-policy.js` / `approval.js` 改薄适配层（行为不变）。

### Notes

- 仅仓内 0.x 预览，`private: true`；未发布、未建独立仓。
