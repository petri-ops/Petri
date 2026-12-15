# HOST-SDK-H3 验收证据（2026-12-15）

- 工作包：`HOST-SDK-H3`（host-runtime 抽取）
- 代码提交：`3d7d8a0`；收口提交：本次收口 commit
- 依据：`docs/host-sdk-public-api-draft-2026-12-15.md` §4 草案默认值（CJS + `.d.ts`、driver 注入、不发布/不建仓）
- 性质：仓内 0.x 抽取与本地测试；**不改 protocol v1 冻结 schema、0 新依赖、未发布、未操作阿里云**；并发 WIP 未提交

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| `@petri/host-runtime` `0.1.0-preview.0` | `core/packages/host-runtime/`（16 文件） | CJS + `.d.ts`；driver 注入 SQLite；迁移器（checksum/连续/降级拒绝/非空库迁移前备份/单迁移事务回滚/默认 `host_runtime_core` v1）、backup/listBackups/restoreBackup（完整性校验/确认门/恢复前安全备份/原子替换重开迁移）、runs/toolJobs/localEvents（localSeq/retention prune/cursor 失效）/approvals（host-policy ApprovalStore 形状）/idempotency（claim/complete/fail/get/set/delete）/artifacts/audit（redact + 链式 hash + export + verifyChain） |
| 边界门禁扩展 | `scripts/host-sdk-boundary-check.mjs` | 扫描 host-runtime：仅包内/std/白名单 kernel lib 纯原语；禁 better-sqlite3/Electron/Express/petri-server/shared-backend/`PETRI_*` env；`process.env` 零例外 |
| H3 契约测试 | `test/host-sdk-h3.test.mjs` | 7 tests（包面边界正负例、选项/生命周期、迁移器/回滚/备份/冲突/降级、备份恢复/篡改、全 store/重启持久化、审计链/写入失败、与 host-policy+host-tools 集成） |
| 文档 | `docs/host-sdk-h3-runtime-2026-12-15.md`、`core/README.md`（14 子包）、`docs/shim-retirement-ledger.md` §6、包 README/CHANGELOG | 治理与使用说明 |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| H3 HK-01 | **7/7 PASS** | `node --test test/host-sdk-h3.test.mjs` |
| 受影响定向回归 | **59/59 PASS**（11 文件） | H3 7 + H2 6 + H1 7 + host-tools 9 + cutover 5 + loopback 2 + S3 6 + S10 3 + S11 6 + boundary 3 + closeout-cleanup 5；命令 `node --test test/host-sdk-h3.test.mjs test/host-sdk-h2.test.mjs test/host-sdk-h1.test.mjs test/kernel-protocol-host-tools.test.mjs test/kernel-protocol-cutover.test.mjs test/kernel-protocol-loopback.test.mjs test/agent-kernel-sdk-s3.test.mjs test/agent-kernel-sdk-s10.test.mjs test/agent-kernel-sdk-s11.test.mjs test/kernel-boundary-gates.test.mjs test/closeout-cleanup-2026-12-15.test.mjs` |
| 回环 E2E | **2/2 PASS** | 独立 server 进程 + Petri shim 经 host-protocol |
| 边界门禁 | **PASS** | `node scripts/kernel-boundary-gates.mjs`：kernel 75 / adapters 41 / host 30 文件，0 违规；H3 负例注入（better-sqlite3 require / process.env / PETRI_* / petri-server relative）判红 |
| 协议冻结 | **PASS** | `protocol.v1.schema.json` sha256 `ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483` === `protocol.v1.freeze.json.schemaSha256`；schema/freeze 无 git diff |
| 静态门禁 | **PASS** | `gate:code-size` PASS；`quality:knip:check` PASS（保留面 441 键，`host-runtime/index.d.ts` 以 `--allow-grow` 留因入册）；`quality:lint:ledger` PASS（warnings 2371，分域 1447/396/528，无新增）；`gate:checkjs` PASS |
| 文档治理 | **PASS** | `npm run docs:check` PASS（工作树含并发 notes WIP 时 701 注册，clean 收口树 700/682）；`docs:reconcile` 只读 |
| closeout | **PASS 29/29** | `npm run closeout` 全绿（test:changed changed=117，node 53 文件 / 375 tests：374 pass/0 fail/1 skip；frontend 1 文件 7/7；post-h9 contracts 11 文件/187 项全绿；`quality:perf`/`quality:ear` 为既有 report-only 红，不改退出码） |

### 说明（诚实记录）

1. **closeout**：首次运行 `npm run closeout` 即 **29/29 全绿**（无失败/无重跑）；`quality:perf`/`quality:ear` 仅既有 report-only 红，不改变退出码。
2. **测试范围**：定向 11 文件 59/59 + closeout 的 `test:changed`（53 个 node test 文件 / 375 tests：374 pass/1 skip/0 fail + 1 个前端测试文件 / 7 tests）；未执行全量 `npm test` / `test:all:workspace`（治理默认不跑，留发布前/CI）。
3. **0.x 限制**：包 `private: true`、`0.1.0-preview.0`，未发布/未建独立仓；H4/H5（host-sdk 组合 + 第二宿主 smoke / 1.0 冻结）未开工；不内置具体 SQLite driver（宿主注入）；省略 migrations 时仅内置 `host_runtime_core` v1，自定义 migrations 为完整列表；Petri 既有 migration-runner/approval-persistence 路径保持原行为未切换（H4/H5 再接线）；不自动调度备份/清理 timer。
4. **并发 WIP**：`docs/general-agent-sdk-notes-2026-12-15.md` 及 `docs/DOC-REGISTRY.json` / `docs/README.md` / `docs/post-k7-readings-single-source.json` 的未提交 notes WIP、未跟踪用户资产均零提交/零改动。

## 3. 关键文件

- `core/packages/host-runtime/index.js` / `index.d.ts` / `lib/{common,constants,migrations}.js` / `lib/stores/*.js` / `package.json`
- `scripts/host-sdk-boundary-check.mjs`
- `test/host-sdk-h3.test.mjs` / `test/impact-map.json` / `test/kernel-boundary-gates.test.mjs`

G0 永久 maintained · G1 进行中（六序按令推进）。
