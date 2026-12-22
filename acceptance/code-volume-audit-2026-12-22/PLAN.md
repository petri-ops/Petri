# 代码体积治理分阶段计划（2026-12-22 · CODE-VOLUME-PLAN-2026-12-22）

> 性质：`advice-only`（只排期不自动开工 · 不占串行槽位）。上游证据：`acceptance/code-volume-audit-2026-12-22/REPORT.md`（基线 `main@12cf2ab39`）。
> 目标：在**证据/契约不失效、行为不变、门禁全绿**的前提下，降低历史资产与结构复杂度；**不以行数下降为 KPI**。
> 纪律：单工作包串行 · 逐阶段发令 · HK-01 红绿先行 · 证据 `acceptance/<pkg>/` · closeout 全绿 · 零新依赖 · 不删 acceptance 证据 · 不碰 7 仓结构与 G1 外部项。

## 1. 盘点结论对计划的约束

- 去重空间已核实上限 **< 2,000 行（<1%）**；死代码/薄 shim 已在上一轮清完；完全重复文件 0 组。
- 唯一有量级空间：**历史测试/脚本**（`block-*` 测试 172 文件 28,860 行 · `g0-*` 脚本 27 文件 23,298 行 · `block-*` 脚本 41 文件 8,425 行，合计约 60,583 行）。
- 另一类收益是维护性而非行数：**大文件**（129 个 >500 行，14 个 >1,000 行，占生产 30.8%）。
- 明确不在默认范围：功能面收缩（6 类 packs / 124 工具 / 36 页面）、vendor 19 包合并（5 包零运行时消费者 6,651 行）、host-sdk 自包含快照 14,934 行、docs/acceptance 治理资产清理。

## 2. 阶段总览

| 阶段 | 内容 | 体量 | 可减行数 | 产出 / 验收 | 启动口令 |
| --- | --- | --- | --- | --- | --- |
| **Phase 1** | 历史测试/脚本引用与覆盖审计（只读） | S–M | 0（产出决策清单） | `DISPOSITION.json` + `AUDIT.md`：60,583 行逐文件分类 keep / merge / archive / delete-candidate，附引用、impact-map/closeout 依赖、替代关系、风险 | `开始 Phase 1` |
| **Phase 2** | 历史资产处置第一批（按 Phase 1 清单） | S（每批 ≤10 文件） | 由清单定，预期 1–3 万行（上限 60,583） | 逐批 HK-01 红绿 + 定向测试 + closeout；归档保留索引/证据，不删证据；行数/文件数前后对账 | `开始 Phase 2` |
| **Phase 3** | 真重复收敛（8 组已核实 ~600–700 行） | S | ~600–700 行（上限 <2,000） | 按域 2–3 个小切片；行为不变测试 + 门禁；跨层工具标签映射需先定单源方案（前端不消费 libs） | `开始 Phase 3` |
| **Phase 4** | 大文件拆分（Top 5–8，维护性） | M | **0**（不减总行数） | 每次一个文件/域；`tsc` + 定向测试 + code-size 基线随提交重打 + closeout；明确不承诺减行 | `开始 Phase 4` |
| **Phase 5** | 复盘收口（指标、台账、是否继续） | S | — | 更新 REPORT 数字、登记决策、给出继续/停止建议 | `开始 Phase 5` |

## 3. 分阶段细节

### Phase 1 · 历史测试/脚本引用与覆盖审计（只读，先做）

- 范围：`test/block*-*.test.mjs`（172 文件 28,860 行）、`scripts/block*-*.mjs`（41 文件 8,425 行）、`scripts/g0-*.mjs`（27 文件 23,298 行）；不含 `test/` 非 block 测试与 `post-*` 等。
- 方法：读 `git log -1`（最后改动/对应工作包）· 全文引用扫描（package.json、closeout 链、`test/impact-map.json`、`.github/workflows`、`.agents/skills`、其他 test/scripts/docs）· 是否被 `test:all` 收集 · 是否对应已收口工作包 · 是否存在后继替代测试/脚本。
- 分类：
  - **keep**：仍守卫现行契约/被引用/被 closeout 或 impact-map 选中；
  - **merge**：与后继测试/脚本覆盖同一不变量，可合并保留断言；
  - **archive**：一次性验收驱动、零引用、对应工作包已收口（归档到证据目录并保留索引，不删证据）；
  - **delete-candidate**：零引用且无证据/契约职责（仅登记，删除需 owner 确认）。
- 产出：`acceptance/code-volume-phase1-2026-12-22/{AUDIT.md,DISPOSITION.json}`；给出各类别文件数/行数、第一批 ≤10 文件建议、预计可减行数。
- 停止条件：若 keep 占比高（可处置行数 < 总历史资产 20%），直接建议停止，不硬凑行数。
- 验收：只读零产品代码改动；数据可复跑；结论与引用证据逐文件可追溯。

### Phase 2 · 历史资产处置第一批

- 仅处理 Phase 1 判为 archive/merge 且经 owner 确认的项；每批 ≤10 文件，独立工作包、独立收口。
- 红线：不删 `acceptance/` 证据；不删仍被任何 test/script/impact-map/closeout 引用的文件；不删 G0/G1 资格证据；归档保留可追溯索引；impact-map/knip 基线同步。
- 验收：HK-01 红→绿；定向测试 + closeout 全绿；`docs:reconcile` 零候选；前后行数/文件数对账落报告。

### Phase 3 · 真重复收敛（可选，小收益）

已核实候选：`toolActivity.ts` ↔ `tool-events.js`（182）· `macos-oss-updater.js` ↔ `windows-release-updater.js`（108）· workspace `command-tools` ↔ `process-tools`（91）· `git-diff` ↔ `git-show`（68）· `pack-scientific-profiles` ↔ `pack-workflow-templates`（55）· office preview/helpers（36）· 几组 CSS 31–45。误报对（`ResultArtifactShell`/`db.js`/类型文件）不动。
切片建议：3-1 updater 解析共享（shell 内，低风险）；3-2 git tools helper（server 内）；3-3 workspace tools helper；3-4 tool 标签单源（跨层，先定方案）；CSS 对最后或不做（观感/主题门禁成本高）。

### Phase 4 · 大文件拆分（可选，维护性，不减行数）

候选（Top 5–8）：`SvgEditorViewer.tsx` 1,727 · `scene3d.js` 1,278 · `agent-task-store.js` 1,271 · `learning.js` 1,256 · `spawn-agent-tools.js` 1,086 · `RightFileTree.tsx` 1,079 · `result-compare-service.js` 1,072 · `WorkspaceSummaryCard.tsx` 1,033。CSS 大文件不拆（级联风险、不减行）。
每个切片只拆一个文件/域；纯搬运零行为变化；`quality:types` + 定向测试 + code-size 基线重打 + closeout；不改变导出面（knip 保留面同步）。

### Phase 5 · 复盘收口

- 汇总各阶段实际减量（文件/行/维护面）与门禁结果；更新 `REPORT.md` 数字；决定是否开第二批/停止；未做项留候选池。

## 4. 决策点（owner 一句话）

- **D1（Phase 1 后）**：archive/merge 处置边界——默认只允许零引用、非证据、非契约项；任何删除需 owner 逐项确认。
- **D2（Phase 2 后）**：是否继续第二批；若第一批收益/风险不划算，直接停。
- **D3（Phase 4 前）**：是否接受「不减行数、只降维护复杂度」。
- **D4（默认不做）**：功能面收缩、vendor 包面/快照、docs/acceptance 清理——均需 owner 单独立项裁决。

## 5. 预期与诚实边界

- 真正行数减少主要来自 Phase 2；Phase 3 约 600–700 行；Phase 4 为 0；Phase 1 本身 0。
- 历史测试/脚本中大量仍是现行契约守卫，**可处置比例未知**；若低于 20%，本计划应止损，而不是为达标删保护。
- 本次计划仅落档于 `acceptance/code-volume-audit-2026-12-22/PLAN.md`，未登记 `docs/DOC-REGISTRY.json`、未提交；如需升格为正式工作包/入库，按治理流程登记后开工。

## 6. 发令方式

逐阶段：「开始 Phase 1」「开始 Phase 2」…；或整段预授权：「按 PLAN 推进，遇裁决点停下」。建议从 **Phase 1（只读审计）** 开始，零风险拿到处置清单后再决定是否做 Phase 2。
