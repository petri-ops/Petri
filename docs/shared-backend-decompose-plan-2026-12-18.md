# shared-backend 拆散优化 — SHARED-BACKEND-DECOMPOSE-2026-12-18

- **工作包**：`SHARED-BACKEND-DECOMPOSE-2026-12-18`（BLOCK 形态 · 单包串行）
- **用户发令**：2026-12-18「拆散优化就是目前要做的事情 能否规划一下立包搞定」
- **状态**：`completed`（证据 `acceptance/shared-backend-decompose-2026-12-18/`；执行中按实测依赖图调整方案，见 §5）
- **前置**：`RESULT-CORE-REPATRIATE-2026-12-18`（回迁 shared-backend 到主仓 `libs/`，先收口）
- **依赖**：零新依赖

## 0. 审计事实（2026-12-18 实测，决策依据）

`libs/shared-backend` 188 文件 / 约 3.5 万行，四区消费者分布：

| zone | 模块 | 行数 | 多进程共用 | server 独占 | 无运行时消费者 | 内部互引 |
| --- | --- | --- | --- | --- | --- | --- |
| core | 22 | 2259 | 7 | 7 | 3 | 6 |
| domain | 114 | 30851 | 8 | 50 | 52 | **157** |
| compat | 14 | 210 | 3 | 2 | 8 | 10 |
| governance | 18 | 2077 | 0 | 4 | 14 | 13 |

- **core 真共享 7 个**（data-paths / child-env-sanitizer / db-connection-policy / config-helper / metrics / local-request-boundary / init）：被 src 与 server 双向引用，必须留共享层。
- **domain 高内聚**：内部 157 次 require，入边最高 result-workflow-graph(12) / changeset-service/internal(10) / execution-provenance(9) / result-contracts(9)。**不能按进程拆散单个文件**，要成组搬。
- **真·零引用 3 个**：`compat/skill-schema`、`governance/g0-capability-supply-chain`、`governance/g0-security-permission`（无内部入边、无 scripts/test 引用）。

## 1. 范围（按依赖事实拆散，不是按进程拆文件）

**W1 — core 精简为共享内核**：core 22 模块保留 `libs/shared-backend/core/`；把其中仅 server 用的 7 个 + 无消费者 3 个迁到 `domain/` 或删除；终态 core 只留 7 个多进程共用模块 + 必要基础设施。

**W2 — domain 按内聚子域成组拆分**（核心）：把 114 模块按内部依赖聚类成若干内聚子域，整体迁到 `libs/` 下的独立子库，reference 全量重写。目标聚类（待 W2 精确依赖图确认）：
- `libs/result/` — result-* 家族（workflow-graph / changeset / repository / contracts / replay / compare / evidence-bundle…）
- `libs/scientific/` — scientific-*（replay-package / task-spec / task-planner / task-confirmation）
- `libs/artifact/` — artifact-*（manifest / profiles / interaction）
- `libs/execution/` — execution-*（admission / context / provenance）
- `libs/pack-domain/` — pack-*（registry / scientific-profiles / workflow-templates…）
- 其余 git-adapter / federation / workspace 等按内聚归组
- 每个子库自带 index.js 出口，`libs/shared-backend/domain/` 最终消失或仅留 barrel 转发

**W3 — compat shim 退役**：14 个 shim 逐案——8 个无运行时消费者中，3 个真零引用删除，其余确认无调用方后删；保留仍在用的 6 个（skill/executor 注入面）但迁到对应子库或 `libs/compat/` 统一标注。

**W4 — governance 治理数据归位**：删 3 个真零引用；其余 G0 矩阵（14 JSON + 少量 JS）迁到 `libs/governance/`，明确为治理配置而非运行时代码。

**W5 — 引用全量重写 + 基线 + 收口**：外部 346 处 require（`shared-backend/core|domain|compat|governance/...`）按新子库路径重写；`resolveCore` / `SHARED_BACKEND_DIR` 动态引用同步；impact-map / knip / code-size / silent-catch / eslint-suppressions / post-k7 基线重打；`host/shared-backend` 符号链接策略重定（可能保留为聚合 barrel 或改为多链接）。

## 2. 非范围（红线）

- 不改工具名 / DB 表 / schema 常量 / 已落盘路径 / API 路由 / 历史文档与证据中的旧名。
- 不重开已裁决冻结项；零新依赖；行为零变化；观感零代签。
- 子域拆分以**内部依赖聚类为准**，不按"哪个进程用得多"硬拆（会打断事实链）。
- W2 拆出的每个子域必须整组迁移 + 整组重写引用，禁止半个家族搬迁造成断链。

## 3. 验收门禁

- HK-01 `test/shared-backend-decompose.test.mjs`：锁定子域边界（无跨子域裸 require、每子域 index 出口、零循环依赖）+ 3 个死文件删除 + core 仅留共用模块。
- 全量 `test:changed` / `closeout` / `docs:check` / `docs:reconcile` / `ui:audit:check` 绿；打包态 smoke（子库新路径在 Resources 中可达）。
- 每个 W 阶段单独定向测试 + 证据落 `acceptance/shared-backend-decompose-2026-12-18/`。

## 4. 完成语义

shared-backend 大杂烩目录消失：core 精简为真共享内核，domain 按内聚子域拆成多个 `libs/` 子库，compat 大部分退役，governance 归位；全仓引用零残留旧路径、行为零变化、门禁全绿。

## 5. 收口结果（completed）— 方案按实测调整

**关键调整**：§1 原规划"domain 按内聚子域横切成 libs/ 多子库"经依赖图实测**被否决**——169 模块只有 53 连通分量，存在 103 模块巨型连通块；domain 内部 67 模块巨型块（result↔execution 7 条、result→core 9 条、hub execution-provenance 11 入边），横切会把 internal require 变跨库 require 并引入库间循环。改为**纵向归位**：core 真共享核留 libs，domain/governance/compat 整块迁到主消费者 `host/server/`，用回指软链保持外部引用零改动。同样达成"大杂烩层级消失"，不断任何引用链。

- **W1**：core 22 模块保留 `libs/shared-backend/core/`（storage 随 init 留 core，7 个多进程共用模块为真共享内核）。
- **W2**：domain 114 文件整块迁 `host/server/domain/`，内部 require 重写（domain→core 经 `host/server/libcore` 软链 24 处）。
- **W3/W4**：compat 14 → `host/server/compat/`；governance 35→33（删 2 个零引用治理 JS，JSON 治理数据保留）；skill-schema 复核仍被测试引用故保留。
- **W5**：`libs/shared-backend/{domain,governance,compat}` 三回指软链 + `host/server/libcore` 软链，外部 609 处旧路径零改动可达；内部 168 模块加载零断链；基线迁移 size/console/silent-catch/knip/post-k7/impact-map。
- **门禁**：HK-01 6/6 + 定向 33/33；test:changed / closeout 见证据目录（既有红如实登记）。
- **终态**：libs/shared-backend 物理只剩 3 根文件 + core 22 JS + 3 软链；domain/governance/compat 成为 host/server 的实体子域。

G0 永久 maintained · G1 进行中（六序按令推进）。
