# Changelog

## 0.1.0-preview.0 (2026-12-15)

- Initial 0.x composition package per Host SDK public API draft §6: assembly of host-protocol/host-tools/host-policy/host-runtime/host-run-state, requiredFeatures merging, fail-closed start/close lifecycle, compatibility matrix, and run-state store/bridge wiring.
- Added independent minimal Web/HTTP second-host example under `examples/web-host/` (Node built-ins + host-* public entries only; `node:sqlite` driver adapter; Fetch/SSE UI).
