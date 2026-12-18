# SHARED-BACKEND-DECOMPOSE-2026-12-18 收口报告 — shared-backend 拆散归位

- 基线：`RESULT-CORE-REPATRIATE-2026-12-18`；用户发令「拆散优化就是目前要做的事情 立包搞定」→「开整」
- 形态：BLOCK 单包串行 · 按依赖事实归位（非按进程拆文件）· 证据 `acceptance/shared-backend-decompose-2026-12-18/`

## 1. 审计驱动的方案调整

原规划按 result/scientific/artifact/execution/pack 子域横切成多库。实测依赖图推翻该假设：全库 169 模块只有 53 个连通分量，其中一个 **103 模块巨型块**横跨四区；domain 内部单独看是 **67 模块巨型连通块**（result↔execution 7 条、result→core 9 条、hub execution-provenance 11 入边）。按子域横切会把 internal require 变跨库 require、引入库间循环依赖——技术上被判死刑。

调整为**纵向归位**：core 真共享核留 libs，domain/governance/compat 整块搬到真正用它们的 `host/server/`，用回指软链保持外部 609 处引用零改动。同样达成"大杂烩层级消失"，且不断任何引用链。

## 2. 交付

- **W1 core**：22 模块全部保留在 `libs/shared-backend/core/`（storage 随 init 留 core；7 个多进程共用模块是真共享内核）。
- **W2 domain**：114 文件整块迁 `host/server/domain/`；内部 require 按新路径重写（domain→core 经 `host/server/libcore` 软链 24 处）。
- **W3 compat**：14 shim 整块迁 `host/server/compat/`（逐案退役留后续；3 个"真零引用"复核发现 skill-schema 仍被测试引用，保留）。
- **W4 governance**：迁 `host/server/governance/` 35→33 文件；删 2 个确认零引用的治理 JS（g0-capability-supply-chain / g0-security-permission），对应 JSON 治理数据仍被 g0-baseline 消费、保留。
- **W5 引用/基线**：`libs/shared-backend/{domain,governance,compat}` 三条回指软链 + `host/server/libcore` 软链 → 外部 609 处旧路径零改动可达；内部 168 模块加载零断链；基线迁移（size/console/silent-catch/knip/post-k7/impact-map）。
- 终态：libs/shared-backend 物理只剩 3 根文件 + core 22 JS + 3 软链。

## 3. 门禁

- HK-01 `test/shared-backend-decompose.test.mjs` 6/6（软链终态/归位/删文件/零断链/旧路径可达/barrel 冻结）；定向 33/33。
- `test:changed` 见 test-changed.txt：3562 tests / pass 3544 / fail 6（均为既有红：flow env 棘轮、UI-653、C-53 读数、knip 250 键断言、HK-01-1 正则、UI-699 处置，如实登记未代修）。
- `closeout` 见 closeout-summary.txt：audit:compact/hygiene/docs:check(279)/ui:audit PASS，首个失败门禁 test:changed 同 6 条既有红；`--skip=tests` 复跑其余 30 项门禁全绿、报告级 quality:perf/quality:ear 既有红，见 closeout-remaining-gates.txt；docs:reconcile 0 候选/0 issues。

## 4. 边界

- 不改工具名/DB 表/schema/API/已落盘路径；零新依赖；行为零变化；观感零代签。
- compat 逐案退役、governance 治理数据进一步收敛留后续（本包完成归位，不扩大战果）。

G0 永久 maintained · G1 进行中（六序按令推进）。
