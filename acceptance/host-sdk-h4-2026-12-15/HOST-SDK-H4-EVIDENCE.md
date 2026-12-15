# HOST-SDK-H4 验收证据（2026-12-15）

- 工作包：`HOST-SDK-H4`（host-sdk 组合包 + 第二宿主 Web smoke）
- 代码提交：`19a54cda7`；收口提交：本次收口 commit
- 依据：`docs/host-sdk-public-api-draft-2026-12-15.md` §6/§7/§9 D3（CJS + `.d.ts`、Web/HTTP 第二宿主、不发布/不建仓）
- 性质：仓内 0.x 抽取与本地测试；**不做 1.0 冻结、不改 protocol v1 冻结 schema、0 新依赖、未发布、未操作阿里云**；并发 WIP 未提交

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| `@petri/host-sdk` `0.1.0-preview.0` | `core/packages/host-sdk/`（10 文件） | CJS + `.d.ts`；装配 5 能力包；requiredFeatures 合并；start/close 幂等生命周期（迁移/连接 fail-closed、connect 失败回滚可重试、关闭聚合错误）；runtime.idempotency/audit/approvals 接线；state store/bridge 注入；兼容矩阵/API RC 快照 |
| 第二宿主 Web 示例 | `core/packages/host-sdk/examples/web-host/`（`server.js`/`ui.js`/`sqlite-driver.js`/README） | 最小 Web/HTTP + 独立 Fetch/SSE HTML UI + `node:sqlite` HostSqliteDriver；仅依赖 host-sdk/host-tools 公共入口 + Node 内置，不依赖 Petri 项目代码/Express/better-sqlite3/Electron；API 覆盖 tasks/approvals/audit/backup/restore/protocol events/state |
| 边界门禁扩展 | `scripts/host-sdk-boundary-check.mjs` | 扫描 host-sdk（含第二宿主示例）：仅五能力包 index 白名单 + Node 内置（含 `node:sqlite`）；禁 petri-server/shared-backend/kernel runtime/better-sqlite3/electron/express/`PETRI_*` env/`process.env`；负例判红 |
| H4 契约与 smoke 测试 | `test/host-sdk-h4.test.mjs` | 4 tests（包面/边界/API RC 快照、选项/生命周期/失败回滚重试/关闭聚合、装配接线、第二宿主真实 loopback smoke：握手/SSE/工具/审批/重连/取消/resume/410/备份/审计/UI） |
| API RC 快照 | `acceptance/host-sdk-h4-2026-12-15/API-RC-SNAPSHOT.json` | 组合包 exports/常量/矩阵、五能力包版本与导出、protocol v1 冻结 sha、host-runtime schema、第二宿主形态与端点 |
| 文档 | `docs/host-sdk-h4-sdk-second-host-2026-12-15.md`、`core/README.md`（15 子包）、`docs/shim-retirement-ledger.md` §7、包/示例 README/CHANGELOG | 治理与使用说明 |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| H4 HK-01 | **4/4 PASS** | `node --test test/host-sdk-h4.test.mjs` |
| 受影响定向回归 | **63/63 PASS**（12 文件） | H4 4 + H3 7 + H2 6 + H1 7 + host-tools 9 + cutover 5 + loopback 2 + S3 6 + S10 3 + S11 6 + boundary 3 + closeout-cleanup 5 |
| 第二宿主 smoke | **PASS** | 独立 loopback 进程 + drop proxy + 第二宿主子进程：握手/SSE/工具/审批/重连/resume/取消/410/迁移备份/审计/独立 HTML UI（Fetch + EventSource）全过；token 不落日志 |
| 边界门禁 | **PASS** | `node scripts/kernel-boundary-gates.mjs`：kernel 75 / adapters 41 / host 34 文件，0 违规；负例注入（better-sqlite3/process.env/PETRI_*/petri-server）判红 |
| 协议冻结 | **PASS** | `protocol.v1.schema.json` sha256 `ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483` === `protocol.v1.freeze.json.schemaSha256`；schema/freeze 无 git diff |
| 静态门禁 | **PASS** | `gate:code-size` PASS；`quality:knip:check` PASS（保留面 442 键，`host-sdk/index.d.ts` 以 `--allow-grow` 留因入册）；`quality:lint:ledger` PASS（warnings 2371，分域 1447/396/528，无新增）；`gate:checkjs` PASS |
| 文档治理 | **PASS** | `npm run docs:check` PASS（工作树含并发 notes WIP 时 702 注册，clean 收口树 701/683）；`docs:reconcile` 只读 |
| closeout | **PASS 29/29** | 最终 `npm run closeout` 全绿（test:changed changed=118，node 54 文件 / 379 tests：378 pass/0 fail/1 skip；frontend 1 文件 7/7；post-h9 contracts 11 文件/187 项全绿；`quality:perf`/`quality:ear` 为既有 report-only 红，不改退出码） |

### 说明（诚实记录）

1. **首次 closeout 失败与修正**：首跑 `gate:console` 红——新第二宿主 `server.js` 含 3 处 `console`（基线 0）；提交 `19a54cda7` 改用 `process.stdout/stderr.write` 后复跑 **29/29 PASS**（最终测试计数见上表）。非产品逻辑缺陷，未放宽任何门禁基线。
2. **测试范围**：定向 12 文件 63/63 + closeout 的 `test:changed`（54 个 node test 文件 / 379 tests：378 pass/1 skip/0 fail + 1 个前端测试文件 / 7 tests）；未执行全量 `npm test` / `test:all:workspace`（治理默认不跑，留发布前/CI）。
3. **0.x / RC 限制**：全部包 `private: true`、`0.1.0-preview.0`；未做 H5 1.0 冻结、未发布/未建独立仓；第二宿主为最小 Web/HTTP 示例（无账号/多租户/生产鉴权，HTML UI 为极简演示页）；host-runtime 由宿主注入 driver（示例用 Node 内置 `node:sqlite`）；Petri 既有宿主/服务端代码未切换到 host-sdk（H5 范围）；协议 v1 冻结 schema 未变。
4. **并发 WIP**：`docs/general-agent-sdk-notes-2026-12-15.md` 及 `docs/DOC-REGISTRY.json` / `docs/README.md` / `docs/post-k7-readings-single-source.json` 的未提交 notes WIP、未跟踪用户资产均零提交/零改动。

## 3. 关键文件

- `core/packages/host-sdk/index.js` / `index.d.ts` / `package.json` / `examples/web-host/{server,ui,sqlite-driver}.js`
- `scripts/host-sdk-boundary-check.mjs`
- `test/host-sdk-h4.test.mjs` / `test/impact-map.json` / `test/kernel-boundary-gates.test.mjs`
- `acceptance/host-sdk-h4-2026-12-15/API-RC-SNAPSHOT.json`

G0 永久 maintained · G1 进行中（六序按令推进）。
