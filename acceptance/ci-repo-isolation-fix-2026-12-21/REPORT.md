# CI-FIX · gate:repo-isolation CI 供给态回归修复报告（2026-12-21）

- 触发：Phase 0-B（`CLOSING-PLAN-2026-12-21`）；origin/main CI run `50565086021` 红于 `gate:repo-isolation`：`host-sdk 快照缺失 docs/orch-2-swarm-adr-2026-12-15.md`。
- 根因：FORMAT-RHYTHM S-02 把 10 门接入 CI 后首次在 provision 环境执行；CI 只解压各仓 `packages/` tarball，host-sdk 的 `docs/` 快照文件不在包内；`scripts/repo-isolation-gate.mjs` 对 host-sdk 侧缺失文件硬判违规（kernel 侧已有 CI 不可比分支，host-sdk 侧漏了同语义处理）。
- 修复：`verifySnapshotAgainstKernel` 中 host-sdk 侧文件缺失时，若 kernel 无 `.git` 且 kernel 侧同路径也不存在（CI 供给态），计 `uncomparable` 不判违规；完整检出（kernel 有 `.git` 或 kernel 侧文件在场）仍硬判缺失。
- HK-01：`test/repo-isolation-ci-provision.test.mjs`（2 断言：CI 供给态不可比 1 件 + 114 件对齐、完整检出缺失仍红）；红 1 fail/1 pass → 绿 2/2。
- 验证：`gate:repo-isolation` 本地 PASS（7 仓 / 345 文件 / 0 违规 / 对齐 115 + 不可比 0）；定向测试 + closeout 见 `closeout.txt`；证据 `acceptance/ci-repo-isolation-fix-2026-12-21/`（hk01-red.txt / hk01-green.txt / closeout.txt）。
- 零产品代码、零新依赖、不动 pin / 独立仓。

G0 永久 maintained · G1 进行中（六序按令推进）。
