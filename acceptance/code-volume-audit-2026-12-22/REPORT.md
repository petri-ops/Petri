# Petri 代码体积与重复度盘点（2026-12-22 · 只读）

> 工作标签：`CODE-VOLUME-AUDIT-2026-12-22`（advice-only · 只读盘点 · 零产品代码改动）。
> 基线：`main@12cf2ab39`（2026-12-21 VENDOR-LAYOUT 收口），工作树干净（盘点产出前）。
> 证据/数据：`acceptance/code-volume-audit-2026-12-22/{audit.mjs,metrics.json,hotspots.tsv,package-matrix.tsv,clone-pairs.tsv}`。
> 复跑：`env -u NODE_OPTIONS node acceptance/code-volume-audit-2026-12-22/audit.mjs`（只读，重写本目录 4 个数据文件）。

## 1. 结论摘要

1. **体积大，但重复度低**：生产代码 302,812 行（去空行 281,010）；JS/TS 6 行窗口重复率 **0.6%**、CSS 8 行窗口重复率 **0.6%**、生产文件零完全重复。逐对核实后真实重复上限 **< 2,000 行（< 1%）**。
2. **死代码红利已吃完**：上一轮 `FEATURE-SLIMMING S0–S4`（2026-12-18）已证 REST 374 / knip 250 无真死候选、46 个薄 shim 已删；本轮扫描未发现新的死文件/完全重复文件。
3. **真正的重量来自三处**：① 功能面广度（650 后端文件 / 757 前端文件、124 工具、6 类领域包、36 页面）；② 治理资产（测试 147,501 行 + 工程脚本 71,659 行 = 主仓 **41.8%**）；③ 大文件集中（129 个 >500 行文件占生产代码 30.8%）。
4. **大文件多、重复少、历史资产重**：`server/helpers` 42,435 行 / 250 文件、`domain` 31,070 / 115；前端 `copilot` 36,303 / 209、`desktop` 24,782 / 120；历史 `block-*` 测试 172 文件 28,860 行、`g0-*` 脚本 27 文件 23,298 行。
5. **建议**：**不启动「大规模瘦身」工作包**；去重上限 <1%，不值得独立投入。若仍要减量，唯一有量级的候选是「历史测试/脚本引用与覆盖审计」（先只读判定，再逐批处置），而非删代码。维护性收益另算（拆分 Top 大文件，不减总行数）。

## 2. 口径

- 行数 = 原始行（含空行/注释），与 `wc -l` 对齐；另给去空行数。
- 主仓层级互斥：前端生产（`frontend/src` 非测试 ts/tsx/css）· 服务层（`server/**/*.js`，排除 `node_modules`）· Electron 壳层（`src/**/*.js`，排除 `src/database`、`src/migrations`）· 数据层（`src/migrations/*.sql` + `src/database/*.js`）· 共享库 `libs`；测试单列（`test/**` + 前端 `*.test.*`）；工程脚本 `scripts`；sidecars 单列。`evals/` 仅 JSON 数据集，不计代码。
- 独立仓：`vendor/*` 19 个包级符号链接 → 7 个独立仓的挂载包（47,140 行）；host-sdk 仓内自包含 kernel 快照（115 文件 / 14,934 行代码，`packages/vendor.lock.json` 锁定）**不在 vendor 挂载面**，单列且不计入有效总量（by design，2026-12-19 R1 选 c）。
- 与 2026-12-22 上一轮口头统计的差异：上一轮含 `evals` JSON 1,739 行、未含 `src/database` 319 行、独立仓含 host-sdk 快照；本轮按代码扩展名统一口径，主仓 524,410 行、独立仓挂载面 47,140 行，全项目有效 **571,550 行**。

## 3. 总量与分布

| 层级 | 目录 | 文件数 | 原始行 | 去空行 | 说明 |
| --- | --- | ---: | ---: | ---: | --- |
| 前端生产 | `frontend/src` | 757 | 147,016 | 135,688 | tsx/ts/css；36 page / 253 component / 29 hook |
| 服务层 | `server` | 650 | 135,882 | 126,996 | helpers 42,435 / domain 31,070 / agent-tools 18,148 / routes 14,242 / 顶层 7,567 / packs 7,227 / mcp 6,248 |
| Electron 壳层 | `src` | 118 | 16,746 | 15,465 | main 5,658 / ipc 5,766 / 顶层 4,335 / plugin 981 |
| 数据层 | `src/migrations` + `src/database` | 31 | 1,238 | 1,116 | 29 SQL 迁移 919 + database js 319 |
| 共享库 | `libs` | 23 | 1,930 | 1,745 | libcore + shared-pack-assets + shared-telemetry |
| sidecars | `sidecars` | 14 | 2,438 | 2,202 | Swift / C# / runner |
| **主仓生产** | — | **1,593** | **305,250** | **283,212** | 含 sidecars；核心四层（不含 sidecars）302,812 |
| 测试 | `test` + 前端测试 | 1,003 | 147,501 | 133,019 | Node 537 文件 88,685 / 前端 466 文件 58,816 |
| 工程脚本 | `scripts` | 249 | 71,659 | 67,180 | g0-* 23,298 / 其他 21,641 / block-* 8,425 / kit 7,072 等 |
| **主仓合计** | — | — | **524,410** | — | 测试+脚本占主仓 41.8%；测试/生产 = 48.7% |
| 独立仓（挂载 19 包） | `vendor/*` | 240 | 47,140 | — | kernel 25,926 / host-sdk 9,512 / skill 4,481 / runtime 2,624 / copilot-ui 1,723 / shell 1,485 / pack 1,389 |
| 独立仓快照（不计有效量） | `../petri-host-sdk/packages/{std,kernel-sdk-ts,kernel,kernel-cli}` | 115 | 14,934 | — | by design 自包含；`vendor.lock.json` 逐文件 sha256 |
| **全项目有效合计** | — | — | **571,550** | — | 含 host-sdk 快照则 586,484 |

## 4. 热点与文件尺寸

生产文件 1,579 个（不含 sidecars）：均值 192 行、中位 125、P90 454、P99 973、最大 2,215。

| 桶 | 文件数 | 行数 | 占生产 |
| --- | ---: | ---: | ---: |
| >300 行 | 304 | 161,033 | 53.2% |
| >500 行 | 129 | 93,240 | 30.8% |
| >700 行 | 37 | 38,179 | 12.6% |
| >1,000 行 | 14 | 18,884 | 6.2% |
| <40 行 | 241 | 5,180 | 1.7% |
| <80 行 | 558 | 23,585 | 7.8% |

`gate:code-size` 基线（`acceptance/block-92/size-baseline.json`）：61 文件、50,065 行、最大 2,215（占核心生产 302,812 行的 16.5%）。

### 4.1 最大生产文件 Top 15

| 行数 | 文件 |
| ---: | --- |
| 2,215 | `frontend/src/components/desktop/desktop.css` |
| 1,996 | `frontend/src/components/svg-editor/SvgEditorViewer.module.css` |
| 1,727 | `frontend/src/components/svg-editor/SvgEditorViewer.tsx` |
| 1,406 | `frontend/src/styles/custom.css` |
| 1,301 | `frontend/src/components/desktop/WorkingTreeReview/ReviewMode.css` |
| 1,278 | `server/helpers/scene3d.js` |
| 1,271 | `server/agent-task-store.js` |
| 1,256 | `server/agent-tools/learning.js` |
| 1,086 | `server/agent-tools/spawn-agent-tools.js` |
| 1,079 | `frontend/src/pages/project-workspace/RightFileTree.tsx` |
| 1,072 | `server/domain/result-compare-service.js` |
| 1,037 | `src/main.js` |
| 1,033 | `frontend/src/components/workspace-panels/WorkspaceSummaryCard.tsx` |
| 994 | `frontend/src/components/desktop/TitleBar.module.css` |
| 977 | `frontend/src/components/workspace-panels/LeftPanel.tsx` |

完整 Top 30 见 `hotspots.tsv`。`frontend/src/lib/electron.d.ts` 1,127 行属声明文件，未计入热点排序。

### 4.2 集中目录

- 后端：`helpers` 42,435（250 文件；最大 model3d 3,486 / media 3,436 / agent 3,237）· `domain` 31,070（115）· `agent-tools` 18,148（71）· `routes` 14,242（87）· `packs` 7,227（24）· `mcp` 6,248（26）。
- 前端组件：`copilot` 36,303（209 文件；SimpleChat 13,636 + parts 5,571 + gen-ui 2,148 + renderers 1,716）· `desktop` 24,782（120）· `workspace-panels` 11,950（64）· `work-surface` 6,107（26）· `svg-editor` 5,996（12）· `artifact-core` 4,409（26）。
- 小文件集中：前端 91 个 <40 行、后端 85、壳层 36、数据层 22、libs 7。

## 5. 重复度（启发式克隆检测）

### 5.1 总体

| 指标 | 值 |
| --- | --- |
| JS/TS 扫描文件 / 行 | 1,413 / 302,812 内 JS/TS 部分 |
| JS/TS 6 行窗口总数 / 重复窗口 | 窗口级重复率 **0.6%** |
| CSS 文件 / 行 | 133 / 36,762 |
| CSS 8 行窗口重复率 | **0.6%** |
| CSS 选择器跨文件重复率 | 15.0%（多为 `.actions` / `.title` / `.header` 等通用局部类名） |
| 完全重复的生产文件 | **0 组** |
| CSS 单行重复率 | 79.4%（`display:flex` 等常见声明，**不代表可删**） |

### 5.2 逐对核实的真实重复（含近似）

| 重复行 | 文件对 | 判定 |
| ---: | --- | --- |
| 182 | `frontend/src/components/copilot/toolActivity.ts` ↔ `server/agent-tools/tool-events.js` | 真实：工具名→中文标签映射双份（前后端各一份） |
| 108 | `src/macos-oss-updater.js` ↔ `src/windows-release-updater.js` | 真实：YAML/更新说明解析函数重复（Windows 已复用 compareVersions，可继续复用） |
| 91 | `server/agent-tools/workspace-tools/command-tools.js` ↔ `process-tools.js` | 真实：cwd 解析/进程调用样板重复 |
| 68 | `server/mcp/ide-tools/git-diff.js` ↔ `git-show.js` | 真实：`validateGitRepo` / `truncateHunksByLines` / `countLinesByPrefix` 等重复 |
| 55 | `server/domain/pack-scientific-profiles.js` ↔ `pack-workflow-templates.js` | 真实：`clip` 等小工具重复 |
| 43 / 35 / 31 / 45 | `Model3DGenerateDialog`↔`SketchSpecDialog` CSS · `ScheduleDialog`↔`ScheduledWorkspacePanel` CSS · `Model3DResultViewer`↔`VideoResultViewer` CSS · 三个 renderer CSS 互似 | 真实：对话框/查看器样式块近似 |
| 36 | `frontend/src/lib/office-file-preview.ts` ↔ `pages/project-workspace/helpers.ts` | 真实：扩展名 switch 重复 |
| 93 / 33 / 23 | `ResultArtifactShell.tsx`↔`useResultArtifactModel.ts` · `db.js`↔`db/dataset-analyses.js` · `activeArtifactProjection.ts`↔`ResultView/types.ts` | **误报**：hook 返回值/门面 re-export/共享类型字段，不是逻辑重复 |

结论：已核实真实重复合计约 **600–700 行**，全量上限 **< 2,000 行（生产代码 <1%）**。代码库不是靠复制粘贴膨胀起来的。

## 6. 治理资产重量（非产品代码，但占仓）

- **测试**：1,003 文件 / 147,501 行（Node 537 / 88,685；前端 466 / 58,816）。其中 `block-*` 历史测试 172 文件 **28,860 行**（Node 测试的 32.5%）；阶段计划（upg/nso/harness/qoder/w*）68 文件 7,330；post-* 13 / 1,692；其他 274 / 49,321。Node 测试里 517 个 `*.test.*`、20 个辅助文件。
- **脚本**：249 文件 / 71,659 行。`g0-*` 27 文件 **23,298 行**；`block-*` 41 文件 **8,425 行**；`post-*` 26 / 3,506；`kit/仓` 24 / 7,072；`gate/verify/quality` 15 / 4,058；build/release 13 / 2,853；其他 98 / 21,641。启发式引用扫描仅 3 个脚本（2,412 行）未见引用（`harness-file-index.mjs` 1,902、`upg-p2-02-benchmark-packs.mjs` 360、`ui-design-breakpoints.mjs` 150）——**不代表可删**，可能是人工调用工具。
- **文档**：310 个 md / 49,255 行；注册表 292 条（completed 190 / reference 58 / archived 28 / active 16）。
- **验收证据**：307 个目录 / 2,095 文件 / 52.4 MB；其中代码驱动 47 文件 5,190 行。

## 7. 独立仓与包矩阵（vendor 19 包）

| 仓 | 包数 | 文件 | 代码行 | 运行时消费者（主仓） | 备注 |
| --- | ---: | ---: | ---: | ---: | --- |
| petri-kernel | 6 | 140 | 25,926 | kernel 125 文件 / adapters 50 / std 32 / shared-config 24；kernel-cli 0；kernel-sdk-ts 0 | 主仓最大依赖面 |
| petri-host-sdk | 7 | 49 | 9,512 | host-tools 1 / host-policy 2 / host-protocol 1 / host-executors 5；host-runtime 0 / host-sdk 0 / host-run-state 0 | 另含仓内 kernel 快照 14,934 行（不计挂载面） |
| petri-skill-kit | 1 | 9 | 4,481 | 1 文件（server） | |
| petri-runtime-kit | 1 | 13 | 2,624 | 1 文件（shell） | |
| petri-copilot-ui | 1 | 7 | 1,723 | 3 文件（frontend） | |
| petri-shell-kit | 2 | 14 | 1,485 | electron-security 6 / electron-backend 5 | 冻结新增（owner 裁决） |
| petri-pack-kit | 1 | 8 | 1,389 | 5 文件（server 4 / libs 1） | |
| **合计** | **19** | **240** | **47,140** | 14 包有运行时消费者 | 5 包零运行时消费者：kernel-cli 2,378 · host-runtime 1,815 · host-sdk 1,468 · host-run-state 648 · kernel-sdk-ts 342（合计 6,651 行，均由 scripts/test/config 消费） |

- 跨仓依赖边：仅 kernel 仓与 host-sdk 仓内的 `kernel-cli` 快照依赖 `@petri/kernel` / `@petri/std`（同仓/快照内），**无跨仓依赖**，`gate:repo-isolation` 语义成立。
- 包面判断：19 包中 5 包无运行时消费者但承担测试/协议/第二宿主职责（`minimal-host`、协议服务）；7 仓同层是 owner 2026-12-19 裁决，**不属 Agent 可自行合并的范围**。

## 8. 候选切片排序（若仍要动）

| # | 候选 | 可减量估计 | 风险/成本 | 判断 |
| --- | --- | --- | --- | --- |
| 1 | 真重复收敛（上表 8 组） | 已核实 ~600–700 行；上限 <2,000 行 | 低（行为不变 + 定向测试 + closeout） | **收益 <0.4%，不值得独立立项**；可随邻近改动顺手做 |
| 2 | 历史测试/脚本治理（block-* 测试 28,860 + g0-* 脚本 23,298 + block-* 脚本 8,425 ≈ 60,583 行） | 潜在 1–3 万行（需逐文件判「仍守卫 / 已被取代 / 一次性驱动」） | 中高（契约、证据链、impact-map、验收可追溯） | **唯一有量级的候选**；先做只读「引用与覆盖审计」，不直接删 |
| 3 | 巨型文件拆分（14 个 >1,000 行 / 37 个 >700 行） | **0 行**（不减总行数） | 低–中（测试网在） | 维护性切片，不是体积切片；收益是认知负担 |
| 4 | 小文件归并（241 个 <40 行，5,180 行） | 行数≈0；文件数最多减 ~200 | 低 | 机会主义，不立项 |
| 5 | 功能面收缩（6 类 packs 7,227 行、124 工具、36 页面、253 组件） | 可能数万行 | 高（产品能力与方向，需 owner 裁决） | 不建议现在做；与「通用内核 + 领域包放大器」方向冲突 |
| 6 | Vendor 包面 / host-sdk 快照（6,651 行零运行时包 + 14,934 行快照） | 0–6,651 行（快照 by design 不动） | 高（owner 7 仓同层裁决 + 自包含契约） | 维持现状，待 owner 裁决 |

## 9. 建议

1. **不立项「代码量优化」工作包**：可安全减少的空间 <1%，不值得用串行槽位和门禁成本去换；死代码/薄 shim 已在上一轮清完，本轮零完全重复文件。
2. **若目标就是「让仓库变轻」**：唯一下一步是只读的「历史测试/脚本引用与覆盖审计」（候选 #2），判定 6 万行历史资产里哪些已失效可归档/合并；这是证据与契约审计，不是删代码，预计 S–M。
3. **若目标是「好维护」**：做 Top 大文件拆分（候选 #3），但明确它不减总行数；当前 `gate:code-size` 棘轮已守住新增膨胀，维持即可。
4. **不做**：为行数删页面/路由/工具/测试；动 host-sdk 快照与 7 仓结构；在没有使用数据前砍功能面。
5. 本次盘点只新增 `acceptance/code-volume-audit-2026-12-22/` 证据，未改任何产品代码、未提交；是否登记为正式工作包/入库由 owner 决定。

## 10. 局限

- 克隆检测是行级窗口启发式（6/8 行），会漏掉改名重复、会误报门面/类型/接口重叠；已对 Top 对逐对人工核实。
- `scripts` 引用为文本启发式（package.json、workflows、impact-map、.agents/skills、test、scripts 全文），动态拼接路径可能漏计。
- 行数含空行/注释；未做 AST 级复杂度/圈复杂度分析。
- `vendor` 包消费按字面包名/`vendor/<dir>` 计数，经动态路径或重导出的消费可能漏计（如 runtime-kit 内部解析 protocol 文件）。
