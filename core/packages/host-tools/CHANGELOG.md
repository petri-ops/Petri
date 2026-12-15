# Changelog

## 0.1.0-preview.0 (2026-12-15)

- Initial 0.x preview extraction from Petri kernel-protocol prototypes (`host-tools.js` / workspace tools) per Host SDK public API draft §2.
- Added manifest v1 validation, tool registry + kernel port adapter, generic workspace tool pack with injected `resolveWorkspace` and Node fs/process adapters, and protocol tool dispatcher with policy/approval/idempotency/audit/timeout/cancel/truncation.
- Stripped Petri-specific dependencies: no projects DB, G0 baseline, Express routes, or `PETRI_*` environment reads.
