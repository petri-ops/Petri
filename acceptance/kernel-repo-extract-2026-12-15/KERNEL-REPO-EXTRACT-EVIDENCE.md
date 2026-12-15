# KERNEL-REPO-EXTRACT-2026-12-15 证据

- 状态：completed
- 范围：通用 Agent 内核 + Host SDK 完整迁出到同级本地独立仓 `../petri-kernel`（无远端、不发布、本地 Git 版本控制）
- petri-kernel：baseline `a12b6fb` → S1 `b2bfb75` → S3 `86b6efa` → S4 docs `a303f87`
- Petri：S2 `4ccbd191b`（`core/packages` 单源符号链接、共享包移至 `core/shared-packages`、pin/gate、打包路径、UI-762）
- 验收：petri-kernel `npm test` 69/69、边界 78/41/35（0 违规）、`verify:versions` PASS；Petri `gate:kernel-repo` / `gate:tracked-consistency` / `gate:code-size` / `ui:audit:check` / `quality:knip:check` / `docs:check` / types / build:spa PASS；定向测试 42+48+9 PASS
- 冻结：protocol v1 schema、protocol.v1.freeze.json、host-sdk.v1.freeze.json SHA 与基线一致
- 限制：无远端；依赖同级 petri-kernel checkout（CI/archive 需另行处理）；Windows 符号链接需注意；Petri 并发 docs WIP 未触碰
