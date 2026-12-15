# HOST-SDK-H5：API 1.0 冻结 + Petri 纯净版迁移（2026-12-15）

- **工作包**：`HOST-SDK-H5`（用户发令「H4 已验收，继续按草案推进最后一步 H5」，按 `docs/host-sdk-public-api-draft-2026-12-15.md` §6.5/§8 D9 与 plan/roadmap 执行）
- **前置**：`HOST-SDK-PUBLIC-API-DRAFT-2026-12-15`（草案 `89b44454a`）；`HOST-SDK-H4` 已收口（代码 `19a54cda7`、收口 `8d6d7cd`）
- **状态**：`completed`（代码 `3274f703a` + 本收口提交；`DONE-VERIFIED`）
- **范围**：仅 H5——5+1 host 包 public API 1.0 冻结（版本/兼容矩阵/冻结记录/CHANGELOG）；Petri 纯净版迁移（host/kernel-protocol 使用迁到 host 公共 API、退役旧 client shim、清理重复/被取代路径，保持 Petri 行为/回归不变）；project skills 与相关文档归属盘点与过期误导清理；**不做 npm publish、不建独立仓、不操作阿里云、不改 protocol v1 冻结 schema**。

## 1. 交付边界

1. **API 1.0 冻结（5+1 包）**
   - `@petri/host-protocol` / `@petri/host-tools` / `@petri/host-policy` / `@petri/host-runtime` / `@petri/host-run-state` / `@petri/host-sdk` 版本统一 `1.0.0`（保持 `private: true`，CJS + `.d.ts`，不发布/不建仓）；包 README/CHANGELOG 增加 1.0.0 冻结说明。
   - `HOST_SDK_COMPATIBILITY_MATRIX` 更新为 current 行：`hostSdkRange '^1.0.0'` / hostApiVersion 1 / protocolVersion 1 / kernelContractVersion 1 / stateSchemaVersion 1 / status `current`；`HOST_SDK_API_VERSION=1`、`HOST_SDK_PROTOCOL_VERSIONS=[1]`、`HOST_SDK_KERNEL_CONTRACTS=[1]` 保持。
   - 冻结记录：`core/packages/host-sdk/host-sdk.v1.freeze.json`（状态 frozen、6 包版本/公共 exports 清单、兼容矩阵、弃用策略 ≥2 minor/90 天/major breaking、protocol v1 schema sha256 锁定）；冻结后只允许可选字段/新 feature，破坏进入 2.0。
   - 不改 protocol v1 冻结 schema/freeze 文件；kernel SDK 仍为 `1.0.0-preview.2`（不属 5+1 host 包）。
2. **Petri 纯净版迁移**
   - `core/petri-server/kernel-protocol/service.js` 直接用 `@petri/host-protocol` 公共入口 `createHostProtocolClient`（endpoint/token/reconnect/TLS；`runTaskStream`；保留 `clientFactory` fake 兼容分支 `runTaskWithEvents`）；删除已取代旧 shim `core/petri-server/kernel-protocol/client.js`。
   - Petri 旧 `host-policy.js` / `host-tools.js` 保留为 Petri 宿主适配（仅经 `@petri/host-policy` / `@petri/host-tools` 公共入口；无包内 `lib/` 依赖）；`approval.js` 保留 Petri 旧同步审批 + `approval_persistence` 适配（去除对 `host-policy/lib` 内部依赖，行为不变，待 UI/API 迁移后退役）。
   - 保持 Petri HTTP 路由/审批/工具/云协议行为不变；回环 E2E、cutover、host-tools、审批路由回归全绿；边界门禁 0 违规；更新 `docs/shim-retirement-ledger.md`（client 已退役，其余适配与期限）。
3. **Project skills 与相关文档盘点**
   - 新增 `docs/project-skills-ownership-2026-12-15.md`：`.agents/skills` 7 项 + 技能相关 docs + `resources/skills` 内置产品技能，按 **Petri 宿主专用 / 迁去内核仓 / 共享** 标注归属；`.agents/skills/*/SKILL.md` 顶部加归属标注。
   - 清理过期误导：更新 `docs/architecture/skills-architecture.md`、`docs/skills-schema.md`、`docs/skills-registry.md`、`docs/skills-workflow-integration.md` 的状态/实现现状指针/归属（清除过期「设计稿（待实现）」与未实现 marketplace 的误导）。
4. **测试与治理**
   - 新增 `test/host-sdk-h5.test.mjs`（API 1.0 冻结/兼容矩阵/冻结记录、Petri 纯宿主公共入口/旧 shim 退役、真实 loopback Petri service smoke、共享 host 契约断言、skills 归属文档校验）。
   - 更新 H1–H4 测试中的版本/矩阵/旧 shim 断言；`test/impact-map.json` 新增 `host-sdk-h5` 规则；`test/kernel-boundary-gates.test.mjs` host 文件数保持 34（内核边界不变）。
   - 全量相关回归 + 回环 E2E + 第二宿主 smoke + 边界门禁 0 违规 + `closeout` 全绿；证据落 `acceptance/host-sdk-h5-2026-12-15/`（含 API 1.0 freeze snapshot、迁移/回归/门禁/closeout 记录）；plan/roadmap/handoff/audit、registry/readings 回写。

## 2. 非目标

- npm publish / 建独立仓 / 发布公告 / 对外分发；阿里云操作；修改 protocol v1 冻结 schema；新增依赖；删除 Petri 领域技能或移动运行时 skill 实现；`pending_human_eye` 观感代签；提交并发 notes WIP。

## 3. 验收

| 验收项 | 判据 |
| --- | --- |
| H5 HK-01 | `node --test test/host-sdk-h5.test.mjs` 全绿（API 1.0 冻结、Petri 纯宿主/旧 shim 退役、真实 loopback service、skills 归属） |
| 两宿主契约 | Petri 纯宿主 loopback service + H4 第二宿主 smoke 共用 host 契约断言（握手/能力/任务结果/审计）；H1–H4 契约测试全绿 |
| Petri 无回归 | `kernel-protocol-host-tools` / `cutover` / `loopback`、`agent-kernel-sdk-s3/s10/s11`、`kernel-boundary-gates`、`closeout-cleanup-2026-12-15`、技能相关（bridge hygiene/c53/get skill contract 等）全绿 |
| 边界门禁 | `node scripts/kernel-boundary-gates.mjs`：kernel / adapters / host 三域 0 违规（host 34 文件）；Petri 纯宿主扫描无 host 包内部 `lib/` 依赖 / 无旧 client 路径 |
| 冻结协议 | `protocol.v1.schema.json` sha256 不变且 === `protocol.v1.freeze.json`；无 schema/freeze 改动；API freeze 记录与协议 sha 锁定 |
| 静态门 | ESLint 新改动 0 error/0 新增 warning；`gate:code-size` PASS；`quality:knip:check` PASS；`docs:check` PASS；`closeout` 29/29 全绿 |
| 收口回写 | plan/roadmap/handoff/audit、registry/readings、impact-map、evidence/API snapshot 同步；代码 commit + 收口 commit 分离（并发 WIP 不误提交） |

## 4. 证据与状态

- 证据目录：`acceptance/host-sdk-h5-2026-12-15/`（`HOST-SDK-H5-EVIDENCE.md` + `HOST-SDK-H5-EVIDENCE.json` + `API-1.0-FREEZE-SNAPSHOT.json`）。
- 收口结果（代码 `3274f703a`）：5+1 host 包 1.0.0 冻结（README/CHANGELOG/兼容矩阵 `^1.0.0 current`/`host-sdk.v1.freeze.json`，protocol v1 schema sha 锁定未改）；Petri `kernel-protocol/service.js` 直连 `@petri/host-protocol` 公共入口并删除旧 `client.js` shim，approval 去 `host-policy/lib` 内部依赖且行为不变；skills/技能文档归属盘点与过期状态清理；HK-01 `test/host-sdk-h5.test.mjs` **4/4**；定向回归 17 文件 **92/92**（H1–H5、host-tools、cutover、回环 E2E、S3/S10/S11、boundary、closeout-cleanup、技能契约/桥）；第二宿主 smoke 共用 host 契约断言通过；`kernel-boundary-gates` PASS（kernel 75 / adapters 41 / host 34，0 违规）；`gate:code-size`/`quality:knip:check`(442)/`quality:lint:ledger`(2371)/`gate:checkjs` PASS；`closeout` 29/29（见收口提交与证据）；并发 WIP 未提交。
- 遗留限制：全部 host 包仍 `private: true`、未 npm publish/未建独立仓（D8 维持）；1.0 为仓内 API 冻结，未对外公告；Petri 旧同步审批适配（`approval.js`）保留自有 SQLite 持久化形态，待 UI/API 后续迁移再退役；`host-policy.js`/`host-tools.js` 为 Petri 宿主适配保留；内置领域技能与 Skill 运行时实现留 Petri 宿主（仅文档归属标注）；并发 notes WIP 保留；未操作阿里云。

G0 永久 maintained · G1 进行中（六序按令推进）。
