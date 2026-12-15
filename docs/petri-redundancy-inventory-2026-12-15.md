# Petri 冗余盘点 — 删 / 并 / 留（2026-12-15）

- **盘点头**：`bdd7d5680`（HOST-SDK-H5 收口后）；范围：只读盘点 + 本清单落档，**未删除、未改动任何产品代码或旧路径**。
- **依据**：`git status` / `git worktree list`、`docs/shim-retirement-ledger.md`、`npx knip --no-exit-code`（未含忽略项）、定向 grep/文件读取、H5 冻结记录与归属盘点。knip 读数为上述 HEAD 实测；清理前须重跑。
- **使用方式**：本清单是**建议与证据**，不是执行授权；每条清理/合并动作等用户确认后按 `petri-project-governance` 另开工作包执行（HK-01、定向回归、closeout、证据）。

## 0. 摘要

- 已退役：`core/petri-server/kernel-protocol/client.js`（H5 删除，仅留台账记录）。
- 建议优先确认的小项：ledger 计数漂移（§2 标题 28 vs 27 行）、2 份过期元数据文档（历史草案 / 内核计划标题）、3 个未使用依赖、`knip.json` 配置冗余、根目录误生成的 `undefined/`。
- 不建议直接删：9 个零引用 shim（合同测试/脚本仍有引用，需先解引用）、`approval.js` 旧同步审批（行为与持久化耦合）、迁移器（不同命名空间）、`resources/skills` 与内置 pack、acceptance 证据类未用文件。
- 未提交并发 WIP 与未跟踪临时文件全部保持原样，未纳入本提交。

## 1. 删（候选）

| ID | 路径 | 证据 / 理由 | 风险 | 建议动作 | 影响范围 |
| --- | --- | --- | --- | --- | --- |
| DEL-1 | `core/shared-backend/llm-providers/dashscope-vision.js`、`.../dashscope.js`、`core/shared-backend/loop-controller.js`、`core/shared-backend/loop-stall-resume.js` | 台账 §1 标 0/0 引用；H1/H5 迁移后真实实现已在 `core/packages/kernel-adapters` / `core/packages/kernel` | 中（仍可能被 parity 测试/脚本引用） | 先清理引用与台账，再删除；或保留到 2027-03-31 复核 | shared-backend / kernel-adapters / kernel / 测试 |
| DEL-2 | `core/petri-server/helpers/approval/permissions-contract.js`、`helpers/harness/approval-tiers.js`、`helpers/harness/artifact-verify.js`、`helpers/harness/harness-state.js`、`helpers/tools-executor/tool-result-misc.js` | 台账 §2 标 0/0 引用；kernel 内已有对应实现 | 中（`test/agent-kernel-sdk-s4.test.mjs`、`test/upg-p1-01-harness-v2.test.mjs`、`scripts/agent-kernel-sdk-s0/s1/s7` 等仍可能引用） | 先剥离/改写合同测试与脚本引用，再删除；删除前更新 `docs/shim-retirement-ledger.md` | petri-server helpers / kernel / 测试 / 脚本 |
| DEL-3 | `frontend/package.json` 的 `@codemirror/lint`、`remark-admonitions`；根 `package.json` 的 `@electron/rebuild` | knip `Unused dependencies (4)` / `Unused devDependencies (2)`；源码定向 grep 未发现直接引用（`infima`/`occt-import-js`/`dependency-cruiser` 为误报，见 §3） | 中（需确认 lockfile、构建脚本、间接 peer/optional 需求） | 逐项核对后移除声明并重生成 lockfile；跑前端 build + 打包相关静态门 + `quality:knip:check` | frontend/package.json(+lock)、根 package.json(+lock)、构建 |
| DEL-4 | 根目录 `undefined/`（`undefined/backups/petri.db.auto-2026-12-15.bak`） | 2026-12-15 08:21 生成的字面 `undefined` 路径；不在 `git status` 中；疑似某脚本备份路径变量未定义产生 | 低（但备份文件可能含敏感数据） | 确认内容与生成来源后安全删除，并检查对应脚本是否会把路径写成 `undefined` | 本地工作区（非 Git 跟踪） |
| DEL-5 | `knip.json` 冗余配置（顶层 `src/main.js`/`src/**/*.js` 与 workspaces 重复；未使用的 ignore `core/petri-server/build/**`、`**/__fixtures__/**`、ignoreDependencies `typescript`/`@types/react`/`electron`/`react`/`gitleaks`；frontend no-match entry；冗余 entry） | knip `Configuration hints (11)`；与 `quality:knip:check` 基线联动 | 低-中（改配置可能改变 knip 计数与基线） | 单独一轮清理配置并同步 knip 基线；不改变产品代码 | `knip.json`、`test/knip-baseline.json`、knip 门禁 |
| DEL-6 | 未使用导出的批量裁剪（knip `Unused exports (80)`、`Unused exported types (127)`） | knip 读数；多为历史辅助/类型，需逐项核对动态引用 | 中（动态 require/反射/外部测试可能引用） | 先按目录分批核对，再从内部导出收敛；不改公共包 `1.0.0` 冻结 exports | 前端/内核/宿主包/测试 |

> 说明：`core/packages/host-*` 的公共 exports 已由 `host-sdk.v1.freeze.json` 锁定，**不在 DEL-6 清理范围**；任何破坏性变更走冻结策略。

## 2. 并（合并 / 收口候选）

| ID | 路径 / 项 | 证据 / 理由 | 风险 | 建议动作 | 影响范围 |
| --- | --- | --- | --- | --- | --- |
| MERGE-1 | `core/petri-server/kernel-protocol/approval.js` + `core/petri-server/helpers/approval/approval-persistence.js` + `@petri/host-policy` / `@petri/host-runtime` 审批 | 台账 §5 保留的 Petri 旧同步审批适配与自有 `approval_persistence` KV；H3 已有 `host_approvals` async 存储与 `host-policy` 审批服务 | 高（同步调用契约、已有持久化数据、审批路由/重启历史/安全语义） | 保持双轨；待 Petri UI/API 迁到 host-policy 审批后再并轨/退役，作为独立工作包 | kernel-protocol、shared-backend 审批、host-policy/host-runtime、前端审批界面 |
| MERGE-2 | `src/migration-runner.js` vs `core/packages/host-runtime/lib/migrations.js` | 两个迁移器：桌面 SQL 迁移 `schema_migrations` vs host-runtime `host-schema_migrations` 命名空间，分别服务 Petri 桌面与通用宿主 | 高（存量 DB 29 migrations、checksum/备份/回滚语义） | 暂留两套；若 Petri 未来改用 host-runtime store 再评估统一迁移入口 | `src/database`、`src/migrations`、host-runtime、Petri 数据升级 |
| MERGE-3 | `frontend/src/components/editor/integration/PetriOpenFileDevBridge.tsx`、`frontend/src/components/work-surface/SceneConstraintEditor.tsx`、`frontend/src/components/workspace-panels/Model3DResultViewer.tsx` | knip `Duplicate exports (3)`：同组件同时有 `default` 与具名导出 | 低-中（调用方可能混用两种导入） | 统一为单一导出并更新 import；跑前端测试与 typecheck | 前端组件及其调用方 |
| MERGE-4 | 未使用 shim 与真实实现（DEL-1/DEL-2） | 当前旧路径为薄转发 shim，真实实现在 `core/packages/kernel*` | 中 | 按 DEL-1/DEL-2 先解引用再收敛；不把在用 shim 一起删 | shared-backend / petri-server / kernel |
| MERGE-5 | `@petri/kernel/sdk/protocol.js`（230 行）与 `@petri/kernel-sdk-ts/protocol.js`（157 行） | 文件头注明：前者保留服务端实现，后者为 canonical protocol v1 wire core，由契约测试对账 | 中-高（涉及冻结 protocol v1 schema 与 kernel 边界） | 当前判定为**职责分工、留**；仅作为 protocol v2 设计时的合并/去重议题，不现在合并 | kernel / kernel-sdk-ts / protocol 契约测试 |

## 3. 留（保留 / 暂不处理）

| ID | 路径 / 项 | 证据 / 理由 | 风险（若删/动） | 建议 |
| --- | --- | --- | --- | --- |
| KEEP-1 | `core/petri-server/kernel-protocol/host-policy.js`（98 行）、`host-tools.js`（491 行） | H5 纯宿主迁移后仅经 `@petri/host-policy` / `@petri/host-tools` 公共入口；Petri 工具目录与策略适配仍在使用 | 高（Petri 协议工具/审批行为回归） | 保留；待工具目录进一步迁移公共包时再评估收窄 |
| KEEP-2 | `core/petri-server/kernel-protocol/approval.js`（375 行）、`helpers/approval/approval-persistence.js`（71 行） | Petri 旧同步审批 + `protocol_approval` 持久化通道，云端审批路由/重启历史/幂等仍依赖 | 高 | 保留至审批 UI/API 迁到 host-policy 后按 MERGE-1 退役 |
| KEEP-3 | 在用 shim/binder（台账 25 + 22 + 24 = 71 项） | `docs/shim-retirement-ledger.md` 统一登记；仍被判为在用兼容层 | 中-高 | 保留，按台账 2027-06-30 或 v2.0 先到者复核 |
| KEEP-4 | Knip `Unused files (235)` 中：`.agents/skills/petri-dev-infra/dev-verify/flows` 159 项、`acceptance/block503-outputs/yi-rest` 34 项及 acceptance 证据、`resources/built-in-packs`/`resources/gen-ui/vendor` 等 | dev-verify flows 由 runner 动态加载；acceptance 属验收证据（策略要求保留原路径）；内置 pack/vendor 为产品资源候选 | 高（删证据或动态入口会破坏验收/功能） | 不自动删；可为动态目录补 knip entry/ignore，或另立归档工作包；验收证据不按普通文档搬移 |
| KEEP-5 | knip 未用依赖中的误报：`infima`、`occt-import-js`、`dependency-cruiser` | `infima` 在 `frontend/src/styles/global.css` `@import`；`occt-import-js` 在 `core/petri-server/helpers/cad-exchange.js` 动态 `require`；`dependency-cruiser` 供 `scripts/arch-cycles-gate.mjs` 使用 | 中（构建/架构门禁断裂） | 保留（配置忽略或保持现状） |
| KEEP-6 | `src/migration-runner.js` 与 `core/packages/host-runtime/lib/migrations.js` | 命名空间与宿主不同，当前各自在用 | 高 | 保留双轨，按 MERGE-2 观察 |
| KEEP-7 | `.agents/skills` 7 项、`resources/skills` 14 个内置产品技能、技能归属文档 | H5 已按「Petri 宿主专用 / 迁去内核仓 / 共享」标注；`tools/skills` 运行时仍为 Petri 宿主能力 | 中 | 保留；归属调整需单独裁决，不删运行时实现 |
| KEEP-8 | `package.json` 的 277 个 scripts（含大量一次性 acceptance/live/verify 脚本） | 多数对应历史工作包验收、证据复现或 dev-verify；脚本命名无重复执行入口 | 中 | 不批量删；先整理索引/归档规则，按工作包确认后再收口 |
| KEEP-9 | `core/packages/host-*` 6 个包与 `host-sdk.v1.freeze.json` | H5 API 1.0 冻结；`private: true`，无 npm publish/独立仓 | 高 | 保留；1.x 只允许可选字段/新 feature，破坏走 2.0 |
| KEEP-10 | 根目录用户资产/日志/本地状态（`.petri-*`、`.dev-stack-live.log`、`assets/`、`petri-logo-concepts*`、`tmp-*` 等未跟踪项） | 并发 WIP 或用户资产；归属未确认 | 高（误删用户工作） | 保持原样，等待所有者处理 |

## 4. 过期文档 / 元数据候选

| ID | 文档 | 现状 / 证据 | 建议动作 | 风险 |
| --- | --- | --- | --- | --- |
| DOC-1 | `docs/shim-retirement-ledger.md` | 摘要写 helpers shim 27（在用 22 / 零引用 5），§2 标题却写「薄 shim（28）」，表内实际 27 行 | 标题 28→27，与摘要/表一致（待确认后改） | 低 |
| DOC-2 | `docs/host-sdk-public-api-draft-2026-12-15.md` | 历史草案仍含 `0.1.0-preview.0` 示例、旧兼容矩阵、待拍板 D1–D9 及已删除的 `kernel-protocol/client.js` 引用；H5 已冻结 1.0.0 | 文档顶部加「历史草案 / 已由 H5 冻结记录取代」指针；保留正文历史，不改写 History | 低 |
| DOC-3 | `docs/agent-kernel-sdk-plan-2026-12-15.md` | 标题仍为「planned / queued」，正文与 §HOST-SDK-H5 已记录 H5 完成、1.0 仓内冻结；registry phase 仍是旧的 S0–S11 描述 | 待 owner 确认后更新标题/phase/notes 为 completed/H5 已收口（或明确仍保留 living-plan active 表述） | 低 |
| DOC-4 | `docs/host-sdk-h1..h4-*.md` | 记录的是当时 preview 版本与被取代的旧 shim 路径 | 保留为历史证据，不改写；仅在需要时加指向 H5 的「后续状态」链接 | 低 |
| DOC-5 | `docs/DOC-REGISTRY.json`、`docs/README.md`、`docs/post-k7-readings-single-source.json` 当前工作区改动 | 并发 notes WIP（`GENERAL-AGENT-SDK-NOTES-2026-12-15`），非本轮盘点内容 | 保留不动；不当成过期文档清理 | 中（误提交/覆盖 WIP） |
| DOC-6 | 技能文档与 project skills | H5 已清理「设计稿（待实现）」并加归属标注；`docs/project-skills-ownership-2026-12-15.md` 已登记 | 无额外过期项；后续按归属迁移时更新 | 低 |

## 5. 未提交并发 WIP / 未跟踪项（保持不动）

- 已修改（未暂存、未提交）：`docs/DOC-REGISTRY.json`、`docs/README.md`、`docs/post-k7-readings-single-source.json`（并发 notes WIP）。
- 未跟踪：`.agents/skills/petri-dev-infra/dev-verify/flows/e02-delegated-walk.cjs`、`docs/general-agent-sdk-notes-2026-12-15.md`、`docs/archive/checkpoints/audit-log-through-2026-11-27.r20261129T041759Z.md`、`acceptance/cleanup-retirement/`、`acceptance/cultural-watermark/live-minimal/`、`acceptance/evals/*.json`、`acceptance/harness-observability/L3-PROCESS-RESTART-BOUNDARY.md`、`acceptance/nso-2026-11-06/...summary-*.json`、`acceptance/stall-live-2026-11-19/`、`acceptance/stall-verify-2026-11-19/`、`assets/`、`model3d/enclosure-120x80x30-wall3p0.scene3d.json`、`petri-logo-concepts.miora`、`petri-logo-concepts_assets/`、`tmp-block342-live/`、`tmp-review/`。
- 本盘点提交只新增/登记本清单文档；不改上述文件。`undefined/` 见 DEL-4（未跟踪/非版本库）。

## 6. Worktree / 目录卫生观察（不动手）

- `git worktree list`：当前主 worktree `Petri`（`bdd7d5680`）；`/private/tmp/petri-gh-pages` 标 `prunable`（`gh-pages` `3f4e9913b`）；另有 7 个 Orca worktree（`orca/workspaces/Petri/{barnacle,crinoid,item96-md-image-fix,w0a-gates,w0b-backend,w0c-frontend,w1a-docs-pack}`）。
- 建议：由 owner 确认后先 `git worktree prune` 清理 prunable 项，再逐个确认 Orca worktree 是否有未提交工作；本轮不创建/不删除/不清理任何 worktree。

## 7. 建议执行顺序（确认后）

1. **低风险文档/配置小项**：DOC-1/2/3、DEL-5（knip 配置）、DEL-4（确认后）。
2. **依赖清理**：DEL-3（逐项验证 + lockfile + 构建/knip 门）。
3. **零引用 shim**：DEL-1/DEL-2 先解引用合同测试/脚本，再删并更新 `shim-retirement-ledger.md`。
4. **合并/退役大项**：MERGE-1（审批双轨）、MERGE-2（迁移器）另开工作包，不混入小清理。
5. **导出裁剪** MERGE-3/DEL-6 最后做，避免与冻结包/动态引用冲突。

> 未执行任何删除或修改；以上动作均等待用户确认。
