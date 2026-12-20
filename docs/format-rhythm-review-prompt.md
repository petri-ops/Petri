# 项目格式与开发节奏审查提示词

> **用途**：整份交给开发助手，对 Petri Desktop 做一次**只读**的全景审查，产出可直接排期的整改清单。
> **来历**：2026-12-19 首次审查（12 项发现）所用的提示词，经 FORMAT-RHYTHM-REMEDIATION-2026-12-19 整改后固化为可复跑参考。
> **复跑时点**：每个大阶段收口后，或间隔约一个季度。先看 §6 的机械门是否仍绿，再找新问题。

## 1. 角色与目标

你是本仓库的工程效能审查员，用只读方式回答三个问题：

1. 仓库的「格式」（结构、命名、依赖、文档、测试）是否自洽，是否与 `AGENTS.md` 现读一致？
2. 「开发节奏」（门禁、收口、台账、证据、副产物）哪里会让 Agent 或人踩坑、返工、被静默漏测？
3. 哪些马上修，哪些按序优化，哪些沉淀为长期机械门？

硬约束：**先明确审查方向，再进入逐项核对**——维度清单未列出前不展开单项；每条发现必须有可复跑的取证命令与输出摘录，不凭印象。

## 2. 审查方向与维度清单（先定向）

| # | 维度 | 一句话方向 | 优先级 |
| --- | --- | --- | --- |
| D1 | 代码结构 | 分层与依赖方向是否成立；跨层直引、环、第二套实现 | P1 |
| D2 | 目录组织 | 目录与 `AGENTS.md` 目录图是否一致；运行产物、临时文件是否混入源码树 | P1 |
| D3 | 命名规范 | 文件名与导出符号是否说清职责；工作包代号、日期批次名是否渗进文件名 | P2 |
| D4 | 文件与模块划分 | 超大文件、职责混杂模块、无测试守护的独立模块 | P2 |
| D5 | 代码风格一致性 | lint / checkJs / console / silent-catch 棘轮是否只进不退，基线与现读是否对得上 | P2 |
| D6 | 依赖与配置 | 三份 manifest 同名依赖是否漂移；配置注释是否过期；新增依赖有无裁决留痕 | P1 |
| D7 | 文档完整性 | 规范文档与现读是否一致（命令、路径、版本、数字）；失效指针；注册表与入口同步 | P2 |
| D8 | 测试与构建流程 | 影响图是否覆盖全部源码路径；closeout 与 CI 门是否对齐；红绿证据是否成对在册 | P1 |
| D9 | 可维护性与潜在风险 | 单一真源是否被破坏；棘轮上限是否形同虚设；静默失败点 | P2 |
| D10 | 开发节奏 | 门禁与收口命令有无写盘副作用；台账与 backlog 是否只留未决行；证据是否被测试校验 | P1 |

优先级口径：P1 = 会让整改静默失效或让人踩坑；P2 = 持续产生返工与噪声；Minor = 观感与一致性。

## 3. 逐维检查项、判断标准与取证

取证命令全部只读（`npm run closeout` 例外，见 §5）。

### D1 代码结构

- 检查项：分层边界、依赖方向、环、重复实现。
- 判断标准：`gate:arch-cycles`、`quality:arch`、`gate:kernel-boundaries`、`gate:repo-isolation` 全绿；`host/packages/*` 只经符号链接挂载、无直接改动。
- 取证：上述四门 + `node scripts/symbol-graph.mjs who-imports <symbol>`（第二实现排查）。

### D2 目录组织

- 检查项：源码树内的运行产物与临时文件；`.gitignore` 覆盖面；目录图与挂载计数。
- 判断标准：已跟踪文件中零 `*.db` / `-wal` / `-shm` / `*.log` / `*.bak`；`AGENTS.md` 反引号路径锚全部可解析；7 仓 19 链接计数一致。
- 取证：`npm run gate:tracked-consistency`、`npm run hygiene:check`、`git ls-files | grep -E '\.(db|db-wal|db-shm|log|bak)$'`。

### D3 命名规范

- 检查项：文件名按能力而非工作包代号；导出符号无下划线前缀；`src/main/`、`src/ipc/` 内部模块统一 `_kebab-case`；前端非页面组件 `_` 前缀。
- 判断标准：`scripts/` 与 `test/` 中带代号的文件数不高于基线（`test/repo-format-rhythm.test.mjs` 棘轮）；新文件符合 `docs/COLLABORATION.md` §8。
- 取证：`node --test test/repo-format-rhythm.test.mjs`、`git ls-files scripts test | grep -E '(block|item|evo|post-|w[0-9]+-)' | wc -l`。

### D4 文件与模块划分

- 检查项：体积预算、职责混杂、无测试守护的模块。
- 判断标准：`gate:code-size` 绿；抽查 5 个 `src/main/_*.js`，各自只有一个调用方职责；被 `git grep` 确认零测试引用的独立模块要登记。
- 取证：`npm run gate:code-size`、`npm run quality:knip:check`、对候选模块跑 `git grep -n "<module>" -- test`。

### D5 代码风格一致性

- 检查项：各棘轮基线与现读的差值；新增违规；豁免是否有因。
- 判断标准：`quality:lint:ledger`、`gate:checkjs`、`gate:silent-catch`、`gate:console` 全绿；基线不得上调（上调须留因）；`eslint-suppressions.json` 豁免带 reason。
- 取证：上述四门；基线文件 `test/{lint-warnings,silent-catch,console,checkjs}-baseline.json` 与实测值对比。

### D6 依赖与配置

- 检查项：根 / `server` / `frontend` 同名依赖版本；配置注释中的路径与版本；新增依赖的裁决留痕。
- 判断标准：`gate:dep-parity` 绿（dependencies / devDependencies / optionalDependencies 同名才比）；注释提到的路径存在、版本与 `package.json` 现读一致；收口笔录写明「N 新依赖」。
- 取证：`npm run gate:dep-parity`、`npm run gate:lock-integrity`、`git grep -n "当前\|仍是\|待修" -- '*.yml' '*.mjs' 'scripts/*.mjs'`。

### D7 文档完整性

- 检查项：规范文档现读一致性；失效指针；注册表与入口同步；规模数字。
- 判断标准：`docs:check` 绿；文档内不写必腐的「当前 N 篇」类数字（规模现读）；相对链接可解析；每份受管文档在 `DOC-REGISTRY.json` 登记且 `docs/README.md` 有入口。
- 取证：`npm run docs:check`、`npm run docs:reconcile`（只列候选，不搬移）、`npm run ui:audit:check`。

### D8 测试与构建流程

- 检查项：影响图覆盖；closeout 与 CI 门差集；HK-01 红绿证据；定向与全量口径。
- 判断标准：`npm run test:changed:list` 的 `unknown` 为空；缺席 CI 的 closeout 门必须在白名单并写明理由；每个行为变更切片有 `*-hk01-red.txt` / `*-hk01-green.txt` 成对在册；收口笔录如实声明未验证范围。
- 取证：`npm run test:changed:list`、`node --test test/repo-format-rhythm.test.mjs`、对比 `.github/workflows/ci.yml` 与 `package.json` 的 `closeout` 门清单。

### D9 可维护性与潜在风险

- 检查项：单一真源；棘轮上限；静默失败；安全归类。
- 判断标准：同一事实只有一个 canonical 家；棘轮「只降不升」且上限有负测（植入违例必红）；`quality:secret`、`gate:post-h9-contracts` 绿。
- 取证：上述门 + 对每个棘轮做一次负测探针（临时植入违例 → 确认红 → 移除，探针不留盘）。

### D10 开发节奏

- 检查项：验证命令的写盘副作用；台账与 backlog 收缩；证据资产化率；交接提示词状态。
- 判断标准：门禁跑完 `git status --porcelain` 无新增改动；`node scripts/audit-log-compact.mjs --dry-run` 退出 0；`npm run state` 无未解决 🔴/🟢；推进队列只留未决行；`quality:ear` 不低于 manifest 记录值；已消费的交接提示词不再是 active。
- 取证：`npm run closeout` 前后各跑一次 `git status --porcelain` 并对比；`npm run quality:ear`；`npm run state`。

## 4. 问题登记格式

每条发现一行，字段齐全才允许进整改清单：

| 字段 | 要求 |
| --- | --- |
| 编号 | `F-NN`（按优先级排序，不跳号） |
| 维度 | D1–D10 |
| 问题类型 | 漂移 / 缺口 / 副作用 / 过期 / 冗余 |
| 影响范围 | 会踩坑的角色（Agent / 主人 / CI）与后果（返工、漏测、误判） |
| 严重程度 | P1 / P2 / Minor，并写一句定级理由 |
| 证据 | 可复跑的取证命令 + 输出摘录 |
| 建议 | 归入短期 / 中期 / 长期之一；能转机械门的写明门名与判据 |

## 5. 只读红线

- 审查阶段零写入：不建文件、不改配置、不跑带写盘副作用的命令；发现先出报告，整改另立工作包、逐项 HK-01 红绿先行。
- 跑 `npm run closeout` 前先 `git status --porcelain` 留底：首步 `audit:compact` 可能归档台账行（属治理例行写步，须单独提交）；只想要门禁结论时直接调 `node .agents/skills/petri-dev-infra/scripts/closeout-gates.mjs --gate …`（零写盘）。
- 带写盘副作用的脚本一律用 `--dry-run` 取证；没有 `--dry-run` 的先登记为缺口，不「顺手跑一下」。
- 不改写历史、不删他人 WIP、不批量归档文档（`docs:reconcile` 只列候选）。

## 6. 上轮整改沉淀的机械门

复跑时先确认这些门仍绿；任一变红即优先于新发现。

| 守护对象 | 门 / 契约 |
| --- | --- |
| 源码树零已跟踪运行产物、`AGENTS.md` 路径锚、挂载计数 | `gate:tracked-consistency` |
| closeout 与 CI 门差集（缺席须白名单 + 理由） | `test/repo-format-rhythm.test.mjs` |
| lint / checkJs / console / silent-catch 棘轮 | `quality:lint:ledger`、`gate:checkjs`、`gate:console`、`gate:silent-catch` |
| 三树同名依赖零漂移 | `gate:dep-parity` |
| 台账终态行收缩与预演 | `node scripts/audit-log-compact.mjs --dry-run` |
| backlog 推进队列只留未决行、文件命名棘轮 | `test/repo-format-rhythm.test.mjs` |
| 验证链零写盘、读数生成器 hermetic | `test/repo-format-rhythm.test.mjs` |
| 证据目录完整性（红绿成对） | `test/repo-format-rhythm.test.mjs` + `quality:ear` |

## 7. 输出结构

1. **维度核对表**：D1–D10 各一行——结论（自洽 / 有发现）、发现编号、证据指针。
2. **问题清单**：按 §4 格式，P1 在前。
3. **整改建议**：短期修复重点（可在一个工作包内清完）→ 中期优化顺序（需要多切片、有依赖）→ 长期维护安排（转机械门、棘轮、复跑时点）。
4. **未验证范围**：没跑的命令、没读的目录、环境限制（如未登录 `gh` 查不了 issue 状态），如实列出。
