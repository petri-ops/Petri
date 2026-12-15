# UPG-P2-01 Pack SDK / 领域包生命周期（L）— 收口证据

- 日期：2026-12-15；基线：`main@1b02e827e`（UPG-P1-05 收口提交）；用户连续推进终局发令：「可以的 直接整完UPG-P2」。
- 约束：不删历史 / 不重写 Git 历史；18 项既有未跟踪 WIP 零触碰；0 新依赖；不碰签名/公证/远程分发（G1+）；内核不引入领域包硬依赖。
- 证据：本文件 + `UPG-P2-01-PACK-SDK.json`（Golden **10/10** 门禁）+ `test/upg-p2-01-pack-sdk.test.mjs`（HK-01 **7/7**）。

## 1. Pack SDK 稳定协议（`core/shared-backend/pack-sdk.js`）

- **manifest schema / semver / 权限 / 内核兼容**：`validatePackManifest` 校验 `packId` 形状、`version` 严格 semver、`name`、`requires.core` 内核版本范围（当前 kernel `0.0.7`）、`permissions` 复用 pack-registry 六词表、`provides` 形状、`tests.suite` 相对路径安全；缺失/越界/未知权限/内核不兼容 fail-closed（errors 可读）。
- **semver 工具**：`parseSemver / compareSemver / satisfiesRange`（`*`、精确、`>`、`>=`、`<`、`<=`、`^`、预发布比较）。
- **独立测试认证**：`certifyPack(packRoot, {runTests})` = manifest 校验 + 可装载性（`validatePackDir`）+ 树非空 + 包内声明测试（`pack.json tests.suite` 下 `*.test.mjs|cjs|js` 经 `node --test` 子进程有界执行，清洗 `NODE_TEST_CONTEXT` 防嵌套测试环境污染）；无声明测试如实 skipped，声明缺失/失败即不通过。
- **发布**：`releasePack({packRoot,outDir})` = 认证通过 → 复制包树 → 写 `RELEASE.json`（`releaseSchemaVersion`、packId/version、kernelRange、permissions、providesKeys、`files[] path+sha256+bytes`、`digest = sha256(JSON files)`、认证结果、releasedAt）；`verifyPackRelease(releaseDir)` 重算树摘要/逐文件 sha256/manifest 一致性（篡改必红）。

## 2. 安装 / 升级 / 回滚 / 卸载（`pack-registry.js` 增量）

- 既有 `installPack / uninstallPack / validatePackDir` 语义零破坏（向后兼容）；新增：
  - `upgradePack(dataDir, packRoot)`：semver 必须**严格更高**；同版本幂等 `alreadyCurrent`；降级拒绝 `pack_version_not_newer`；新记录保存 `previous` 快照（上一版本 name/packRoot/version/permissions/requiresRuntimes/enabled）。
  - `rollbackPack(dataDir, packId)`：恢复 `previous` 记录，记录 `rolledBackFrom`；无上版本诚实 `pack_no_previous_version`；未安装 `pack_not_installed`。
  - 导出 `PERMISSION_VOCABULARY` / `normalizePermissions` 供 SDK 复用同一词表单源。
- 内核边界：`pack-sdk.js` / `pack-registry.js` 不 require 任何领域包实现（`packs/*`），SDK 源码不含具体领域包名（`petri-pack-bio/create` 等）；协议数据驱动，新领域包照 manifest 填内容即可，内核零改动。

## 3. Golden 实测（真实内置包样本临时副本）

- 样本：`resources/built-in-packs/petri-pack-create` 临时副本（v0.1.0 → v0.2.1，含 `tests/pack.test.mjs` 包自测）。
- 结果（`UPG-P2-01-PACK-SDK.json`）：
  - 认证 + 发布：v1/v2 `certifyPack` 测试执行 `exit=0`，`releasePack` 产出 `RELEASE.json`，`verifyPackRelease` PASS（摘要 `9462190966124563…`）；篡改发布文件后校验必红。
  - 生命周期：`installPack` 0.1.0 → `upgradePack` 0.2.1（`previous=0.1.0`）→ `rollbackPack` 0.1.0 → `uninstallPack` 清空；同版本幂等；降级拒绝 `pack_version_not_newer`；无上版本回滚拒绝 `pack_no_previous_version`。
  - 负例：非法 semver / 未知权限 `root:everything` / 内核不兼容 `>=99.0.0` 均拒绝。
  - 内核边界：pack-sdk / pack-registry 无领域包 import。
  - 门禁 **10/10**。

## 4. 验证

- HK-01：`node --test test/upg-p2-01-pack-sdk.test.mjs` **7/7 PASS**。
- 既有包回归：pack 族 10 文件 **58/58**（block157/163/211/214/215/216/217/220/230/234）。
- 门禁：`closeout` 全绿；0 新依赖；18 项 WIP 零触碰。
- 如实缺口：① 发布/安装/升级/回滚为本地目录与安装记录级闭环，不含远程签名/公证/远程分发（G1+ 不在本包）；② 升级/回滚不复制包源文件、不改用户数据，运行时装卸沿用既有 `pack-lifecycle`（本包未改）；③ 样本为内置创作包副本，其真实外部 provider 能力不在本包验证范围。

## 5. 文件变更（显式清单）

- 新增：`core/shared-backend/pack-sdk.js`、`scripts/upg-p2-01-pack-sdk.mjs`、`test/upg-p2-01-pack-sdk.test.mjs`、`acceptance/upgrade-2026-12-14/UPG-P2-01-EVIDENCE.md`、`acceptance/upgrade-2026-12-14/UPG-P2-01-PACK-SDK.json`。
- 修改：`core/shared-backend/pack-registry.js`（upgradePack/rollbackPack/previous 存档 + 权限词表导出）、`test/impact-map.json`、canonical 文档回写（plan / roadmap / handoff / AUDIT-LOG）。

G0 永久 maintained · G1 进行中（六序按令推进）。
