# Petri 产品升级蓝图与详细工作计划（2026-12-14）

> **用户裁决**：2026-12-14「行 按照你的建议列出详细的工作计划，接下来会按照这个计划推进下去。」
> **文档定位**：`PRODUCT-UPGRADE-PLAN-2026-12-14` · canonical living-plan（不占串行工作包槽位，不自动开工；每个工作包开工仍需发令）。
> **状态**：`completed`（2026-12-15 UPG-P0-01…UPG-P2-04 共 14 包全部收口；2026-12-17 `BLUEPRINT-CLEANUP-2026-12-17` 状态归位）。遗留观察项（docs-touch 30 天占比 <30% 未达、工具契约 2 条删除候选 `generate_methods`/`verify_state` ownerDecision=pending、按需加载扩展待裁、18 项未跟踪 WIP 待 owner 处置）已转记入本轮蓝图清理结论与 `docs/remaining-work-plan-2026-11-23.md`，不重开本计划。
> **阶段口径**：G0 永久 maintained · G1 进行中（六序按令推进）。本计划不重启 G1 六序、不触碰 G1+ 范畴（Provider 矩阵 / 公证签名 / GA / 远程发布）。
> **与既有计划的关系**：`docs/repair-roadmap-2026-12-07.md` W1–W11 本机可推进项已收口；本计划是下一阶段的**产品升级主线**，吸收 W4-11（规则去重）、W4-10（仓库体量）、W4-07（治理写放大）等待续项。两文档 truthDomain 不同，不互为副本。

## 0. 目标与判断

**北极星（一句话）**：让用户在 5 分钟内得到一个**可验证的真实产物**，并愿意把更长的任务托付给它。

**现状判断（2026-12-14 现读）**：
- 项目已经过了「能不能用」的阶段，但距离「愿意托付」还差三层：**冗余繁重**（体量、治理、入口）、**产品力不足**（最强能力没有被压缩成一条用户可感的主路径）、**没有可衡量的产品指标与评测基线**。
- 差异化资产是清楚且真实的：**本地主权 · 全链可审计 · 证据自证 · 通用 agent 内核 + 领域包**。下一阶段不是加功能，而是把这份差异化做成可感知、可度量、可扩展的产品力。
- 本计划只做三件事：**减法（体量/治理/入口）→ 内核（Agent harness + 信任产品化）→ 飞轮（评测/生态/自进化）**。

## 1. 六条设计原则（AGI 原则）

1. **目标即界面（Outcome-first）**：输入目标，输出已验证产物；界面围绕任务与产物，不围绕功能菜单。
2. **通用内核 + 领域包**：内核小而稳，领域能力按需放大；领域逻辑不回流内核。
3. **工具是手足、验证是眼睛**：每个结论/产物都有验证步骤与证据，不是「声称完成」。
4. **自主但可托付**：本地主权 + 审批分级 + 可中断/回滚 + 全链审计。
5. **记忆与持续学习**：轨迹 → 回放 → 评测 → 改进技能/提示词/工具 → 回流。
6. **克制与成本**：能力面只减不增；任务级 token / 时延 / 成本可度量。

## 2. 基线（2026-12-14 实测，全部现读）

| 指标 | 现值 | 来源/备注 |
| --- | --- | --- |
| 产品代码（src + core + frontend，含 CSS） | 322,798 行（src 17,407 / core 104,137 / frontend 201,254） | 排除 node_modules，2026-12-14 `find/wc` 实测 |
| 测试文件 | 1,409 个（`*.test.*`） | 2026-12-14 实测；测试目录 9.4MB |
| 巨型文件（>1,500 行 10 个，Top 5） | project-workspace.module.css 7,757；simple-chat.css 5,571；desktop.css 2,215；tools-executor.js 2,106；SvgEditorViewer.module.css 1,996 | 2026-12-14 实测（完整 Top10 见 `acceptance/upgrade-2026-12-14/baseline.json`）；另有 SimpleChat.tsx 1,876、SvgEditorViewer.tsx 1,727、loop-orchestrator.js 1,684、workspace-tools.js 1,629、db.js 1,537 |
| core helpers 顶层文件 | 234 个（平铺） | 2026-12-14 实测 |
| docs | registry 685 条；docs/ 655 份 md、16MB | 2026-12-14 实测 / `docs:check` |
| acceptance | 643 项、360MB（其中历史 PNG 占大头） | 2026-12-14 实测；12-07 审查口径 PNG 1,062 张 280MB |
| `.git` | 493MB | 2026-12-14 实测 |
| 指令体量 | AGENTS.md 314 行 + 7 个 skill 共 1,004 行（W4-11 口径合计约 15 万字符）；「必须/不得/禁止/红线」342 处；规则重复 7 组 | 2026-12-14 实测行数；W4-11 审查口径 |
| UI 台账 | 589 条；观感挂账：UI-754/755、UI-697/699、UI-730、UI-726、UI-732–747 等 | `docs/ui-productization-audit.md` |
| 接口面（12-07 审查基线） | 工具契约 124 / REST 端点 361 / IPC 通道 174 / preload invoke 148 | repair-roadmap §6 |
| 门禁状态（本次实跑） | docs:check PASS（685）· ui:audit:check PASS（670）· hygiene:check PASS · docs:reconcile 0 手工候选 | 2026-12-14 实跑 |
| 版本与蓝图 | v0.0.7 已出包 · CI 绿 · Q-MATRIX ✅95/🟡0/🔴0/⛔7=102 · §6.5 串行队列清零 · 串行工作包槽位空 | AUDIT-LOG / qoder plan |
| 工作区 | main 落后 origin/main 1 个文档提交（125e55b24）；18 项未跟踪 WIP | `git status --short --branch` |

**审核发现的 3 项小账（纳入 P0-01）**：
1. `.claude/skills/petri-ui-design` 是普通文件副本（index 100644），其余 6 条发现桥是 120000 symlink；违反「唯一 canonical 在 `.agents/skills/` + 桥用同名相对符号链接」，且 `hygiene:check` 检项 4 只拦索引 120000 退化，故漏检。
2. `docs/repair-roadmap-2026-12-07.md` W4-02 收口行写「remaining-work-plan 文件已不存在（销）」，现读 `docs/remaining-work-plan-2026-11-23.md` 在库且 registry active；`docs/project-workspace-handoff.md` 头部仍有「v0.0.6 对外采购」旧表述（v0.0.7 已出包）。
3. 环境账：`npm run decision:session` 报 better-sqlite3 `ERR_DLOPEN_FAILED`（Node v24.16.0）；`next:suggest --supply=cloud` 返回 `jev_unavailable:http_error:cloud`（按规则以候选首个兜底）。

## 3. 总路线（三阶段）

| 阶段 | 周期 | 主题 | 出口条件 |
| --- | --- | --- | --- |
| **P0 减重与主线收口** | 0–4 周 | 先让它轻、顺、可量 | 体量仪表 + 4 项减重目标落地；Golden Path 可复现；Golden Task 评测基线在库 |
| **P1 Agent 内核深化** | 5–10 周 | 把「能跑」变成「可信赖地做成事」 | Plan→Execute→Verify 主链；恢复/记忆/工具契约/成本账本/信任产品化落地；Golden 集指标提升 |
| **P2 生态与飞轮** | 11–16 周 | 内核小而稳，能力大而活 | Pack SDK + 3 个标杆领域包；Learning loop 闭环案例；交付体验收口 |

> 每阶段可再拆批，但**单工作包串行**不变：同一时间只有一个 active 工作包，收口并过门禁后才开下一个。工作包 ID 约定：`UPG-P0-01` … `UPG-P2-04`（开工时按 `$petri-project-governance` 走 `WORK-PACKAGE-LAUNCH-CHECKLIST` 立项并占串行槽位）。

## 4. 工作包明细

### P0 减重与主线收口（0–4 周）

#### UPG-P0-01 基线仪表 + 审核小账（S；建议首发；✅ 2026-12-14 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：建立可复现的「体量 / 治理 / 产品」三组指标基线，清零审核小账，给后续所有包一把尺子。
- **任务**：
  1. 修 `.claude/skills/petri-ui-design`：改回真 symlink（index 120000），对齐其余 6 条桥；给 `hygiene:check` 补「索引 100644 的 skill 目录桥」检测/或补对应机械门（防止同类第三次）。
  2. 修 `docs/repair-roadmap-2026-12-07.md` W4-02 措辞（remaining-work-plan 仍存在且 active）；刷新 handoff 中「v0.0.6 对外采购」旧表述。
  3. 落体量仪表（脚本 + 证据）：代码/测试/docs/acceptance/.git 体积、指令字符数、docs-touch 提交占比（近 30 天）、UI 台账状态、Golden Path 计时占位；输出 JSON 落 `acceptance/upgrade-2026-12-14/`。
  4. 本地 `main` 与 `origin/main` 对齐（ff 1 个文档提交）；18 项未跟踪 WIP 零触碰并登记待处置清单。
- **验收**：docs:check / ui:audit:check / hygiene:check 全 PASS；仪表 JSON 两次运行结果一致（可复现）；3 项小账清零；证据 JSON 落库。
- **体量**：S（约 1 天）；**依赖**：无。

#### UPG-P0-02 指令与治理减重（M；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：把治理从「每次人工六件套」降为「最小自动化」；落实 W4-11 7 组重复规则收敛 + W4-07 写放大收缩。
- **任务**：
  1. 逐组列出 7 组重复规则 → 每组定唯一 canonical 位置（AGENTS / 对应 skill）→ 其余改指针；**规则保全对照表**逐条映射，语义不丢。
  2. 指令体量压降 ≥50%（目标合计 ≤6 万字符；342 处红线词同步收敛但不删除约束语义）。
  3. 六件套回写自动化：`ledger:write` 类脚本从测试/证据自动生成单一 ledger 摘要（至少覆盖 roadmap/handoff/AUDIT-LOG 的机械字段），减少人工重复搬运；监控 docs-touch 提交占比（30 天窗口目标 <30%）。
  4. 清理重复摘要真源：明确单一 canonical，其他只留指针。
- **验收**：字符/规则计数前后对照表；规则保全对照 100% 覆盖；docs:check PASS；写放大指标有基线、有下降趋势。
- **体量**：M；**依赖**：UPG-P0-01。

> **收口（2026-12-15）**：指令 40 文件 / 156,716 → **59,770 字符**（-61.9%）/ 红线词 216 → **101**（-53.2%）；7 组重复规则唯一 canonical + 规则保全对照表（`acceptance/upgrade-2026-12-14/UPG-P0-02-RULE-PARITY.md`）；`ledger:write` + `docs:touch:monitor` 落地；HK-01 6/6 绿；接续审计补回 CSS §5/§6/页头标准件、委派禁区、用户偏好完整语义、knip 棘轮/auto-sync/dev 栈三面齐等。写放大 30 天占比实测 70.47%（基线 70.38%，窗口 2026-11-15 起），**目标 <30% 未达，已建基线与历史，转后续观察**。详见 `acceptance/upgrade-2026-12-14/UPG-P0-02-EVIDENCE.md`。

#### UPG-P0-03 资产减重（M；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：docs / acceptance / `.git` 减重，不删历史、不重写历史、不破坏可追溯性。
- **任务**：
  1. docs：registry 685 条 → 活跃 canonical ≤100（历史计划/证据按治理规则归档/索引化，**不动未知 WIP 期间不做大范围搬迁**）；README 编号条目按月滚动（`docs:roll-index`）；UI 台账/README 大文件拆卷或索引化。
  2. acceptance：仓内证据 ≤50MB（目标）：PNG → webp/压缩；历史大件外置/LFS 或冷存；建立 manifest（path + sha256 + 外置定位）；新证据默认压缩，新增大小门禁。
  3. `.git`：不做 history rewrite；常规 `git gc` 维护；大对象入库门禁（文件大小阈值）。
  4. 18 项未跟踪 WIP：出清单交 owner 裁决，不代删。
- **验收**：体积前后对比（docs / acceptance / .git）；活跃 canonical ≤100；抽样证据 sha256 可对账、链接仍可解析；docs:check PASS；历史证据零删除。
- **体量**：M；**依赖**：UPG-P0-01（仪表）。

> **收口（2026-12-15）**：①docs：README 304,872→**37,786 B**（月滚索引 `doc-index-2026-10/11` 入库，registry 686→688，active canonical **18** ≤100；`docs:check` PASS）；UI 台账 1.98MB 被 14 脚本/9 测试按单文件切段消费，本包不拆、登记独立契约批 follow-up。②acceptance：已跟踪 **340.78→44.68MiB**（-86.9%；1,100 PNG/304.93MiB→82 PNG/6.09MiB + 666 WebP；非图片 -33.3%）；**仓内可提交证据 48.22MiB / 50MiB PASS**；739 项外置冷存（352 PNG + 387 非图片；`../Petri-asset-archive/2026-12-15/`，path+sha256+bytes 入 manifest）、1 项 gzip（12.46→2.82MB）、666 项 WebP 转换（原/新 sha256+bytes 可对账）；5 处改前既有未解析引用未伪造补拍。③`.git`：不重写历史，常规 `git gc`（提交前 516.20→490.42MiB；提交后复测 **499.42MiB**，较基线 +1.2%：旧 PNG 留史 + 新 WebP/证据对象入包），新增全仓 ≤5MiB 大对象门禁 + `gate:asset-weight`（50/3/1.5MiB 阈值）接入 closeout；`--verify` 666/1/739 全 PASS。④18 项未跟踪 WIP 零触碰，出 `UPG-P0-03-UNTRACKED-WIP.md` 交 owner 裁决；0 新依赖。**目标口径如实**：repo-eligible 48.22MiB 达标；工作树 raw 55.77MiB 含 7.55MiB gitignored 日志与 3.55MiB 既有 WIP 未动；metrics `du` 65.84MB 未按 50MB 硬线宣称达成。证据=`acceptance/upgrade-2026-12-14/UPG-P0-03-EVIDENCE.md`。

#### UPG-P0-04 代码减熵（L，可分拆子批；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：核心环路变薄、巨型文件拆开、重复实现收口、工具面收敛。
- **任务**：
  1. 巨型文件拆分首批 5 个（project-workspace.module.css 7,757 / simple-chat.css 5,571 / tools-executor.js 2,106 / SimpleChat.tsx 1,876 / loop-orchestrator.js 1,684）→ 单文件 ≤800–1,000 行模块；拆前行为基线测试绿、拆后同套绿（BLOCK-92 先例）；CSS 走 `$petri-css-theme` 规则与 token 契约。
  2. helpers 234 个顶层文件按域分目录 + 收编进 `core/packages/std` 的重复工具（isPlainObject 20 份 / sanitize 40 处 / 原子写 18 份等），顶层目标 ≤60。
  3. 工具契约 124 → 以 Golden Path / 评测所需为核心集，其余标注 pack 归属/按需加载；**删减须证据 + owner 裁决**（延续 W10-06 边界）；清理死代码与 RS 遗留（W8-20 挂账）。
  4. 过时/大版本依赖只出评估清单，不擅自升级（归 owner 裁决）。
- **验收**：拆前拆后同套测试绿；gate:code-size / quality:knip:check / closeout 全绿；helpers 顶层数、最大文件行数有前后数字；工具契约裁剪有逐条依据。
- **体量**：L（按子批派发）；**依赖**：UPG-P0-02 / P0-03 可先行部分。

> **收口（2026-12-15）**：①**巨型文件**：5 个主文件全部 ≤1,000 行——project-workspace.module.css 7,758→**21**（@import 桶 + 15 个 partial，最大 685）、simple-chat.css 5,572→**16**（+11 partial，最大 668）、tools-executor.js 2,106→**966**（+4 模块）、SimpleChat.tsx 1,876→**915**（+7 模块）、loop-orchestrator.js 1,684→**963**（+5 模块）；`gate:code-size` 台账 74→72、超预算总行 86,917→**70,762（-18.6%）**，新模块全部 ≤700、未新入 L0；全仓总行 322,798→324,333（+0.48%，模块边界/装配/兼容导出所致，如实并报）；CSS 字节守恒 178,691/136,413 B、Vite 探针语义不变，`gate:css-modules` 增「白名单根 family partial」放行（根级新增 plain CSS 仍红）。②**helpers**：顶层 **232→60**（172 文件入 24 新域目录 + 1 并入 remote-execution；26 子目录）；`isPlainObject` 24 份本地定义收编 std 单源、`atomic-file` 7 本地写 + 6 消费者收编 std（shared-backend 留薄 re-export）；`sanitize*`/`resolveDataDir` 因域语义/回落差异不并（留因）。③**工具契约**：124 未增未删、模型 schema/prompt 未变；新增 sidecar 分层 **golden-core 53 / domain-pack 69 / compat-legacy 2** + pack 归属（core 77 / RS 18 / model3d 12 / computer 9 / media 4 / svg 2 / godot 2）；删除候选 2 条（`generate_methods`、`verify_state`）ownerDecision=pending，**不代删**；按需加载扩展登记 owner 裁决。④**依赖**：只读评估 60 行（26 同 major / 26 大版本 / 18 包 / 8 wanted=current），0 升级、0 lockfile 变更。⑤**验证**：`closeout` **28/28 阻塞门全绿**（test:changed node 5,370：5,345 pass/0 fail/25 skip；前端 192 文件/1,285 tests；code-size/helpers-placement/css-modules/knip/lint ledger/types/post-h9 187/187/asset-weight 全 PASS）；c53 快照随真源重算 68/68（同消 HEAD 存量漂移）；UI-756 纯重构零视觉变化不占台账段、证据债 43 不变；18 项 WIP 零触碰；触发面既有陈旧/环境项（block67 token、block70 bind、R1d npm-cli、P4R bio-pack skip 等）随批修正并留痕。证据=`acceptance/upgrade-2026-12-14/UPG-P0-04-EVIDENCE.md`（+TOOL-TRIAGE / DEPS-EVALUATION / AFTER）。

#### UPG-P0-05 产品主路径收敛（M；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：用户在 5 分钟内走通 Golden Path；入口与挂账收敛。
- **任务**：
  1. 定义并实测 Golden Path：安装/首启 → 模型配置 → 项目/任务 → 目标 → 执行 → 审批 → 产物 → 审计/复现；产出可重复的本地实测 flow（9223 离屏/无窗纪律）与 `time-to-first-verified-result` 计时。
  2. 主界面收敛：保留「对话 + 任务工作台 + 产物查看器 + 评审 + 设置」；其余入口合并/隐藏/延后须 owner 裁决（不翻既有裁决、不删功能语义）。
  3. 观感挂账处理：UI-754/755、UI-697/699、UI-730、UI-726、UI-732–747 等走 owner 过目/偏好预审闭环 → verified 或明确 deferred；无偏好零代签。
  4. 统一空/载/错/恢复态组件；默认值写进默认（用户偏好 canonical）。
- **验收**：Golden Path flow allPass + 截图/JSON 证据；TTFR < 5 分钟；挂账清单清零/转移；UI 台账同步；docs:check / ui:audit:check PASS。
- **体量**：M；**依赖**：UPG-P0-01（Golden Path 基线定义）。

> **收口（2026-12-15）**：①**Golden Path**：`scripts/upg-p0-05-golden-path.mjs` + 脚本网关 + UI 探针，隔离临时数据/隔离后端/Vite/9223 离屏 Electron；8 阶段 allPass **29/29**，TTFR **4.74s < 5 分钟**，13 张离屏截图 + JSON 证据；真实走通 审批（动态防护 memory→放行一次）/ 工具 / 产物 sha256 / task_events+trajectory 审计复现。②**主界面收敛**：`UPG-P0-05-MAINPATH-CONVERGENCE.json` 覆盖全部 canonical 入口；Golden Path 五主面（对话/任务工作台/产物查看器/评审/设置）；主面外 4 入口 ownerDecision=pending（保留现状建议，未改导航/未翻既有裁决）。③**挂账处置**：22 条=verified 9（UI-730/732/733/735/736/737/739/754/755，偏好预审闭环实机判据+截图）/ superseded 3（UI-743/744/745 被 UI-746 取代）/ 明确 deferred 10（UI-697/699/726/734/738/740/741/742/746/747，零代签转 owner 集中过目）；UI 台账证据债 43→**32**（处置 22 条后 31；新登记 UI-757 状态视觉待过目 +1）。④**状态组件**：`Status.tsx` 新增 `RecoveryNotice`（空/载/错/恢复四件套单源）+ 6 个主路径组件接入；默认值审计 8 项全 pass（accessMode full / thinking standard / generation auto / 无 env 后门等；除模型配置外零手设）。⑤**验证**：HK-01 `test/upg-p0-05-product-convergence.test.mjs` 6/6；文档/台账门禁见证据文件；0 新依赖；18 项未跟踪 WIP 零触碰。证据=`acceptance/upgrade-2026-12-14/UPG-P0-05-EVIDENCE.md`。

### P1 Agent 内核深化（5–10 周）

#### UPG-P1-01 Harness v2（L；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：Plan → Execute → Verify 闭环成为主执行链；失败可恢复、结果可验证。
- **任务**：规划（任务分解/计划）→ 执行（工具调用）→ 验证（每个产物有验证步骤；失败自动重试/降级/回滚）；长任务 checkpoint/resume、崩溃/断网恢复、后台任务可观测、幂等；审批分级（只读自动/写入审批/破坏确认 + 用户规则）可中断、可解释。
- **验收**：以 P0-05 的 Golden Task 集对比：任务成功率提升、中断恢复成功率 100%（golden 集）、每任务人工干预次数下降、失败可解释；定向测试 + closeout 绿。
- **依赖**：P0-05（golden 集基线）。

> **收口（2026-12-15）**：①**主链 Plan→Execute→Verify**：primary+项目会话从 loop 起点即建 LoopRun；`harness-integration.js` 薄接线（loop-orchestrator 963→962（收紧：`_loopPersistPhase` 实现迁 run-persistence 抵消增量））；`harness-state.js` 每产物验证（workspace_write/replace pre-image + sha256/content 校验）→ 失败自动回滚+同参重试 1 次 → 仍败结构化 `artifact_verification_failed`；`context.verification[]` 验收契约作决策投票门（模型收尾前校验，红则注入原因自动重试 ≤2 次，耗尽 block `VERIFY_RED_BLOCK` 禁假绿）；Plan 未完成步骤进 loop `goalGapIds`；`harness_artifact_verified / harness_failure / harness_approval_tier` 事件。②**审批分级**：`approval-tiers.js` 统一 read 自动 / write 审批 / destructive 确认（动态防护/R3/MCP destructiveHint）+ 用户规则 first-match 归因；`enrichDecisionWithTier` 附加 `approvalTier/tierRequirement/tierReasonCode/tierExplanation`（不改既有 allow/deny 语义）；guard-ack 可中断链沿用。③**checkpoint/resume/幂等/可观测**：迭代 checkpoint 扩展 `harnessState`（已验证产物/已完成动作键/契约/分级/失败，旧形状零变化）；恢复后已完成副作用按动作键幂等重放（`harness_idempotent_replay`）；修复重启后 resume 冷加载组合根与跨重启 checkpoint 回填；`network-retry.js` 补 undici `fetch failed` cause 识别；新增只读 `GET /api/ai/agent/task/:taskId/harness`（loop/plan/artifacts/verification/approvals/failures/resumable）。④**Golden Task 集实测**（6 任务×mock 脚本 provider×隔离后端；基线 `git archive 0cfdec7cf` 同判据复跑）：v2 **6/6=100%** vs 基线 3/6=50%；恢复 **2/2=100%** vs 1/2=50%；人工干预/任务 **0.333**（2/6）vs 0.833（5/6，−60%）；失败可解释 **1/1=100%** vs 0/1=0%；门禁 **8/8**。⑤**验证**：HK-01 `test/upg-p1-01-harness-v2.test.mjs` **16/16**；loop/evals 回归 124/124、审批回归 71/71；`closeout` **28/28 全绿**；`gate:code-size`/lint ledger/types/arch/knip PASS；0 新依赖；18 项 WIP 零触碰；无 UI 视觉变更（不占 UI 台账段）。证据=`acceptance/upgrade-2026-12-14/UPG-P1-01-EVIDENCE.md` + `UPG-P1-01-HARNESS-V2.json`。

#### UPG-P1-02 上下文与记忆（M；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：长会话不崩、记忆可控、越用越懂你。
- **任务**：上下文预算/压缩；会话/项目/偏好记忆（可见、可改、可删、本地存储）；本地检索增强；记忆写入防污染；隐私边界与出网可查。
- **验收**：长会话稳定；记忆查看/编辑/清除可用；Golden 集上下文成本下降；无静默外发。

> **收口（2026-12-15）**：①**上下文预算/压缩**：`agent-resilience.mjs` 微压缩增加渐进阈值（旧工具结果组达 6K token 即本地折叠，保留最近 5 组、原文数组不突变、占位符可审计），不必等窗口逼近 0.9；长会话 `runLoop` 超窗修剪/摘要注入稳定。②**记忆管理**：`/api/ai/facts|summary|memories|memory-stats|memory-wipe` 支持显式 `scope=all` 全作用域管理（默认作用域隔离不变）；更正走 superseded 替代链、删除/清空可用；`MemoryPanel` 改读全作用域并合并展示项目摘要（UI-758 `in_progress`，观感待 owner 过目零代签）；`memory-stats` 补 `memories` 别名/sessions/outbound。③**本地检索增强**：`helpers/memory/local-retrieval.js` 对事实/项目摘要/会话压缩摘要/向量正文做本地词汇检索（作用域精确隔离），嵌入不可用或失败时 `retrieveForPrompt` 与 `/api/ai/memories/search` 自动降级本地结果（`mode: local`）。④**防污染与隐私**：`memory-guard.js` 拒绝提示注入/秘密材料/控制字符（auto 200 字上限、每次抽取≤8、active auto 上限 200），仅取 user/assistant 对话文本；`memory-outbound.js` 出网审计记录嵌入/事实抽取/会话压缩的目的、模型、规模、成败（不落原文）+ `GET /api/ai/memory-outbound`；嵌入不可用记录 `unavailable` 并本地降级，无静默外发。⑤**Golden 长会话实测**（16 轮×2 大文件读取，隔离后端+mock provider；基线 `git archive 34c3bc312` 同脚本复跑）：上下文估算 token v2 **235,475** vs 基线 409,284（**−42.5%**），任务完成 17 请求；记忆管理 9/9 步全过；门禁 **6/6**。⑥**验证**：HK-01 `test/upg-p1-02-context-memory.test.mjs` **10/10**；记忆/上下文档回归 37/37；`closeout` 全绿；0 新依赖；18 项 WIP 零触碰。证据=`acceptance/upgrade-2026-12-14/UPG-P1-02-EVIDENCE.md` + `UPG-P1-02-CONTEXT-MEMORY.json`。

#### UPG-P1-03 工具契约 2.0（M；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：工具调用统一、类型化、可审计。
- **任务**：typed schema、幂等标记、权限声明（capability）、统一调用协议（兼容 MCP/skills/packs）、结构化错误语义、调用审计与回放。
- **验收**：核心工具 100% 带 schema/权限/幂等标记；契约测试；旧工具兼容迁移说明。

> **收口（2026-12-15）**：①**契约 2.0 侧车** `agent-tools/tool-contract-v2.js`：在既有四表上统一输出 schema（TOOL_DEFS）、permission（readOnly/destructive/needsApproval/riskLevel + riskTier/sideEffect/resources + capability 单源派生）、idempotency（pure/keyed/idempotent/non-idempotent；workspace_write/replace/exec=keyed、todo_write/process_stop=idempotent、只读=pure、其余保守 non-idempotent）、errorModel 与 audit/replay；不改模型可见 schema/prompt。②**核心工具 100%**：golden-core **53/53** 同时带 schema/权限/幂等；全部内置 **124/124** 契约完整无冲突（readOnly⇒pure、destructive⇒!pure）；分层保持 53/69/2、无删除无改名。③**统一调用协议** `normalizeToolInvocation`：参数对象/JSON、缺必填/类型错/非法 JSON/未知工具 → 结构化 `invalid_arguments/unknown_tool`（非重试）；provider 投影别名 `generate_image→generate.image` 归一；MCP/skills/packs 外部工具经 `describeExternalToolContract` 同形契约（保守缺省需审批/非幂等，显式 readOnly 才 pure）并支持外部 schema 校验。④**审计与回放**：`buildToolAuditRecord` 脱敏 argsSummary + capability/idempotency/replayKey；`buildReplayPlan` pure/keyed 可回放、non-idempotent 需确认、未知工具阻断；`toolTraceStore` trace 记录附加 contract 摘要（tool-execution appendTrace 接线）。⑤**旧工具兼容迁移说明**：124 零删除零改名，compat-legacy 两件保留并纳入 v2 契约，旧执行链语义零改动，动态 MCP/skill/pack 以 schema+权限可选接入获同一语义。⑥**验证**：HK-01 `test/upg-p1-03-tool-contract.test.mjs` **9/9**；Golden 门禁 **9/9**；工具回归 63 pass/0 fail（1 skip）；`closeout` 全绿；0 新依赖；无 UI 变更。证据=`acceptance/upgrade-2026-12-14/UPG-P1-03-EVIDENCE.md` + `UPG-P1-03-TOOL-CONTRACT.json`。

#### UPG-P1-04 模型路由与成本账本（M；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：任务级成本可见、质量-成本可权衡。
- **任务**：任务级 token/费用账本 UI；按任务路由/回退（强模型规划、便宜模型执行/摘要）；缓存；本地模型路径；模型能力声明单源。
- **验收**：每任务成本可见；Golden 集成本下降；路由失败可回退；不绑定单一供应商。

> **收口（2026-12-15）**：①**任务级成本归因与估算**：`taskId` 从 loop → provider-turn telemetry 贯穿至各 provider（DeepSeek/OpenAI-compatible/Anthropic/Responses/DashScope vision/embedding/LLM retry）落 `ai_usage.task_id`；`ai-usage-helper` 注入 `estimateCostCNY`，provider 写库时按定价表写 `cost_cny/cost_status=estimated`（含 cacheRead 按 cacheHit 价）；`summarizeTaskUsage` 补 cache/成本/失败/模型分解，新增 `listRecentTaskUsage` 最近任务账本（user 隔离）。②**任务账本 UI**：`/api/ai/usage-mine` 增加 `tasks`（最近 10 任务）；`UsageCostPanel` 增「任务级成本账本」（短 id/次数/状态/¥/tokens/partial，无新布局），UI-759 in_progress 零代签；新前端测试 2/2。③**任务路由/回退**：`helpers/model/task-routing.js`（`plan→planner`、`execute→agent`、`summary→summary` 等映射，复用既有 role/fallback 绑定、provider 无关），`callModelTask` 支持 `taskKind`；Golden 假 provider 实测 plan→strong-model、execute/summary→cheap-model，主 503→备成功（`fallbackFrom=fail-p→ok-p`）。④**响应缓存降本**：`model-tasks` 进程内确定性缓存（TTL 10min/200 条/LRU；成功响应才缓存；`cache:false` 可绕过；stats/clear）；Golden 12 次重复摘要任务：v2 **4 次外呼/624 tokens** vs 基线 **12 次/1,872 tokens（−66.7%）**。⑤**任务账本端到端**（隔离后端+mock provider 返回 usage）：`/api/ai/usage-task` 返回 calls=1/tokens=150/¥0.0003/estimated + 模型分解；`/api/ai/usage-mine.tasks` 列出该 taskId。⑥**验证**：HK-01 `test/upg-p1-04-model-routing-cost.test.mjs` **7/7**；Golden 门禁 **7/7**；路由/成本回归 **86/86**；`closeout` 全绿；0 新依赖；不绑定单一供应商（ModelGateway provider 无关）。证据=`acceptance/upgrade-2026-12-14/UPG-P1-04-EVIDENCE.md` + `UPG-P1-04-MODEL-ROUTING-COST.json`。

#### UPG-P1-05 信任产品化（M；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：把「本地主权 / 全链可审计 / 证据自证」做进用户能看见的界面。
- **任务**：每个产物带 provenance（输入 / 命令 / 模型 / 审批 / 文件 diff）；一键复现/导出证据包；出网记录、凭据管理、沙箱/权限说明；安全回归。
- **验收**：Golden Path 每个产物有可读来源链；导出证据包可离线校验；安全测试全绿。

> **收口（2026-12-15）**：①**产物来源链**：`helpers/trust/artifact-provenance.js` 只读聚合 task_events + ai_usage + tasks（输入/命令/模型/审批/文件 diff/验证/复现步骤 + sourceChain 可读步骤），`GET /api/ai/agent/task/:taskId/provenance` 与 `GET /api/ai/agent/provenance?conversationId=`（归属校验）。②**证据包导出+离线校验**：`evidence-bundle.js` 生成便携 JSON（产物内容≤512KB 文本 + sha256 + `bundleHash=sha256(stableStringify)`），`verifyEvidenceBundle` 纯计算（无 DB/FS/网络）校验 bundleHash/路径安全/内容 sha256/来源链完整；端点 GET evidence-bundle + POST verify；离线 CLI `scripts/evidence-bundle-verify.mjs`。③**信任边界界面**：`GET /api/ai/trust/overview`（出网 web/memory 审计 + 凭据配置状态无密钥 + 三档权限计数 124 工具 + 沙箱/边界说明）；`ArtifactTrustSection` 嵌入既有「生成文件」面板（来源链/复现步骤/导出证据包/离线校验），`WebAccessPanel` 既有位置加只读信任边界块（UI-760 in_progress）；无新页面/入口/内联样式。④**安全回归**：篡改内容/hash/路径穿越/来源链缺失一律判红，篡改包 CLI 非零退出；命令参数秘密脱敏；概览/证据包不含凭据明文；越权 403。⑤**Golden 实测**（隔离后端 + mock provider 真跑 workspace_write 任务产出 `trust-artifact.md`）：provenance steps `input,command,approval,model,diff,verify`、diff +2、verified sha256；证据包 HTTP 校验 ok + CLI exit 0；篡改必红；门禁 **11/11**。⑥**验证**：HK-01 `test/upg-p1-05-trust-productization.test.mjs` **6/6**；前端新测试 3/3 + 既有面板/主题契约 35/35；`closeout` 全绿；0 新依赖；不新增并列入口。证据=`acceptance/upgrade-2026-12-14/UPG-P1-05-EVIDENCE.md` + `UPG-P1-05-TRUST-PRODUCTIZATION.json` + `UPG-P1-05-GOLDEN-EVIDENCE-BUNDLE.json`。

### P2 生态与飞轮（11–16 周）

#### UPG-P2-01 Pack SDK / 领域包生命周期（L；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：内核小而稳，领域包可独立发布与组合。
- **任务**：manifest / schema / 权限 / semver / 独立测试认证；内核只保留稳定协议（R6 边界）；先 monorepo 分包，G1 管道成熟后物理拆仓；安装/升级/回滚/卸载。
- **验收**：1 个领域包完整走通发布 → 安装 → 升级 → 回滚；内核无领域依赖回流。

> **收口（2026-12-15）**：①**Pack SDK 稳定协议** `core/shared-backend/pack-sdk.js`：manifest schema + semver（parse/compare/satisfiesRange 含 `^`/预发布）+ 权限词表 + `requires.core` 内核兼容校验 fail-closed；独立测试认证 `certifyPack`（manifest + 可装载 + 树非空 + `tests.suite` 包内 `node --test` 子进程）；发布 `releasePack`（复制包树 + `RELEASE.json` 树摘要/文件 sha256/认证结果）+ `verifyPackRelease`（篡改必红）。②**生命周期** `pack-registry.js`：`upgradePack`（semver 严格更高/同版本幂等/降级拒绝/`previous` 快照）+ `rollbackPack`（恢复上一版/无上版本拒绝），既有 install/uninstall 语义零破坏；权限词表单一导出。③**Golden 实测**（内置创作包临时副本 v0.1.0→v0.2.1，含包自测）：认证/发布/摘要校验 PASS、篡改必红；安装 0.1.0 → 升级 0.2.1（previous=0.1.0）→ 回滚 0.1.0 → 卸载清空；非法版本/未知权限/内核不兼容/降级/无上版本回滚全部拒绝；内核无领域包 import；门禁 **10/10**。④**验证**：HK-01 `test/upg-p2-01-pack-sdk.test.mjs` **7/7**；既有 pack 回归 10 文件 **58/58**；`closeout` 全绿；0 新依赖。证据=`acceptance/upgrade-2026-12-14/UPG-P2-01-EVIDENCE.md` + `UPG-P2-01-PACK-SDK.json`。

#### UPG-P2-02 标杆领域包（L；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：用 3 个真实场景证明「装包即得能力」。
- **任务**：3 个标杆 pack（建议：生信、3D/CAD、SVG/文档），每个包含黄金任务、评测、模板技能、结果展示。
- **验收**：每包 golden 任务成功率与端到端演示、文档、版本；用户可一键安装。

> **收口（2026-12-15）**：①**3 个标杆包**：`resources/built-in-packs/petri-pack-bench-{bio,cad3d,svcdoc}`（各 schemaVersion 2 / semver 1.0.0 / 权限 / requires.core / tests）：模板技能（`skills/<id>/SKILL.md`）、领域提示片段（`[BENCH-BIO]/[BENCH-CAD3D]/[BENCH-SVCDOC]`）、结果展示面（`ui/result.html` + `provides.resultSurfaces`）、示例提示、README（场景/版本/安装/判据）、黄金任务 `golden/task.json`（fixtures/artifacts/criteria）与包自测。②**一键安装**：`pack-registry.discoverAvailablePacks` 新增扫描仓内 `resources/built-in-packs/*`，沿用既有 pack 商店/注册表链路（IPC `pack:list-available` / `/api/packs/available` → `installPack`）即可发现并安装。③**装包即得能力**：安装后 `loadPackContributions` 投出各包 resultSurfaces、`renderPackPromptFragments` 注入领域提示、`loadPackSkills` 发现技能，停用即消失。④**Golden 端到端**（每包独立隔离后端+临时数据目录+mock provider 真写产物）：3 包均 `done`、判据各 **3/3**（合计 9/9=**100%**）、首请求 system prompt 含对应 `[BENCH-*]`（提示注入）、`certifyPack` 自测 exit=0、`installPack` 成功；门禁 **7/7**。⑤**验证**：HK-01 `test/upg-p2-02-benchmark-packs.test.mjs` **5/5**；既有 pack 回归 5 文件 **27/27**；`closeout` 全绿；0 新依赖。证据=`acceptance/upgrade-2026-12-14/UPG-P2-02-EVIDENCE.md` + `UPG-P2-02-BENCHMARK-PACKS.json`。

#### UPG-P2-03 Learning loop（M；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：把每次执行变成可回放、可评测、可沉淀的记忆与技能。
- **任务**：本地轨迹采集（opt-in、默认不出本机）→ replay/eval → 自动生成 prompt/skill/tool 改进候选 → 人工批准 → 发布；失败库（incident/lessons）；每版评测报告。
- **验收**：至少一条真实失败 → 修复 → 回归闭环案例；评测分数逐版本可对比；隐私承诺可验证。

> **收口（2026-12-15）**：①**本地 opt-in 采集** `helpers/learning/learning-loop.js`：默认 `captureOptIn:false/localOnly:true/redactSecrets:true`；未 opt-in `captureSample` 拒写零文件；opt-in 后仅写 `<dataDir>/learning-loop/samples/*.jsonl`（结构化摘要 + 密钥脱敏，不含原文正文）；`verifyPrivacyPromise` 源码无网络/默认关/本地落点/脱敏/拒写探针可验证。②**失败库→候选→人工批准→发布**：复用 incident-log/lesson-distiller/lesson-store；incidents → lessons → `createImprovementCandidates`（恒 `pending_approval`/`requiresHumanApproval:true`/`autoPublish:false`）；`publishCandidate` 未批准拒绝 `human_approval_required`、越界目标拒绝；批准后写本地受控路径并留 sha256。③**版本化评测**：`recordEvalReport/listEvalReports/compareEvalReports`（score + 逐任务 improved/regressed/new）。④**API**：`GET /api/harness/learning-loop`、`POST .../opt-in`、`POST .../candidates/:id/approve`、`POST .../publish`。⑤**Golden 闭环**：closure 任务 v1 用既有 `evaluateCriterion` 判 fail（DRAFT≠FINAL-GOOD）→ 真 incident 落库×2 → lesson → 候选 pending → 未批准发布被拒 → 人工批准 → 发布修复 prompt → v2 pass；评测 v1 0 → v2 1（delta **+1.0**，improved closure-prompt-fix）；incidents 无新增；隐私拒写/脱敏/承诺校验通过；门禁 **10/10**。⑥**验证**：HK-01 `test/upg-p2-03-learning-loop.test.mjs` **6/6**；`closeout` 全绿；0 新依赖。证据=`acceptance/upgrade-2026-12-14/UPG-P2-03-EVIDENCE.md` + `UPG-P2-03-LEARNING-LOOP.json`。

#### UPG-P2-04 交付体验收口（M；✅ 2026-12-15 已收口 · 证据 `acceptance/upgrade-2026-12-14/`）
- **目标**：更新与安装体验透明、可回滚（签名/公证仍按 G1 序列 5 等外部条件，不在本包启动）。
- **任务**：更新说明/更新日志、回滚体验、安装包瘦身、跨平台一致性回归（引 W11-03 external-blocked 项，条件到位再做）。
- **验收**：更新/回滚演练记录；包体对比；已有发布流水保持绿。

> **收口（2026-12-15）**：①**更新说明/更新日志**：`src/release-notes.js`（解析 `docs/releases/v<version>.md`、净化为 1200 字符上限、`injectReleaseNotes` 幂等注入 `latest-*.yml` 保字段/版本不符拒绝）；`scripts/upg-p2-04-release-notes.mjs` CLI；两 updater `check()` 返回 `info.releaseNotes`；标题栏 UpdatePill 与「关于」UpdateChecker 展示要点；`.github/workflows/release{,-windows}.yml` 可选注入步骤；`docs/releases/v0.0.7.md`（未发布工作树候选）+ CHANGELOG + DOC-REGISTRY `RELEASE-V007`。②**回滚体验**：`src/update-history.js` 记录经 SHA-512 校验的下载（≤10 条/去重/downloadsDir 边界）；`rollbackInfo()`/`rollback()` 选择严格低于当前版本的已验证旧包并打开前再校验，缺失/篡改拒绝并剔除；IPC `updater:rollback`（channels/preload/auto-update 三分支）+ `useAutoUpdate` + UpdateChecker「回滚到 vX」（UI-761 in_progress）。③**安装包瘦身**：`build/pack-prune.js` 移除 `*.map`/lockfile（保留 LICENSE/README），electron-builder extraResources 排除 + afterPack 三处（解出树/重打包 staging/core 嵌套树）调用；source payload 109,441,514→89,372,531 B（−18.34%），本机 v0.0.5 app 资源树 498,572,707→476,146,367 B（−22.4MB，信息性）；未重打完整安装包如实登记。④**跨平台一致性回归**：W11-03 维持 external-blocked，不硬做；updater 双平台逻辑离线演练各通过。⑤**发布流水保持绿**：Golden 本地 v0.0.5 dmg ↔ latest-mac.yml 断言 PASS；updater/feed/IPC/UI-705 回归 31/31、release-contract/item91/release-pack-core-deps/block522 22/22、前端更新相关 26/26、theme-token 21/21、tsc 0、lint PASS。⑥**Golden** 9/9（含 macOS/Windows 0.0.5→0.0.6→0.0.7→回滚 0.0.6、篡改拒绝、CLI 注入/optional skip、包体对比）；**HK-01** `test/upg-p2-04-delivery.test.mjs` **7/7**；`closeout` 全绿；0 新依赖。证据=`acceptance/upgrade-2026-12-14/UPG-P2-04-EVIDENCE.md` + `UPG-P2-04-DELIVERY.json`。

## 5. 验收指标（基线 → 目标）

> 基线以 2026-12-14 实测为准；新指标在 UPG-P0-01 仪表落地后校准，不虚报。目标值是可调整的工程目标，不构成资格声明。

| 指标 | 基线（2026-12-14） | P0 目标 | P1 目标 | P2 目标 |
| --- | --- | --- | --- | --- |
| Golden Path 端到端（安装→首个可信产物） | 未测 | 100% 可复现、TTFR < 5 分钟 | < 3 分钟 | 保持 |
| Golden Task 成功率 | 无基线 | 建基线（15–20 真实任务） | 较基线 +20pp（建议 ≥85%） | ≥90% |
| 中断恢复成功率 | 未测 | 定义并覆盖 golden 集 | 100%（golden 集） | 保持 |
| 每任务人工干预次数 | 未测 | 建基线 | −30% 至 −50% | 保持 |
| 任务级成本/时延可见 | 无账本 | 设计 + 埋点 | 每任务可见，成本 ↓ | 按版本对比 |
| 活跃 canonical docs | 685 registered | ≤100 | 保持 | 保持 |
| acceptance 仓内体积 | 360MB | ≤50MB | 保持 | 保持 |
| 指令体量（AGENTS + skills） | ~15 万字符 / 342 红线词 / 7 组重复 | −50%（≤6 万字符） | 保持 | 保持 |
| docs-touch 提交占比（30 天） | 77.8%（12-07 审查） | < 30% | 保持 | 保持 |
| 巨型文件（>1,500 行） | Top 5 见 §2 | Top 5 拆分完成 | 其余逐步收口 | 保持 |
| helpers 顶层文件 | 234 | ≤60 | 保持 | 保持 |
| UI 观感挂账 | UI-754/755/697/699/730/732–747 等 | verified 或明确 deferred | 保持 | 保持 |
| 3 个标杆领域包 | 无 | — | — | 发布并通过 golden 任务 |
| 评测与学习闭环 | 无产品级 golden eval | Golden 集 + 仪表 | 每包回归 | 每版评测 + 学习闭环案例 |

## 6. 推进纪律与红线

- **发令与串行**：本文件是计划与建议（advice），**落档不等于开工授权**；每包开工前按 `$petri-project-governance` 的 `WORK-PACKAGE-LAUNCH-CHECKLIST` 立项、占串行槽位、单工作包串行，收口后才开下一个。若 owner 给出「按计划连续推进」的预授权，按 §3 顺序逐包执行，遇裁决点停下。
- **质量门**：HK-01 红绿先行（适用面）；定向测试 + `npm run closeout` 全绿；证据落 `acceptance/`；canonical 回写（registry / README / roadmap / handoff / AUDIT-LOG / 相关台账）；显式路径提交、commit/push 按 owner 指令。
- **减法红线**：不删历史、不重写 Git 历史、不删 acceptance 历史证据；证据外置必须保留 manifest + sha256 可追溯；未跟踪 WIP 18 项零触碰；归档遵循 `document-governance.md`（`docs:reconcile` 仅建议，未知 WIP 存在时不批量搬迁）。
- **产品红线**：观感项有 owner 偏好裁决走预审闭环、无偏好保持 `in_progress` 零代签；不新增并列入口/页面/领域工具（除非证明提升 Golden Path 且过 owner 裁决）；不改既有用户裁决（如需改先报 owner）。
- **边界**：不碰 G1+（Provider 矩阵/公证签名/GA/远程发布）、不催外部采购；新依赖默认不引（DEPENDENCY-CHANGE-CHECKLIST）；证书/签名/真机条件项维持 external-blocked。
- **外部条件挂账**：G1 序列 3 SUS 渠道、序列 5 签名证书（非硬门）、W8 保留窗口/17 个大版本依赖、W11-01 后半/W11-03 external-blocked 等仍按原 canonical 队列等待 owner/条件，本计划不重开。
- **风险与反模式**：不要把「证据文件数量」当产品进度；不要用治理自动化代替产品验证；拆分巨型文件不得改变行为（拆前拆后同套绿）；工具面裁剪不得破坏既有用户任务；任何阶段指标未测量前不得宣称达标。

## 7. 第一包建议

**建议首发 UPG-P0-01（基线仪表 + 审核小账，S）**：先把尺子立起来、把 3 项审核小账清零、把分支对齐，再进入 P0-02/03/04/05。之后按 P0 → P1 → P2 逐包发令。

> **UPG-P0-01 已于 2026-12-14 同会话收口**；**UPG-P0-02 已于 2026-12-15 收口**（指令 156,716→59,770 字符；HK-01 6/6）；**UPG-P0-03 已于 2026-12-15 收口**（acceptance 340.78→44.68MiB / repo-eligible 48.22MiB）；**UPG-P0-04 已于 2026-12-15 收口**（Top 5 巨型文件 7,758/5,572/2,106/1,876/1,684→21/16/966/915/963；helpers 232→60；工具契约 124 分层 53/69/2 不代删；closeout 28/28；证据 `acceptance/upgrade-2026-12-14/UPG-P0-04-EVIDENCE.md`）。**UPG-P0-05 已于 2026-12-15 收口**（Golden Path 8 阶段 allPass 29/29、TTFR 4.74s；挂账 22 条 verified 9/superseded 3/deferred 10；证据 `acceptance/upgrade-2026-12-14/UPG-P0-05-EVIDENCE.md`）。**UPG-P1-01 Harness v2 已于 2026-12-15 收口**（Golden Task 集 v2 6/6 vs 基线 3/6、恢复 2/2=100%、人工干预 0.333 vs 0.833、失败可解释 1/1、门禁 8/8；HK-01 16/16；closeout 28/28；证据 `acceptance/upgrade-2026-12-14/UPG-P1-01-EVIDENCE.md`）。**UPG-P1-02 上下文与记忆 已于 2026-12-15 收口**（渐进微压缩 6K token 阈值；Golden 长会话上下文 token 235,475 vs 基线 409,284（−42.5%）；记忆全作用域查看/纠正/遗忘/清空 + 本地检索降级 + 防污染守卫 + 出网审计；Golden 门禁 6/6；HK-01 10/10；证据 `acceptance/upgrade-2026-12-14/UPG-P1-02-EVIDENCE.md`）。**UPG-P1-03 工具契约 2.0 已于 2026-12-15 收口**（契约 2.0 侧车；golden-core 53/53 带 schema/权限/幂等、124/124 完整；统一调用协议兼容 MCP/skills/packs；结构化错误/脱敏审计/回放计划；Golden 9/9、HK-01 9/9；证据 `acceptance/upgrade-2026-12-14/UPG-P1-03-EVIDENCE.md`）。**UPG-P1-04 模型路由与成本账本 已于 2026-12-15 收口**（taskId 归因全链 + provider 写时成本估算；任务级成本账本 UI + `listRecentTaskUsage`；taskKind→角色路由与失败回退实测；响应缓存 Golden 12→4 次外呼 token −66.7%；任务账本端到端 tokens=150/¥0.0003 可见；Golden 7/7、HK-01 7/7；证据 `acceptance/upgrade-2026-12-14/UPG-P1-04-EVIDENCE.md`）。**UPG-P1-05 信任产品化 已于 2026-12-15 收口**（产物可读来源链 + 证据包导出/离线校验/CLI + 出网/凭据/权限/沙箱只读界面 + 安全回归；Golden 11/11、HK-01 6/6；证据 `acceptance/upgrade-2026-12-14/UPG-P1-05-EVIDENCE.md`）。**UPG-P2-01 Pack SDK / 领域包生命周期 已于 2026-12-15 收口**（manifest/semver/权限/内核兼容 + 独立测试认证 + 发布摘要校验 + 安装→升级→回滚→卸载同包实测；Golden 10/10、HK-01 7/7；证据 `acceptance/upgrade-2026-12-14/UPG-P2-01-EVIDENCE.md`）。**UPG-P2-02 标杆领域包 已于 2026-12-15 收口**（生信/3D-CAD/SVG-文档 3 个标杆 pack：技能模板+领域提示+结果展示面+黄金任务/评测+文档；可发现一键安装、装包即注入提示/贡献结果面/发现技能；Golden 3 包黄金任务 100%（9/9）、门禁 7/7、HK-01 5/5；证据 `acceptance/upgrade-2026-12-14/UPG-P2-02-EVIDENCE.md`）。**UPG-P2-03 Learning loop 已于 2026-12-15 收口**（本地 opt-in 轨迹采集+隐私承诺可验证；incidents→lessons→候选 pending→人工批准→发布；版本化评测 v1 0→v2 1（+1.0）闭环；API + CLI；Golden 10/10、HK-01 6/6；证据 `acceptance/upgrade-2026-12-14/UPG-P2-03-EVIDENCE.md`）。**UPG-P2-04 交付体验收口 已于 2026-12-15 收口**（更新说明/更新日志注入+展示、已验证旧包回滚+篡改拒绝、安装包 source map/lockfile 瘦身 payload −18.34%、发布流水可选注入步骤、W11-03 维持 external-blocked；Golden 9/9、HK-01 7/7；证据 `acceptance/upgrade-2026-12-14/UPG-P2-04-EVIDENCE.md`）。**UPG-P0-01～P0-05、P1-01～P1-05、P2-01～P2-04 全部收口；后续排队通用 Agent 内核 SDK 边界化（planned，待 owner 发令）。**

---

**关联文档**：`docs/repair-roadmap-2026-12-07.md`（前序修复总计划）· `docs/next-steps-roadmap.md`（当前下一步指针）· `docs/project-workspace-handoff.md`（恢复点）· `docs/qoder-essence-absorption-plan.md`（Q-MATRIX）· `docs/ui-productization-audit.md`（UI 台账）
