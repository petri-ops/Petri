# 迁移后 Petri 冗余与 skills 审计（2026-12-15）

## 1. 打包 / CI 缺口
- 已处理（本地）：`package.json#prebuild` 接入 `node scripts/kernel-repo-pin-gate.mjs`；本地 `build:mac/win` 缺同级 `petri-kernel` 或 pin 漂移时 fail-fast；`gate:kernel-repo` 已在 closeout 门链。
- 未解决（需 owner 决策，受约束）：GitHub Actions（`ci.yml` / `pkg-1-build-only.yml` / `release.yml` / `release-windows.yml`）在干净 checkout 中没有同级 `../petri-kernel`。在不建远端、不 npm publish、asset-weight 余量约 0.01MiB 的当前约束下无法让远端 CI 取得内核源码；可选方案：① 给 petri-kernel 建私有远端/submodule；② 允许在 Petri 内提交内核快照/压缩包（需先腾出 asset-weight 预算）；③ 明确接受 GitHub CI 在本地单仓模式下不可用、只做本地打包。本轮未改 workflow。

## 2. Petri 冗余现状（只读核对，未做高风险合并）
- 已做：`709c9435f` 删档（9 shim/3 依赖/knip 配置/零引用导出）；本轮迁出同步清理 `core/packages` 旧副本（220 文件）并将 3 个共享包移入 `core/shared-packages/`；knip 基线已收敛到 340；`gate:silent-catch` 基线收敛到 74 文件/279 处；`gate:console` 基线收敛到 92 文件/292 处。
- 未做（建议另开工作包）：
  - MERGE-1 审批双轨（`kernel-protocol/approval.js` + `approval-persistence.js` vs host-policy/host-runtime）；高风险，需独立迁移与数据兼容测试。
  - MERGE-2 迁移器双轨（`src/migration-runner.js` vs host-runtime migrations）；命名空间/数据安全相关，暂留。
  - MERGE-3 前端重复导出 3 处；低风险，可单独批。
  - knip 其余未用文件/导出、277 个 scripts 索引化、worktree（7 个 Orca + 1 prunable）与未跟踪 WIP 归属清理。
  - 文档：`docs/README.md`、`docs/DOC-REGISTRY.json`、`docs/post-k7-readings-single-source.json` 有并发 WIP 未提交，本轮未触碰；历史 H5 文档「未建独立仓」保留历史原文，当前入口已由 `AGENTS.md`/`core/README.md`/`docs/agent-kernel-sdk-plan` 补记。

## 3. Skills 审计（2026-12-15 已落地净零更新）
- 现状：7 项 skills，归属分类见 `docs/project-skills-ownership-2026-12-15.md`；全局 grep 未发现直接写死 `core/packages` 路径。
- 缺口：`petri-dev-infra` 未说明「内核/Host 源码在本地 `../petri-kernel`，改内核包需提交/tag 后更新 `kernel-repo.pin.json`，不建远端/不发布」；`petri-project-governance` 仍是 Petri 单仓 docs/registry 流程，未说明 `petri-kernel` 本地轻量版本控制；`petri-code-review` 未把「边界门禁/freeze/pin 双仓同步」列入检查点；`petri-ui-design`/`petri-css-theme` 与本次迁出无关但未做现状复核。
- 约束：指令体量门禁（AGENTS.md + `.agents/skills/**/*.md`）当前 59991 字符 ≤ 60000，几乎满额；任何 skills 增补（需约 150–300 字符）必须先在同一文档做净零等量压缩，已按净零压缩在 skills 中落地双仓说明：`petri-dev-infra`（本地独立仓/提交 tag/更新 pin/gate:kernel-repo/本地 build:* 强制）、`petri-project-governance`（petri-kernel 不适用 Petri registry/单包治理，版本靠本地 tag+pin）、`petri-code-review`（内核/Host 改动加查边界门禁/freeze/pin 双仓一致）；同步压缩旧描述，指令体量 59989 ≤ 60000。


## 4. 2026-12-15 二次清理执行记录
- 历史证据 25 文件（cleanup-retirement/evals-3/stall-live/stall-verify/L3 文档）从当前树移除并迁入 `../Petri-asset-archive/2026-12-15/`（UPG-P0-03 manifest archive 739→764，`assets:verify` PASS）；impact-map 3 条 pattern 移除、knip 基线 340→336。
- 用户资产（assets/、model3d/enclosure-wall3p0、petri-logo-concepts*、acceptance/nso-2026-11-06 2 个 summary）移至仓库外 `../Petri-user-assets/`；误入索引的 NSO 2 文件已 `git rm --cached` 回滚并从当前树删除（历史提交保留，不改写历史）。
- 删除空目录 `concept/`、清理 `dist/`（1.3G）+`frontend/dist/`（15M）；删除全部已合并本地旧分支（41 个，保留 unmerged 分支与 gh-pages/snapshot/item24/petri-ops/w0b-backend）。
- 仍保留：`e02-delegated-walk.cjs`（dev-verify flow，impact-map/knip 引用）；`docs/general-agent-sdk-notes`（已登记 reference）；`.petri-dev-user-data/` 6G 未动（需 owner 另行确认）。
