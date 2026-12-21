# 剩余工作分阶段收尾计划（2026-12-21）— CLOSING-PLAN-2026-12-21

> 状态：`active`（advice-only · 只排期不自动开工 · 不占串行槽位）。用户 2026-12-21 发令「列个计划把所有未做的事情 系统性评估 分阶段整完」。
> 性质：阶段编排 roadmap（truthDomain `closing-plan`）。条目真源不在此处：状态词与条目正文以 `docs/remaining-work-plan-2026-11-23.md`（living-plan）、`docs/pending-work-backlog.md`（reference 快照）、`docs/ui-productization-audit.md`（UI 台账）、`docs/DOC-REGISTRY.json`、`docs/format-rhythm-remediation-plan-2026-12-19.md` §6.3 为准；本文只做盘点、评估、分期与验收编排，不复制全文、不改判、不翻任何状态。
> 基线（2026-12-21 现读）：本地 main `e7794162f`（D-CLASS 立项，未 push；工作树 2 个 compact 轮转文件未提交）；origin/main `ea58d4b81`；CI run `50565086021` 红于 `gate:repo-isolation`。
> 阶段口径：G0 永久 maintained · G1 进行中（六序按令推进）。

## 1. 结论（先看）

- 真正需要动手的欠账集中在 4 个阶段：**Phase 0 止血（2 个轻量包）→ Phase 1 台账与门禁硬化（1 个多切片包 + 4 个裁决点）→ Phase 2 UI 债清零（1–2 个包）→ Phase 3 产品/能力候选（逐项发令）**。
- 按裁决不做 / 等外部条件的项单列 **Phase 4**，不排期、不催。
- 旧 backlog 推进队列 11 行是历史快照（reference），先定性再决定是否转工作（Phase 1 切片 1-2），不直接开工。
- 建议执行序：Phase 0 → 1 → 2 → 3，逐阶段一个串行包，每阶段收口后再发下一阶段口令。

## 2. 全量未决盘点与评估

### 2.1 Phase 0 · 立即处理（当前阻塞 / 半成品）

| 编号 | 项 | 现状（证据） | 类型 | 体量 | 归属 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| P0-1 | D-CLASS-MECHANICAL-REALIGN-2026-12-20（active 轻量包） | 仅立项 `e7794162f`；`docs/pending-work-backlog.md:319` 仍写「票保持 open」；`remaining-work-plan` §D:87 未归位；HK-01 与 acceptance 目录未建 | 文档对账 | S | Agent（已发令，active） | 直接收口：backlog C-47 行、§D 四项、§A2/§B 滞后词、HK-01、acceptance、提交；同批带上 2 个 compact 轮转文件 |
| P0-2 | CI 红 `gate:repo-isolation` | origin/main run `50565086021`：`host-sdk 快照缺失 docs/orch-2-swarm-adr-2026-12-15.md`。根因：S-02 把 10 门接入 CI 后首次在 provision 环境执行；CI 只解压各仓 `packages/`，host-sdk 的 `docs/` 不在包内；`scripts/repo-isolation-gate.mjs:153` 对 host-sdk 侧文件硬要求存在，只有 kernel 侧（:165）有 CI 不可比分支 | 门禁回归（真红） | S | Agent（需发令） | 修门禁：CI 供给态下 host-sdk 的 `docs/` 快照文件走不可比（与 kernel 同语义），补 HK-01 回归；备选 provision 带 docs（改 action + 重传镜像，重） |
| P0-3 | 工作树 / 推送收尾 | main 领先 origin 1 提交；`docs/AUDIT-LOG.md` −1 行 + `docs/archive/checkpoints/audit-log-through-2026-12-19.md` +3 行（`audit:compact` 轮转产物，2026-12-20T03:50Z） | 仓库卫生 | S | Agent | 随 P0-1 提交并 push；push 前先完成 P0-2，避免 CI 再红一轮 |

### 2.2 Phase 1 · 台账与门禁欠账

| 编号 | 项 | 现状（证据） | 类型 | 体量 | 归属 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| P1-1 | AUDIT-LOG「当前待处理项」陈旧行 | 🔵 BLOCK-499 / BLOCK-496 / BLOCK-492 已 completed 仍在表；🚀 W3-NODE-DEBT（2026-12-07）实际已完成（W3-REM 已清、REPAIR-ROADMAP completed）仍在表；另有 2026-10~11 的 🟡/📃/🗃 历史行 | 台账漂移 | S | Agent | 按 `audit:compact` 分诊规则归位 / 归档，不删历史 |
| P1-2 | backlog 推进队列 11 行逐行定性 | QODER-REM、BIO-3/UI-456、BIO-5/UI-457、BLOCK-184、harness 地基三件、设置 B/C、蓝图 W3 汇总行、PL/BIO 池、CK-08、BK-02 | 历史快照定性 | S | Agent + owner 裁决 | 逐行标 stale / real / 待裁；stale 行归位，真缺口另立候选 |
| P1-3 | 5 条历史台账行引用未登记文档 | BLOCK-505 / 503 / 500 / 496 / 492 | 文档治理 | S | Agent | 补登记或改指针，二选一；不删历史 |
| P1-4 | `verify:clean` 未跑 + Windows 未验 | FORMAT-RHYTHM 未验证范围如实登记；Windows 路径 / CI 腿未验证 | 验证缺口 | S–M | Agent / owner | Phase 1 收口时跑一次 `verify:clean`；Windows 腿按 P1-5b 裁决 |
| P1-5a | `server/petri.db` 历史空库对象 | 库内 26 表全空、无凭据；清理涉 force-push 与三身份共享主干 | 裁决 | S | owner | 建议：维持不清理（已入库历史不动） |
| P1-5b | Windows CI 腿 + `test:changed` 入 CI | 依赖 W3 清存量红（已清）；CI 成本与 provision 的 Windows 路径未验证 | 裁决 | M | owner | 建议：先不做，维持登记 |
| P1-5c | 分支策略与保护规则 | `COLLABORATION.md` §1 已按实际撤销「禁止直提 main」；`main` 有必需状态检查「stability」但直推账号可绕过 | 裁决 | S | owner | 建议：维持现状并在协作规范注明「规则在而无强制」 |
| P1-5d | K-26 EAR 45% 上限冲突 | 静态矩阵给 EAR 设 45% 上限，与「分子随资产化只增」语义冲突（现 44.8%） | 裁决 | S | owner | 建议：上调上限或改口径，消除越界即红 |
| P1-5e | root `react` / `@types/react` 归属 | `petri-copilot-ui` 源码类型解析回退到 root；移除即 `quality:types` 红 | 依赖治理 | S | Agent（独立仓） | 在 copilot-ui 仓声明依赖 → check → commit → 更新 pin；host 移除 root 依赖 |
| P1-6 | 交接文档收尾 | `next-phase-e2e-prompt-2026-12-20` active（D-CLASS 消费后应 completed / 归档） | 文档治理 | S | Agent | D-CLASS 收口时同步翻 completed |

### 2.3 Phase 2 · UI 台账 6 条（triage：verified 524 / closed 19 / blocked 1 / live-missing 5，债=6）

| 编号 | 项 | 现状 | 类型 | 体量 | 归属 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| P2-1 | UI-723 首屏重依赖懒加载与 CSP 端口 | in_progress；可补实机腿 | UI 验证 | S | Agent | dev Electron CDP 9223 实机判据 → 翻 verified |
| P2-2 | UI-719 断点档位 17→4 档单源 | in_progress；可补实机腿 | UI 验证 | S | Agent | 同上 |
| P2-3 | UI-521 外观偏好缓存单源 | 非可见 UI（drift 单测即证据） | 台账归位 | S | Agent | 按既有判据翻正 / 归位 |
| P2-4 | UI-513 跨端偏好同步失败可见化 | 设置面消费未交付 | UI 功能 | M | Agent | 补设置面消费 + 实机 |
| P2-5 | UI-534 MCP 服务货架治理状态 | 契约 / 类型完成，UI 控件未交付 | UI 功能 | M | Agent | 补控件 + 实机 |
| P2-6 | UI-725 背景水印可替换设置 | blocked（external=true；独立 worktree `petri-ops/watermark-swap`） | UI 功能 | M | owner 裁决 | 决定恢复 worktree 或维持 blocked |

### 2.4 Phase 3 · 产品 / 能力候选（逐项发令）

| 编号 | 项 | 现状 | 类型 | 体量 | 归属 | 建议 |
| --- | --- | --- | --- | --- | --- | --- |
| P3-1 | A1 静默吞错扩面 | 本体已合入，扩面未开 | 工程债 | S | Agent | 发令即做 |
| P3-2 | B2 间距 token 收尾 | 观察·收尾项（裸 px 1055 / token 1645） | UI 债 | S | Agent | 触发条件 / 发令 |
| P3-3 | 视觉逐屏改版（Orca item 24） | 未开工 | 产品 | L | owner 裁决 | 需设计标准 / 方向，单独立项 |
| P3-4 | A5 外部监督器 U 类 | pending_user_ruling（材料已备） | 裁决 | M | owner | 先裁做 / 不做 |
| P3-5 | 设置序列 B/C 剩余 | B：schema B1b 落点；C：两项待核清偿 | 产品 | S–M | owner 裁决 | 并入 P1-2 定性后再定 |
| P3-6 | BIO / PL 领域池 | PL-3 / BIO-5 / BIO-6 / PL-4~6 / BIO-7 池；planned | 领域包 | L | owner 方向裁决 | 非当前主线，等方向 |
| P3-7 | C-50 / D-04 / C-26-27 | 建议不做 / 不批，未正式销号 | 裁决 | S | owner 一句话 | 销号或维持登记 |

### 2.5 Phase 4 · 按裁决不做 / 等外部条件（不排期、不催）

- G1 六序：SUS 真人样本投放不做；签名 / 公证不做（可选非硬门）；真机六格 + literal OS reboot 不做（已有 mac arm64 重建 + smoke 68 步 + 双 drill + x64 / Windows build-only CI smoke；真机格未覆盖如实登记）。
- 对外动作：7 仓无远端 / 不发布；v0.0.7 仅本地候选冻结（不打 tag / 不上传）；SEC-1 保持内部 CA；PROTO-2 wait_feedback；marketplace（C-EXT-2）deferred。
- 观察态：B3 长列表虚拟化（未触发）、CK-08（观察待证据）、BK-02（持续观察）。
- G0 视觉资格诚实红（5 PNG 4 唯一态）维持不补拍；`qualificationEligible:false` 是 G0 常态。

## 3. 分阶段执行计划

### Phase 0 · 止血与清账（S · 2 个轻量包）

- **0-A 收口 D-CLASS（已 active）**：HK-01 `test/backlog-status-alignment.test.mjs` 红→绿；改 backlog C-47 行、living plan §D 四项、§A2/§B 滞后词；证据 `acceptance/d-class-mechanical-realign-2026-12-20/`；六件套回写；提交（含 2 个 compact 轮转文件）。
- **0-B CI-FIX**：`scripts/repo-isolation-gate.mjs` 对 host-sdk 的 `docs/` 快照文件在 CI 供给态走不可比 + HK-01 回归；提交。
- push 两笔；确认 origin/main CI 最新 run success。
- 验收：CI 绿、串行槽位空、工作树干净、D-CLASS completed、`next-phase-e2e-prompt-2026-12-20` 收口。
- 启动口令：「开始 Phase 0」。

### Phase 1 · 台账与门禁硬化（S–M · 1 个多切片包 + 4 个裁决点）

- 切片：1-1 AUDIT-LOG 陈旧行归位；1-2 backlog 11 行定性；1-3 5 条未登记文档引用；1-4 跑 `verify:clean` + 记录未验范围；1-5 按 owner 裁决落地（P1-5a~d）；1-6 root react 归属 copilot-ui 仓；1-7 交接文档收尾。
- 裁决点（开工前 owner 一句话）：P1-5a~d，建议分别为「维持不清理 / 先不做 / 维持并注明 / 上调上限」。
- 验收：台账零 stale；`docs:reconcile` 零候选；`verify:clean` PASS（或如实登记）；裁决项全部有结论并回写。
- 启动口令：「开始 Phase 1」+ 四句裁决。

### Phase 2 · UI 债清零（S–M · 1–2 个包）

- **2-A 实机腿 2 条**（UI-723、UI-719）：dev Electron CDP 9223 flow，判据 pass 才翻 verified。
- **2-B 交付 / 归位 3 条**（UI-521、UI-513、UI-534）：按体量拆包；观感零代签，有偏好裁决走预审闭环。
- **2-C UI-725**：owner 裁决恢复 worktree 或维持 blocked。
- 验收：UI 台账债 6→0（或只剩 owner 明确保留项）；`ui:audit:check` PASS。
- 启动口令：「开始 Phase 2」。

### Phase 3 · 产品与能力候选（逐项发令）

- 序：3-1 A1 静默吞错扩面（S）→ 3-2 B2 间距 token 收尾（S）→ 3-3 视觉逐屏改版（L，需方向）→ 3-4 A5 U 类（先裁）→ 3-5 设置 B/C → 3-6 BIO/PL 池（等方向）→ 3-7 三个旧裁决项销号。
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
