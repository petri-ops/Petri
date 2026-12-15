# HOST-SDK-H2 验收证据（2026-12-15）

- 工作包：`HOST-SDK-H2`（host-policy + host-tools 抽取）
- 代码提交：`1dfe86c`；收口提交：本次收口 commit
- 依据：`docs/host-sdk-public-api-draft-2026-12-15.md` §2/§3 草案默认值（CJS + `.d.ts`、宿主侧审批、不发布/不建仓）
- 性质：仓内 0.x 抽取与本地测试；**不改 protocol v1 冻结 schema、0 新依赖、未发布、未操作阿里云**；并发 WIP 未提交

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| `@petri/host-policy` `0.1.0-preview.0` | `core/packages/host-policy/`（12 文件） | CJS + `.d.ts`；规则引擎（allow/ask/deny/observe → allow/approval/deny）、信任天花板/能力上限/accessMode、异步审批服务（store 注入/去重/presenter/updatedInput/scope/超时/取消/事件/asApprovalHandler）、一次性执行准入（observe/enforce）；仅依赖 kernel/lib 纯原语 canonical-json/redaction |
| `@petri/host-tools` `0.1.0-preview.0` | `core/packages/host-tools/`（12 文件） | CJS + `.d.ts`；manifest v1 校验/registry/kernel port 适配；通用 workspace 工具包 10 工具（resolveWorkspace 注入、路径/realpath/敏感段/符号链接安全、Node fs/process 适配器、env 白名单排除 `PETRI_*`）；协议 tool_call dispatcher（校验/权限/策略/审批/幂等/超时/取消/截断/脱敏审计/事件） |
| Petri 旧路径薄适配 | `core/petri-server/kernel-protocol/host-policy.js` / `approval.js` / `host-tools.js` | 旧 `decideHostToolPolicy` / 同步审批 API+SQLite 形状 / 回调 Map+扁平结果语义保留；策略/审批/工具分发核心委托新包 |
| host-sdk 边界门禁扩展 | `scripts/host-sdk-boundary-check.mjs` + `scripts/kernel-boundary-gates.mjs` | 扫描 host-policy/host-tools：仅包内/std/白名单纯原语；禁 petri-server/shared-backend/express/electron/DB/`PETRI_*` env；`process.env` 仅受控 node-adapters；`--root` 负例验证 |
| H2 契约测试 | `test/host-sdk-h2.test.mjs` | 6 tests（包面边界正负例、policy+admission、approval、manifest/registry、workspace pack 安全/执行/进程、dispatcher/旧 shim） |
| 文档 | `docs/host-sdk-h2-policy-tools-2026-12-15.md`、`core/README.md`（13 子包）、`docs/shim-retirement-ledger.md` §5、两包 README/CHANGELOG | 治理与使用说明 |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| H2 HK-01 | **6/6 PASS** | `node --test test/host-sdk-h2.test.mjs` |
| 受影响定向回归 | **52/52 PASS**（10 文件） | H2 6 + H1 7 + host-tools 9 + cutover 5 + loopback 2 + S3 6 + S10 3 + S11 6 + boundary 3 + closeout-cleanup 5；命令 `node --test test/host-sdk-h2.test.mjs test/host-sdk-h1.test.mjs test/kernel-protocol-host-tools.test.mjs test/kernel-protocol-cutover.test.mjs test/kernel-protocol-loopback.test.mjs test/agent-kernel-sdk-s3.test.mjs test/agent-kernel-sdk-s10.test.mjs test/agent-kernel-sdk-s11.test.mjs test/kernel-boundary-gates.test.mjs test/closeout-cleanup-2026-12-15.test.mjs` |
| 回环 E2E | **2/2 PASS** | 独立 server 进程 + Petri shim 经 host-protocol（含 H2 后 host-policy/approval/host-tools 适配层） |
| 边界门禁 | **PASS** | `node scripts/kernel-boundary-gates.mjs`：kernel 75 / adapters 41 / host 19 文件，0 违规；H2 负例注入（petri-server require / process.env / PETRI_*）判红 |
| 协议冻结 | **PASS** | `protocol.v1.schema.json` sha256 `ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483` === `protocol.v1.freeze.json.schemaSha256`；schema/freeze 无 git diff |
| 静态门禁 | **PASS** | `gate:code-size` PASS；`quality:knip:check` PASS（保留面 440 键，2 个公共 `.d.ts` 以 `--allow-grow` 留因入册）；`quality:lint:ledger` PASS（warnings 2371，分域 1447/396/528，无新增）；`gate:checkjs` PASS |
| 文档治理 | **PASS** | `npm run docs:check` PASS（工作树含并发 notes WIP 时 700 注册，clean 收口树 699/681）；`docs:reconcile` 只读 |
| closeout | **PASS 29/29** | `npm run closeout` 全绿（test:changed changed=117，node 52 文件 / 368 tests：367 pass/0 fail/1 skip；frontend 1 文件 7/7；post-h9 contracts 11 文件/187 项全绿；`quality:perf`/`quality:ear` 为既有 report-only 红，不改退出码） |

### 说明（诚实记录）

1. **首次 closeout 失败原因**：工作树 `docs/post-k7-readings-single-source.json` 还是并发 notes WIP 的旧读数（impact-map rules 536 与 H2 新增规则后活源 537 不一致），`test/block404-l0-criteria-gates.test.mjs` L0-8 红；重生成工作树 readings（保留 notes 文档计数）后复跑 closeout **29/29 PASS**。非代码缺陷，未修改测试/实现。
2. **测试范围**：定向 10 文件 52/52 + closeout 的 `test:changed`（52 个 node test 文件 / 368 tests：367 pass/1 skip/0 fail + 1 个前端测试文件 / 7 tests）；未执行全量 `npm test` / `test:all:workspace`（治理默认不跑，留发布前/CI）。
3. **0.x 限制**：两包 `private: true`、`0.1.0-preview.0`，未发布/未建独立仓；H3–H5（host-runtime / host-sdk 组合 + 第二宿主 smoke / 1.0 冻结）未开工；执行准入 nonce 仅进程内；通知/持久化 store 由宿主注入（审批 SQLite 持久化仍在 Petri 适配层）；Petri 124 工具目录未迁移到通用 workspace pack（仅提供通用包与旧路径适配）。
4. **并发 WIP**：`docs/general-agent-sdk-notes-2026-12-15.md` 及 `docs/DOC-REGISTRY.json` / `docs/README.md` / `docs/post-k7-readings-single-source.json` 的未提交 notes WIP、未跟踪用户资产均零提交/零改动。

## 3. 关键文件

- `core/packages/host-policy/index.js` / `index.d.ts` / `lib/{policy,approval,approval-core,admission,common,constants}.js` / `package.json`
- `core/packages/host-tools/index.js` / `index.d.ts` / `lib/{manifest,registry,node-adapters,workspace-pack,dispatcher,constants}.js` / `package.json`
- `core/petri-server/kernel-protocol/{host-policy,approval,host-tools}.js`
- `scripts/host-sdk-boundary-check.mjs` / `test/host-sdk-h2.test.mjs` / `test/impact-map.json` / `test/kernel-boundary-gates.test.mjs`

G0 永久 maintained · G1 进行中（六序按令推进）。
