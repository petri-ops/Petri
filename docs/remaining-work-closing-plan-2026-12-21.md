# 剩余工作分阶段收尾计划（2026-12-21）— CLOSING-PLAN-2026-12-21

> 状态：`completed`（2026-12-21 Phase 0–3 全部处置完毕，无 active 待办，Phase 4 不排期；2026-12-22 翻正状态避免 `handoff-auto` 误报）。用户 2026-12-21 发令「列个计划把所有未做的事情 系统性评估 分阶段整完」。
> 性质：阶段编排 roadmap（truthDomain `closing-plan`）。条目真源不在此处：状态词与条目正文以 `docs/remaining-work-plan-2026-11-23.md`（living-plan）、`docs/pending-work-backlog.md`（reference 快照）、`docs/ui-productization-audit.md`（UI 台账）、`docs/DOC-REGISTRY.json`、`docs/format-rhythm-remediation-plan-2026-12-19.md` §6.3 为准；本文只做盘点、评估、分期与验收编排，不复制全文、不改判、不翻任何状态。
> 基线（2026-12-21 复核后现读）：本地 main `349ce9f1e`（本计划落档；其前 `e7794162f` D-CLASS 立项），两笔均未 push；工作树干净；origin/main `ea58d4b81`；CI run `50565086021` 红于 `gate:repo-isolation`。
> 阶段口径：G0 永久 maintained · G1 进行中（六序按令推进）。

## 1. 结论（先看）

- 真正需要动手的欠账集中在 4 个阶段：**Phase 0 止血（2 个轻量包）→ Phase 1 台账与门禁硬化（1 个多切片包 + 4 个裁决点）→ Phase 2 UI 债 6 条（其中 1 条只差台账归位）→ Phase 3 产品/能力候选（逐项发令）**。
- 按裁决不做 / 等外部条件的项单列 **Phase 4**，不排期、不催。
- 旧 backlog 推进队列 11 行是历史快照（reference），已逐行预核（见 §2.2）：多数为 stale（实际已完成），真剩余只有 B1b schema 落点、蓝图 W3 候选、BIO-7/PL-7 候选池与观察项。
- 建议执行序：Phase 0 → 1 → 2 → 3，逐阶段一个串行包，每阶段收口后再发下一阶段口令。

## 2. 全量未决盘点与评估（2026-12-21 复核）

> **复核口径**：逐项对 Git 提交、DOC-REGISTRY、UI 台账正文、代码现读与 `gh` 现读，防止把「已完成但台账滞后」误当未做。复核结论已并入下表；「现状」列写明真实完成度。

### 2.1 Phase 0 · 立即处理（当前阻塞 / 半成品）

| 编号 | 项 | 现状（证据） | 类型 | 体量 | 归属 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| P0-1 | D-CLASS-MECHANICAL-REALIGN-2026-12-20（active 轻量包） | 复核：仅立项 `e7794162f`；`docs/pending-work-backlog.md:319` 仍写「票保持 open」；`remaining-work-plan` §D:87 未归位；HK-01 与 acceptance 目录未建 → **真未做** | 文档对账 | S | Agent（已发令，active） | 直接收口：backlog C-47 行、§D 四项、§A2/§B 滞后词、HK-01、acceptance、提交 |
| P0-2 | CI 红 `gate:repo-isolation` | 复核（`gh run list` 现读）：origin/main run `50565086021` 仍 failure：`host-sdk 快照缺失 docs/orch-2-swarm-adr-2026-12-15.md`。根因：S-02 把 10 门接入 CI 后首次在 provision 环境执行；CI 只解压各仓 `packages/`，host-sdk 的 `docs/` 不在包内；`scripts/repo-isolation-gate.mjs:153` 对 host-sdk 侧文件硬要求存在，只有 kernel 侧（:165）有 CI 不可比分支 | 门禁回归（真红） | S | Agent（需发令） | 修门禁：CI 供给态下 host-sdk 的 `docs/` 快照文件走不可比（与 kernel 同语义），补 HK-01 回归；备选 provision 带 docs（改 action + 重传镜像，重） |
| P0-3 | 工作树 / 推送收尾 | 复核：工作树已干净（2026-12-21 `349ce9f1e` 已带上 2 个 compact 轮转文件）；**仅剩 push**（本地领先 origin 2 提交） | 仓库卫生 | S | Agent | 已执行（2026-12-21）：随 Phase 0-B 推送；CI 结果见 §6 |

### 2.2 Phase 1 · 台账与门禁欠账

| 编号 | 项 | 现状（复核后） | 类型 | 体量 | 归属 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| P1-1 | AUDIT-LOG「当前待处理项」陈旧行 | 复核：BLOCK-499（registry completed）、BLOCK-496（`5ca134b7b` 收口 commit）、BLOCK-492（规划批，文档已在 `01d4d0327` 清理删除）、W3-NODE-DEBT（REPAIR-ROADMAP completed，W3-REM 30 红已清）均已在表仍显示 🔵/🚀；另有 2026-10~11 的 🟡/📃/🗃 历史行。`audit:compact --dry-run` 预演可自动分诊 15 行（下次 closeout 首步自动执行） | 台账漂移 | S | Agent | 已执行（2026-12-21）：`audit:compact` 自动分诊 15 行归档（`audit-log-compact-2026-12-21.md`）+ 人工复核；不删历史 |
| P1-2 | backlog 推进队列 11 行逐行定性 | 复核结论（逐行）：**stale（实际已完成）**=QODER-REM（qoder 母纲 §6.5 串行队列清零，Q4b/Q9-REM/P4-REM 均收口）、BIO-3/UI-456（UI-456 **verified 2026-10-08**）、BIO-5/UI-457（UI-457 **verified 2026-10-16**）、UI 过目清偿 BLOCK-184（`d31a60114` completed）、设置 B/C 主体（BLOCK-206/207/209/210 completed 2026-10-18）、PL/BIO 池主体（G0-BIO / G0-PLATFORM 均 completed，PL-3/4/5/6 已交付、BIO-6 形态 b 交付）；**半真**=设置 B（B1b 仍余 10 处落点未收编，真缺口）、harness 地基三件（④ 存储能力协商 `supports_*` 已在 `libs/libcore/storage` + `server/routes/storage-capabilities.js` RW-05 交付；③ 并行调度已在 kernel task-api；仅 turnId 细粒度可选增量）；**真未做**=蓝图 W3 候选（ORC-3/4、CAP-3、MDL-1/2、KNW-5、DIST-3 等，maturity blueprint 均标候选）、BIO-7/PL-7 候选池（逐项裁决）；**观察**=CK-08、BK-02 | 历史快照定性 | S | Agent + owner 裁决 | 已执行（2026-12-21）：5 行 stale 搬入「2026-12-21 队列归位」；2c/2d/蓝图 W2/7+ 状态格更新为复核结论；B1b、蓝图 W3、候选池留候选 |
| P1-3 | 5 条历史台账行引用未登记文档 | 复核：BLOCK-505 / 503 / 500 / 496 / 492 引用的 5 份文档均已被 `01d4d0327`「收敛旧文档与转换证据」删除（不在盘，不可补登记） | 文档治理 | S | Agent | 已执行（2026-12-21）：5 行引用改为归档注记（原 docs 文档已于 `01d4d0327` 删除）；`audit:compact` 登记滞后提示归零 |
| P1-4 | `verify:clean` 未跑 + Windows 未验 | 复核：TS-LINT-DEBT 仅跑了本地 lint + closeout；无 `verify:clean` 重跑证据；`ci.yml` 无 Windows leg | 验证缺口 | S–M | Agent / owner | Phase 1 收口时跑一次 `verify:clean`；Windows 腿按 P1-5b 裁决 |
| P1-5a | `server/petri.db` 历史空库对象 | 复核：`d87565a81` 已取消跟踪（`git ls-files` = 0），但历史对象仍在 Git 历史中 | 裁决 | S | owner | **裁决（2026-12-21 用户「按照你的建议来」）：维持不清理**（已入库历史不动） |
| P1-5b | Windows CI 腿 + `test:changed` 入 CI | 复核：`ci.yml` 注释明写「Windows CI 腿待与 W3 假红治理同批补」「test:changed 仍待 W3 清存量红后接入」；W3 已清，条件已具备 | 裁决 | M | owner | **裁决（2026-12-21）：先不做，维持登记**（CI 成本与 provision 的 Windows 路径未验证） |
| P1-5c | 分支策略与保护规则 | 复核（`gh api .../branches/main/protection`）：经典保护规则存在，必需检查 `stability`；直推账号可绕过；`COLLABORATION.md` 已注明「规则在而无强制」 | 裁决 | S | owner | **裁决（2026-12-21）：维持现状并注明**（`COLLABORATION.md` 已注明「规则在而无强制」） |
| P1-5d | K-26 EAR 上限冲突 | 复核：`scripts/lib/post-h9-k5-perf-matrix.mjs:150,153` 钉 `frozenRatio 40–45` 与 `targetPct===45`；当前 manifest `earPct=44.9%`，再资产化即越界判红 | 裁决 | S | owner | **裁决（2026-12-21）：上限 45→100**（只保物理边界；下限 40 / 阈值 40 / 45% 目标 / 真棘轮不变）；已改 `post-h9-k5-perf-matrix.mjs` + 测试 |
| P1-5e | root `react` / `@types/react` 归属 | 复核：`petri-copilot-ui` 的 `package.json` 已有 `react`/`react-dom`（peerDependencies），**缺 `@types/react`**；root `devDependencies` 有 `react`/`react-dom`/`@types/react`；`frontend/package.json` 自带一套。S-05b 结论=移除 root 即 `quality:types` 红（copilot-ui 源码类型解析回退 root） | 依赖治理 | S | Agent（独立仓） | 已执行（2026-12-21）：copilot-ui 仓声明 `@types/react` devDependency（`3c9a464`）→ check 8/8 → 更新 pin → `gate:copilot-ui` PASS；host 移除 root 三件复测仍红（TS 经符号链接路径解析）→ 维持保留并登记 |
| P1-6 | 交接文档收尾 | 复核：`next-phase-e2e-prompt-2026-12-20` registry 仍 active（D-CLASS 消费后应 completed / 归档） | 文档治理 | S | Agent | 已执行（2026-12-21，随 D-CLASS 收口）：`next-phase-e2e-prompt-2026-12-20` 翻 completed |

### 2.3 Phase 2 · UI 台账 6 条（triage：verified 524 / closed 19 / blocked 1 / live-missing 5，债=6）

| 编号 | 项 | 现状（复核后） | 类型 | 体量 | 归属 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| P2-1 | UI-723 首屏重依赖懒加载与 CSP 端口 | 复核：代码已完成（React.lazy + CSP 端口生成；HK-01 2/2 + 4/4）；**只差实机判据**（3D artifact 会话可证） | UI 验证 | S | Agent | dev Electron CDP 9223 实机判据 → 翻 verified |
| P2-2 | UI-719 断点档位 17→4 档单源 | 复核：代码已完成（635/635 测试、gate:ui-breakpoints PASS）；**只差观感实机判据** | UI 验证 | S | Agent | 同上 |
| P2-3 | UI-521 外观偏好缓存单源 | 复核：代码已完成（`prefCache.drift.test.ts` 6/6）；台账自认「非可见 UI 面，移出实机腿验收域」；**只差台账状态归位** | 台账归位 | S | Agent | 按既有判据翻正 / 归位 |
| P2-4 | UI-513 跨端偏好同步失败可见化 | 复核：`prefsSync` 状态与 ThemeProvider 单测 4/4 已有；**差设置面消费（失败提示）** | UI 功能 | M | Agent | 补设置面消费 + 实机 |
| P2-5 | UI-534 MCP 服务货架治理状态 | 复核：契约/数据面完成（policy 摘要 9/9）；**差货架 UI 控件**（信任/阻断操作入口） | UI 功能 | M | Agent | 补控件 + 实机 |
| P2-6 | UI-725 背景水印可替换设置 | 复核：代码已完成并合入 main（`fef1a07d3` 三态/自定义图/透明度；`236f4b34d` 内置图样六选一）；`git worktree list` 仅 main，独立 worktree 已不在；**差 owner 观感过目**（证据目录已在 `8f1c8b1d1` 清理中删除） | 观感验收 | S | owner / Agent | 走偏好预审闭环实机截图或 owner 一次过目后翻 verified；不再按「blocked worktree」处理 |

### 2.4 Phase 3 · 产品 / 能力候选（逐项发令）

| 编号 | 项 | 现状（复核后） | 类型 | 体量 | 归属 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| P3-1 | A1 静默吞错扩面 | 复核：本体已合入；W4-17 已扩一批（`helpers/conversations.js` 13 处 + `agent-fallback.js` 4 处，棘轮 359→342）；现 `test/silent-catch-baseline.json` total=60（S-03 下调到现值）；**剩余存量扩面未开** | 工程债 | S | Agent | 发令即做（按文件族逐批） |
| P3-2 | B2 间距 token 收尾 | 复核：未动（无相关提交）；观察·收尾项 | UI 债 | S | Agent | **owner 2026-12-21 确认按建议：维持观察，不立项** |
| P3-3 | 视觉逐屏改版（Orca item 24） | 复核：无相关提交，**真未开工** | 产品 | L | owner 裁决 | **owner 2026-12-21 确认按建议：先给设计方向/标准再立项，否则不做** |
| P3-4 | A5 外部监督器 U 类 | 已收口（2026-12-21 owner「选 C」）：复核发现 C 形态 `server/helpers/runtime/external-supervisor.js` 已在主线（队列4 `450483bc3`）+ A-会话级 L2 已落（2026-11-25 owner 裁决；`block520-a-supervisor-l2.test.mjs` 5/5、`harness-a5-external-supervisor.test.mjs`）；L3 永久不做；U 材料翻 ruled | 裁决 | M | owner | 已按 owner「选 C」记录裁决，无需新代码 |
| P3-5 | 设置 B/C 剩余 | 复核：主体已交付（BLOCK-206/207/209/210 completed 2026-10-18）；**仅余 B1b schema 落点（10 处未收编）** 与 reduced-motion 部分交付 | 产品 | S–M | owner 裁决 | **owner 2026-12-21 确认按建议：暂不立项，维持登记（B1b 留候选）** |
| P3-6 | BIO / PL 领域池 | 复核：G0-BIO / G0-PLATFORM 均 completed；PL-3/4/5/6、BIO-3/5/6 已交付；**仅余 BIO-7 / PL-7 候选池（逐项裁决）** | 领域包 | L | owner 方向裁决 | **owner 2026-12-21 确认按建议：维持候选池，等方向** |
| P3-7 | ~~C-50 / D-04 / C-26-27~~ | 复核：`DECISIONS-EXECUTION-2026-12-18` 已裁——C-50 维持不做、D-04 i18n 不做、C-26/C-27 judge 预算不做（F 组/A7）；**已处置，非未决** | — | — | — | 移出 Phase 3，归入 Phase 4 |

### 2.5 Phase 4 · 按裁决不做 / 等外部条件（不排期、不催）

- 已裁不做：G1 六序的 SUS 真人样本投放、签名 / 公证（可选非硬门）、真机六格 + literal OS reboot（已有 mac arm64 重建 + smoke 68 步 + 双 drill + x64 / Windows build-only CI smoke）；C-50 跨机调度、D-04 i18n、C-26/C-27 judge 预算；工具契约 2 条删除候选、工具按需加载扩展（DECISIONS-EXECUTION-2026-12-18）。
- 对外动作：7 仓无远端 / 不发布；v0.0.7 仅本地候选冻结（不打 tag / 不上传）；SEC-1 保持内部 CA；PROTO-2 wait_feedback；marketplace（C-EXT-2）deferred。
- 观察态：B3 长列表虚拟化（未触发）、CK-08（观察待证据）、BK-02（持续观察）。
- G0 视觉资格诚实红（5 PNG 4 唯一态）维持不补拍；`qualificationEligible:false` 是 G0 常态。

## 3. 分阶段执行计划

### Phase 0 · 止血与清账（S · 2 个轻量包）

- **0-A 收口 D-CLASS（已 active）**：HK-01 `test/backlog-status-alignment.test.mjs` 红→绿；改 backlog C-47 行、living plan §D 四项、§A2/§B 滞后词；证据 `acceptance/d-class-mechanical-realign-2026-12-20/`；六件套回写；提交。
- **0-B CI-FIX**：`scripts/repo-isolation-gate.mjs` 对 host-sdk 的 `docs/` 快照文件在 CI 供给态走不可比 + HK-01 回归；提交。
- push 两笔；确认 origin/main CI 最新 run success。
- 验收：CI 绿、串行槽位空、工作树干净、D-CLASS completed、`next-phase-e2e-prompt-2026-12-20` 收口。
- 启动口令：「开始 Phase 0」。

### Phase 1 · 台账与门禁硬化（S–M · 1 个多切片包 + 4 个裁决点）

- 切片：1-1 跑 `audit:compact` + 人工复核 AUDIT-LOG 归档结果；1-2 按 §2.2 复核结论把 backlog stale 行归位、真剩余转候选；1-3 5 条删除文档引用改指针；1-4 跑 `verify:clean` + 记录未验范围；1-5 按 owner 裁决落地（P1-5a~d）；1-6 copilot-ui 补 `@types/react` + 评估 host 移除 root react 三件；1-7 交接文档收尾。
- 裁决点（开工前 owner 一句话）：P1-5a~d，建议分别为「维持不清理 / 先不做 / 维持并注明 / 上调上限」。
- 验收：台账零 stale；`docs:reconcile` 零候选；`verify:clean` PASS（或如实登记）；裁决项全部有结论并回写。
- 启动口令：「开始 Phase 1」+ 四句裁决。

### Phase 2 · UI 债清零（S–M · 1–2 个包）

- **2-A 实机腿 2 条**（UI-723、UI-719）：dev Electron CDP 9223 flow，判据 pass 才翻 verified。
- **2-B 归位 / 交付 3 条**：UI-521 只做台账归位；UI-513 补设置面消费 + 实机；UI-534 补货架 UI 控件 + 实机。
- **2-C UI-725**：代码已合入 main，走偏好预审闭环实机截图或 owner 过目后翻 verified（不再按 blocked worktree 处理）。
- 验收：UI 台账债 6→0；`ui:audit:check` PASS。
- 启动口令：「开始 Phase 2」。

### Phase 3 · 产品与能力候选（逐项发令）

- 序：3-1 A1 静默吞错扩面（S）→ 3-2 B2 间距 token 收尾（S）→ 3-3 视觉逐屏改版（L，需方向）→ 3-4 A5 U 类（先裁）→ 3-5 设置 B1b（S–M）→ 3-6 BIO-7 / PL-7 候选池（等方向）。
- 每项独立发令 / 立项，不打包捆绑。
- 启动口令：「开始 P3-1」等。

### Phase 4 · 外部条件项（不排期）

- 不催不动；条件到位逐项发令。

## 4. 每阶段通用验收与纪律

- 单工作包串行；HK-01 红绿先行；定向测试 + closeout 全链；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` 必跑；证据 `acceptance/<包>/`；六件套回写；commit/push。
- 观感零代签；有偏好裁决走预审闭环；新裁决点 / 产品级新依赖 / G1+ 停下报 owner。
- 每阶段开工首步现读核对（`git status` / `npm run state` / AUDIT-LOG）；与本文基线不一致以现读为准并更新本文。
- 既有红如实登记，不代修、不混入新包。

## 5. 发令方式

- 逐阶段：「开始 Phase 0」「开始 Phase 1」…
- 整段预授权：「按 CLOSING-PLAN 顺序全部推进，遇到裁决点停下」。
- 单项：「开始 P3-1」…

## 6. 执行记录（2026-12-21）

### Phase 0 · 止血与清账（已完成）

- **0-A D-CLASS-MECHANICAL-REALIGN-2026-12-20 收口**（`977560124`）：backlog C-47/C-56 行状态归位；living plan §D 四项标已归位 + 执行建议第 1 条销号；§A2/§B 滞后词只登记不改判；HK-01 `test/backlog-status-alignment.test.mjs` 5/5（红→绿）；`next-phase-e2e-prompt-2026-12-20` 翻 completed；closeout PASS。证据 `acceptance/d-class-mechanical-realign-2026-12-20/`。
- **0-B CI-FIX**（`b62122e2d`）：`scripts/repo-isolation-gate.mjs` host-sdk 侧快照缺失补 CI 不可比分支（完整检出仍硬判缺失）；HK-01 `test/repo-isolation-ci-provision.test.mjs` 2/2（红→绿）；`test/cross-layer-stability-2026-12-19.test.mjs` 台账断言改为活跃台+归档台合查；closeout PASS。证据 `acceptance/ci-repo-isolation-fix-2026-12-21/`。
- push `origin/main` → `b62122e2d`；CI run `50738733467` 结果见收口笔录。

### Phase 1 · 台账与门禁硬化（已完成）

- 1-1 台账自稳：`audit:compact` 自动分诊 15 行归档（`docs/archive/checkpoints/audit-log-compact-2026-12-21.md`）。
- 1-2 backlog 队列归位：5 行 stale 终态行搬入「2026-12-21 队列归位」；2c/2d/蓝图 W2/7+ 状态格更新为复核结论；队列留 6 行（部分清偿/候选/观察）。
- 1-3 5 条删除文档引用改为归档注记；`audit:compact --dry-run` 登记滞后提示 0。
- 1-5a~d 裁决落地（用户 2026-12-21「按照你的建议来」）：petri.db 维持不清理 / Windows CI 腿先不做 / 分支策略维持并注明 / K-26 上限 45→100（代码 + 测试已改）。
- 1-5e copilot-ui 仓声明 `@types/react` devDependency（commit `3c9a464`，pin 更新，`gate:copilot-ui` PASS）；host root react 三件复测仍红 → 维持保留并登记。
- CI 镜像：pin 更新后 provision 404 → 已构建并上传 `packages-3c9a464….tar.gz` 至阿里云 `/var/www/petri-kernel/`（sha256 对账一致 162df470…），后续 CI 供给恢复。
- 1-4 `verify:clean`（已执行）：纯临时 clone（无兄弟仓供给）红于 quality:lint 117 errors——根因是 `vendor/*` 相对符号链接在 /tmp 无兄弟仓、copilot-ui 类型解析失败（非代码债）；按 CI 同口径 provision 7 兄弟仓后全新 checkout 重跑 CI 静态门 30/30 exit 0（证据 `acceptance/phase1-ledger-hardening-2026-12-21/verify-clean.txt`）。
- 1-6/1-7：`next-phase-e2e-prompt-2026-12-20` 已随 D-CLASS 收口翻 completed；Phase 1 收口。

### Phase 2 · UI 债清零（已完成）

- 复核发现 UI-513（L6-2 横幅）、UI-534（McpPolicyEditor 已接线）、UI-725（代码已合入）为台账滞后，非未交付。
- UI-521 判据审定 verified（非可见 UI 面）；UI-723/719/725/513 实机 flow `ui-debt-live` 判据 PASS（11/11）；UI-534 判据审定 + 实机空态（带 server policy 控件实机腿不可达如实登记）。
- `npm run ui:audit:triage`：verified 530 / closed 19 / **债 0**；证据 `acceptance/ui-debt-clearance-2026-12-21/`。
- 下一步 Phase 3（产品候选：A1 扩面 / B2 间距 token / 视觉逐屏改版 / A5 U 类 / 设置 B1b / BIO-7·PL-7 池）。

### Phase 3 · 产品与能力候选（部分完成；余项待 owner 方向/裁决）

- P3-1 A1 静默吞错扩面：**已完成**（60 处/18 文件全量清零，基线 60→0，gate:silent-catch PASS；证据 `acceptance/a1-silent-catch-expansion-2026-12-21/`）。
- P3-2 B2 间距 token 收尾：维持观察（repair-roadmap W11-05 2026-12-09 已裁「观察维持」；owner 2026-12-21 确认按建议维持）。
- P3-3 视觉逐屏改版（L）：未开工；owner 2026-12-21 确认按建议「先给设计方向/标准再立项，否则不做」。
- P3-4 A5 外部监督器 U 类：**已收口**（2026-12-21 owner「选 C」；C 形态 + A-会话级 L2 均已在主线，L3 永久不做；U 材料翻 ruled；现有监督器测试 15/15）。
- P3-5 设置 B1b（10 处落点收编）：owner 2026-12-21 确认按建议暂不立项，维持登记（B1b 留候选）。
- P3-6 BIO-7 / PL-7 候选池：owner 2026-12-21 确认按建议维持候选池，等方向。
- **Phase 3 全部处置完毕（2026-12-21 owner 确认按建议）**；此后无 active 待办，Phase 4 不排期。
