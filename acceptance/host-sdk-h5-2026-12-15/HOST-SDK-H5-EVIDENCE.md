# HOST-SDK-H5 验收证据（2026-12-15）

- 工作包：`HOST-SDK-H5`（API 1.0 冻结 + Petri 纯净版迁移 + project skills 归属盘点）
- 代码提交：`3274f703a`；收口提交：本次收口 commit
- 依据：`docs/host-sdk-public-api-draft-2026-12-15.md` §6.5/§8 D9；plan/roadmap（host-sdk 最后一步）
- 性质：仓内 API 1.0 冻结与宿主迁移；**不做 npm publish / 不建独立仓 / 不操作阿里云 / 不改 protocol v1 冻结 schema / 0 新依赖**；并发 WIP 未提交

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| 5+1 host 包 `1.0.0` 冻结 | `core/packages/host-{protocol,tools,policy,runtime,run-state,sdk}/` | 版本统一 1.0.0（`private:true`，CJS + `.d.ts`，不发布/不建仓）；README/CHANGELOG 1.0.0 冻结说明；`HOST_SDK_COMPATIBILITY_MATRIX` → `^1.0.0` / current |
| API 1.0 冻结记录 | `core/packages/host-sdk/host-sdk.v1.freeze.json` | 状态 frozen、6 包版本/公共 exports 清单、兼容矩阵、弃用策略（≥2 minor/90 天/major breaking）、protocol v1 schema sha256 锁定；H5 测试校验 freeze 与实时 exports 零漂移 |
| Petri 纯宿主迁移 | `core/petri-server/kernel-protocol/service.js` / `approval.js` / 删除 `client.js` | service 直连 `@petri/host-protocol` 公共入口 `createHostProtocolClient` + `runTaskStream`；旧 client shim 退役删除；approval 去 `host-policy/lib` 内部依赖并保持旧同步 SQLite 行为；host-policy/host-tools 仅公共入口适配 |
| project skills 归属盘点 | `docs/project-skills-ownership-2026-12-15.md` + `.agents/skills/*/SKILL.md` | 7 project skills 顶部归属标注 + 技能相关 docs + 内置 14 产品技能按 **Petri 宿主专用 / 迁去内核仓 / 共享** 标注；过期「设计稿（待实现）」状态与 marketplace 误导清理（skills-registry/schema/workflow-integration/architecture） |
| 共享 host 契约断言 | `test/helpers/host-sdk-contract.mjs` | H4 第二宿主 smoke 与 H5 Petri 纯宿主 loopback smoke 共用协议/任务/审计契约断言 |
| H5 测试 | `test/host-sdk-h5.test.mjs` | 4 tests（API 1.0 冻结/矩阵/freeze/CHANGELOG、Petri 纯宿主公共入口/旧 shim 退役、真实 loopback service smoke、skills 归属/文档清理/发现桥） |
| 证据快照 | `acceptance/host-sdk-h5-2026-12-15/API-1.0-FREEZE-SNAPSHOT.json` | 冻结记录哈希、packages/exports、Petri 纯宿主迁移与共享契约测试、skills 盘点路径 |
| 文档回写 | plan/roadmap/handoff/audit/agent-kernel plan/registry/readings/impact-map、`docs/shim-retirement-ledger.md`、`core/README.md` | 治理与退役台账 |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| H5 HK-01 | **4/4 PASS** | `node --test test/host-sdk-h5.test.mjs` |
| 受影响定向回归 | **92/92 PASS**（17 文件） | H5 4 + H4 4 + H3 7 + H2 6 + H1 7 + host-tools 9 + cutover 5 + loopback 2 + S3 6 + S10 3 + S11 6 + boundary 3 + closeout-cleanup 5 + skill bridge 3 + skill integrity 5 + c53 skill 11 + ui design skill 6 |
| 两宿主 / loopback | **PASS** | H5 Petri 纯宿主 service 经 host-protocol 公共入口真实 loopback（describe/capabilities/stream/echo tool）；H4 第二宿主 Web smoke（握手/SSE/工具/审批/重连/取消/resume/410/备份/审计/UI）共用 `host-sdk-contract.mjs` |
| 边界门禁 | **PASS** | `node scripts/kernel-boundary-gates.mjs`：kernel 75 / adapters 41 / host 34 文件，0 违规；Petri 纯宿主扫描无 host 包内部 `lib/` 依赖、无旧 client 路径（H5 测试） |
| 协议/API 冻结 | **PASS** | protocol v1 schema sha256 `ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483` 未变 === kernel freeze === `host-sdk.v1.freeze.json.protocolSchemaSha256`；6 包 1.0.0 且 freeze exports 与实时一致 |
| 静态门禁 | **PASS** | `gate:code-size` PASS；`quality:knip:check` PASS（442 键）；`quality:lint:ledger` PASS（warnings 2371 无新增）；`gate:checkjs` PASS |
| 文档治理 | **PASS** | `npm run docs:check` PASS（工作树含并发 notes WIP 时 704 注册，clean 收口树 703/685）；`docs:reconcile` 只读 |
| closeout | **PASS（exit 0，门链 29 项）** | 最终 `npm run closeout` 通过：test:changed changed=118，node 59 文件 / 408 tests：407 pass/0 fail/1 skip；frontend 1 文件 7/7；post-h9 contracts 11 文件/187 项全绿；`gate:arch-cycles` 因域不相交 SKIPPED（如实标注，不算 PASS）；`quality:perf`/`quality:ear` 既有 report-only 红 |

### 说明（诚实记录）

1. **closeout 迭代（如实记录）**：首跑 `test:changed` 红于 `upg-p0-02-instruction-slimming`（技能归属标注使指令体量 60,357 > 60,000）→ `7a42cd5ce` 压缩标注至 59,976 后过；次跑红于 `gate:tracked-consistency`（`host-sdk-h1` impact 规则仍引用已删除 `client.js`）→ `3274f703a` 清理旧规则路径；再跑红于 `test/platform-branch-freeze`（H2/H4 新增的 host-tools node-adapters / 第二宿主 server.js 未登记平台原语基线）→ `3274f703a` 按测试契约登记留痕；最终 `npm run closeout` exit 0（`gate:arch-cycles` SKIPPED 域不相交如实标注）。
2. **测试范围**：定向 17 文件 92/92 + closeout 的 `test:changed`（59 个 node test 文件 / 408 tests：407 pass/1 skip/0 fail + 1 个前端测试文件 / 7 tests）；未执行全量 `npm test` / `test:all:workspace`（治理默认不跑，留发布前/CI；H5 任务相关回归、loopback、second-host smoke、技能契约均已复跑）。
3. **冻结/发布限制**：5+1 host 包 `1.0.0` 为仓内公共 API 冻结（`private:true`；未 npm publish、未建独立仓、未对外公告，D8 待 owner 另裁）；`host-policy.js`/`host-tools.js` 为 Petri 宿主适配保留，`approval.js` 为旧同步审批 SQLite 适配保留（待 UI/API 后续迁移退役）；内置产品技能/运行时实现留 Petri 宿主，仅做归属标注。
4. **并发 WIP**：`docs/general-agent-sdk-notes-2026-12-15.md`、`.agents/skills/petri-dev-infra/dev-verify/flows/e02-delegated-walk.cjs` 及 `docs/DOC-REGISTRY.json` / `docs/README.md` / `docs/post-k7-readings-single-source.json` 的未提交 notes WIP、未跟踪用户资产均零提交/零改动。

## 3. 关键文件

- `core/packages/host-sdk/host-sdk.v1.freeze.json`、六包 `package.json` / `CHANGELOG.md` / `README.md`
- `core/petri-server/kernel-protocol/service.js`、`approval.js`（`client.js` 已退役删除）
- `docs/project-skills-ownership-2026-12-15.md`、`.agents/skills/*/SKILL.md`
- `test/host-sdk-h5.test.mjs`、`test/helpers/host-sdk-contract.mjs`、`test/host-sdk-h{1,2,3,4}.test.mjs`、`test/kernel-protocol-loopback.test.mjs`

G0 永久 maintained · G1 进行中（六序按令推进）。
