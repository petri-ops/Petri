# HOST-SDK-H3：host-runtime 抽取（2026-12-15）

- **工作包**：`HOST-SDK-H3`（用户发令「H2 已验收，继续按草案推进 H3」，按 `docs/host-sdk-public-api-draft-2026-12-15.md` §4 草案默认值推进）
- **前置**：`HOST-SDK-PUBLIC-API-DRAFT-2026-12-15`（草案 `89b44454a`）；`HOST-SDK-H2` 已收口（代码 `1dfe86c`、收口 `bbdd2e8`）
- **状态**：`completed`（代码 `3d7d8a0` + 本收口提交；`DONE-VERIFIED`）
- **范围**：仅 H3——抽取 `@petri/host-runtime` 0.x 包（CJS + `.d.ts`，`private: true`，driver 注入），实现迁移器/备份恢复与 host_* 存储（runs/toolJobs/localEvents/approvals/idempotency/artifacts/audit）；剥离 better-sqlite3/Electron/petri-server/`PETRI_*` 依赖；**不启动 H4/H5**，不改 protocol v1 冻结 schema，不发布/不建仓/不操作阿里云。

## 1. 交付边界

1. **`core/packages/host-runtime`（0.1.0-preview.0）**
   - Public exports：`HOST_RUNTIME_API_VERSION`、`HOST_RUNTIME_SCHEMA_VERSION`、`createHostRuntime`；TypeScript 类型覆盖 `HostSqliteDriver`/`HostMigration`/`HostRuntime` 与各 store 契约。
   - SQLite 驱动必须由宿主注入（对齐 better-sqlite3 / 同步 SQLite 语句接口）；不依赖 `better-sqlite3`/Electron/`petri-server`；不读 env。
   - 迁移器：`host_schema_migrations` 账本、SQL/`up()` 迁移、sha256 checksum 校验、版本连续/冲突/降级拒绝（`schema_downgrade_rejected`）、非空库迁移前自动备份、单迁移事务失败回滚（`migration_failed`）；省略 `migrations` 时使用内置 `host_runtime_core` v1 创建 `host_*` 表。
   - 备份/恢复：`driver.backup()` 一致性快照 + `.meta.json`（schemaVersion/sha256/bytes/createdAt/label）、`listBackups`、`restoreBackup({confirmReplace:true})` 的路径/完整性/降级校验、恢复前安全备份与原子替换重开迁移。
   - 存储：`runs`、`toolJobs`、`localEvents`（localSeq 原子递增/显式 seq 校验/`event_cursor_unavailable`/retention prune + cursor）、`approvals`（实现 host-policy `ApprovalStore` 形状）、`idempotency`（claim/complete/fail/get/set/delete）、`artifacts`、`audit`（统一 redact、链式 hash、query/export/verifyChain）。
2. **Petri 边界**
   - Petri 现有 `src/migration-runner.js`、`core/petri-server/helpers/approval/approval-persistence.js`、`kernel-protocol/approval.js` 等既有行为保持不变（草案非目标：不改 Petri 29 SQL migrations/产品表/协议 stateFile）；host-runtime 作为新宿主无关包提供独立 `host_*` 命名空间存储，通过 `runtime.approvals/idempotency/audit` 结构接口与 host-policy/host-tools 集成（H4 组合接线）。
   - 边界门禁 `scripts/host-sdk-boundary-check.mjs` 扩展扫描 host-runtime：仅允许包内/std/白名单 kernel lib 纯原语；禁止 better-sqlite3/Electron/Express/petri-server/`PETRI_*` env；`process.env` 零例外（host-runtime 目录不豁免）。
3. **测试与治理**
   - 新增 `test/host-sdk-h3.test.mjs`（包面/边界正负例、迁移器、备份恢复、全 store、审计篡改/写入失败、与 host-policy/host-tools 集成）；复跑 H1/H2、回环 E2E、cutover、host-tools、S3/S10/S11、boundary、closeout-cleanup。
   - `test/impact-map.json` 新增 `host-sdk-h3` 规则；`test/knip-baseline.json` 登记公共 `.d.ts`；`test/kernel-boundary-gates.test.mjs` host 文件门限更新为 30+。

## 2. 非目标

- H4（`host-sdk` 组合 + 第二宿主 smoke）、H5（1.0 冻结 + Petri 纯净版）。
- 不改 `protocol.v1.schema.json` / `protocol.v1.freeze.json`，不改云端部署/服务器，不 npm publish，不建独立仓，不提交并发 WIP。
- 不新增依赖；不迁移 Petri 产品表/29 个 SQL 迁移/协议 stateFile/kernel state；不自动启动备份/清理定时器。

## 3. 验收

| 验收项 | 判据 |
| --- | --- |
| H3 HK-01 | `node --test test/host-sdk-h3.test.mjs` 全绿（迁移器/备份恢复/8 类 store/审计链/集成/边界正负例） |
| Petri 无回归 | H1/H2 契约测试、`kernel-protocol-host-tools/cutover/loopback`、`agent-kernel-sdk-s3/s10/s11`、`kernel-boundary-gates`、`closeout-cleanup-2026-12-15` 全绿 |
| 边界门禁 | `node scripts/kernel-boundary-gates.mjs`：kernel / adapters / host 三域 0 违规（host 30 文件） |
| 冻结协议 | `protocol.v1.schema.json` sha256 === `protocol.v1.freeze.json`；git diff 无 schema/freeze 改动 |
| 静态门 | ESLint 新改动 0 error/0 新增 warning；`gate:code-size` PASS；`quality:knip:check` PASS；`docs:check` PASS；`closeout` 全绿 |
| 收口回写 | plan/roadmap/handoff/audit、registry/readings、impact-map、evidence 文档同步；代码 commit + 收口 commit 分离（并发 WIP 不误提交） |

## 4. 证据与状态

- 证据目录：`acceptance/host-sdk-h3-2026-12-15/`（`HOST-SDK-H3-EVIDENCE.md` + `HOST-SDK-H3-EVIDENCE.json`）。
- 收口结果（代码 `3d7d8a0`）：HK-01 `test/host-sdk-h3.test.mjs` **7/7**；受影响定向回归 11 文件 **59/59**（含 H1 7/7、H2 6/6、回环 E2E 2/2、host-tools 9/9、cutover 5/5、S3/S10/S11、boundary 3/3、closeout-cleanup 5/5）；`kernel-boundary-gates` PASS（kernel 75 / adapters 41 / host 30，0 违规）；`gate:code-size`/`quality:knip:check`/`quality:lint:ledger`/`gate:checkjs` PASS；protocol v1 schema sha256 未变；`closeout` 29/29（见收口提交与证据）。并发 WIP 保持未提交。
- 遗留限制：0.x 预览、`private: true`（未发布/未建仓）；0.1 不内置具体 SQLite 包（driver 由宿主注入）；迁移器默认仅内置 `host_runtime_core` v1（宿主自定义 migrations 需显式提供完整列表）；审批/幂等/事件 store 已实现但 Petri 现有旧持久化路径未切换（保持行为不变，H4/H5 再接线）；不自动调度备份/清理 timer；H4/H5 未开始；未操作阿里云。

G0 永久 maintained · G1 进行中（六序按令推进）。
