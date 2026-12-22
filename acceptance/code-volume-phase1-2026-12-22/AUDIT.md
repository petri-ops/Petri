# Phase 1 · 历史测试/脚本引用与覆盖审计（2026-12-22 · 只读）

> 工作标签：`CODE-VOLUME-PHASE1-2026-12-22`（只读审计 · 零产品代码改动）。上游：`acceptance/code-volume-audit-2026-12-22/{REPORT.md,PLAN.md}`。
> 基线：`main@12cf2ab39`；产出：本目录 `DISPOSITION.json.gz`（逐文件数据，gzip 归档）+ `audit.mjs`（可复跑；重跑会在本目录重新生成未压缩 `DISPOSITION.json`）。
> 复跑：`env -u NODE_OPTIONS node acceptance/code-volume-phase1-2026-12-22/audit.mjs`。

## 1. 结论（先看）

- 审计范围 **240 文件 / 60,460 行**：`block-*` 测试 170 文件 28,695 行 · `block-*` 测试辅助 2 文件 165 行 · `block-*` 脚本 41 文件 8,302 行 · `g0-*` 脚本 27 文件 23,298 行。
- **keep-active：231 文件 / 57,113 行（94.5%）**；非活跃仅 **9 文件 / 3,347 行（5.5%）**。
- 非活跃 9 文件里：impact-only 6 文件 2,707 行（`g0-rs-p4r-*` 观察驱动 4 文件 2,651 + `block321c-*.ps1` 2 文件 56）· archive-candidate 2 文件 623 行（`block57-live.cjs` 475 + `test/block162-ws-client.mjs` 148）· review-unreferenced 1 文件 17 行（`test/helpers/block235-registry-probe.mjs`）。
- **触发 PLAN §3 Phase 1 止损线**（可处置 < 历史资产 20%：实测 5.5%）→ **建议停止，不启动 Phase 2**；即使全部清理，最多减 3,347 行（主仓 524,410 行的 0.64%，全项目有效 571,550 行的 0.59%），不值得占用串行包与门禁成本。
- 170 个 `block-*` 测试全部被 `scripts/test-all.mjs` 递归收集执行、无 `skip`、无空测试文件；机械信号下 **0 个可安全删除/合并**。语义级合并需逐文件重审，风险高、收益不确定，不建议。

## 2. 方法与口径

- 语料：`git ls-files` 全部已跟踪文本文件（≤2MB），排除 lockfile；逐文件匹配。
- 脚本/辅助：按**文件名/路径**精确匹配（`block57-live`、`g0-rs-p4r-ui-driver` 等）；`block` 编号标签不用于脚本（避免文档/测试提及 WP 编号造成误判）。
- 测试：额外按 `blockN`/`BLOCK-N` 标签统计影响面引用；测试是否活跃以 `test:all` 递归收集为准。
- 活性根：`package.json` / `.github/workflows` / `.agents/**` / 非目标 `scripts/**` / 全部 `test/**`（仅非注释行的真实引用）/ 产品代码 `src,server,frontend,libs` / `build`。脚本之间按引用关系做传递闭包（A 被 live 脚本 import/spawn → A 也 live）。
- 分组统计：live-config / live-test-script / live-code / impact-map（`test/impact-map.json` 规则 patterns/tests）/ docs / acceptance evidence；`DISPOSITION.json` 保留逐文件样本路径。
- 范围外：`scripts/lib/block114-triage-core.mjs`（120 行）与 `scripts/lib/block350-hot-paths.mjs`（59 行）是共享库（被 live 脚本引用），不计入历史驱动范围。

## 3. 测试（170 文件 / 28,695 行）→ 全部 keep-active

| 指标 | 值 |
| --- | ---: |
| `block-*` 测试文件（`test/block*.test.mjs`） | 170 |
| 被 `test:all` 递归收集 | 170 / 170 |
| 含 `test.skip` / `it.skip` / `skip:true` | 0 |
| 无任何 `test()`/`it()` 的空文件 | 0 |
| 列入 `impact-map` 规则 `tests` | 159 |
| 仅列入 `impact-map` `patterns` | 2 |
| 未进入 `impact-map` | 9 |

未进入 `impact-map` 的 9 个（仍被其他测试 / `impact-map-coverage-baseline.json` 引用）：`block126-job-live-log`、`block199-config-drift`、`block322-p3-03-v2b-features`、`block454-p2-deepseek-search`、`block454-p3-ocr`、`block454-p4-files`、`block454-p6-speech`、`block48-computer-tools`、`block63-sidecar-tools`。

说明：30 个测试无字面产品路径引用（多用动态 `pathToFileURL`/`resolve`、dev DB 副本或纯契约断言），属检测启发式边界，不构成可处置信号（例：`block109-orchestration` 动态加载 loop-orchestrator，dev DB 不存在时诚实跳过行为验证）。

**判定**：全部为现行回归网；机械上无可归档/可合并项。任何减量都意味着删除仍在 `test:all` 里跑的保护，不建议。

## 4. 脚本（68 文件 / 31,600 行）→ 61 keep-active，7 非活跃（3,182 行）

- keep-active：61 文件 28,418 行（`block-*` 38 文件 7,771 + `g0-*` 23 文件 20,647）。例如 `g0-rs-p5-acceptance.mjs` 被 11 个脚本 import/spawn、被 `platform-branch-freeze` / `test-affected` 等测试守卫；`g0-rs-p6-*` 互相 import 且被测试引用。
- 非活跃 7 文件：

| 行数 | 文件 | 判定 | 引用面（非 acceptance） | 说明 |
| ---: | --- | --- | --- | --- |
| 1,099 | `scripts/g0-rs-p4r-ui-driver.cjs` | impact-only | 仅 `g0-rs-p4r-ui-observation.mjs` + impact-map `p4r-capture` | G0-RS P4R 观察驱动；无 live 测试/配置引用 |
| 945 | `scripts/g0-rs-p4r-live-observation.mjs` | impact-only | 仅 `g0-rs-p4r-ui-observation.mjs` + impact-map `p4r-capture` | 同上 |
| 414 | `scripts/g0-rs-p4r-ui-observation.mjs` | impact-only | 仅 impact-map `p4r-capture` | 同上（cluster 入口，仅被同 cluster 引用） |
| 193 | `scripts/g0-rs-p4r-source-observation.mjs` | impact-only | 仅 impact-map `p4r-capture` | 同上 |
| 475 | `scripts/block57-live.cjs` | archive-candidate | `test/block57-remote-execution.test.mjs` 仅注释提及 + `docs/ui-productization-audit.md` | 远程执行实机脚本；测试不执行它 |
| 41 | `scripts/block321c-enum-windows-rect.ps1` | impact-only | 仅 impact-map `block321c-center-priority` | Windows 窗口枚举辅助 |
| 15 | `scripts/block321c-resize-window.ps1` | impact-only | 仅 impact-map `block321c-center-priority` | Windows 窗口缩放辅助 |

- p4r 4 文件（2,651 行）互相引用成闭环、不在任何 live 测试/package/workflow/非目标脚本中；acceptance 证据目录 39–41 处提及（多为 closeout/knip 快照，不是执行依赖）。若处置：更新 `p4r-capture` 规则 patterns、保留证据索引、不改 acceptance 证据；预计可减 2,651 行。
- `block57-live.cjs`：移除需同步改测试注释与 `ui-productization-audit.md` 一处提及（475 行）。
- `block321c-*.ps1`（56 行）：impact-map 规则 patterns 引用了它们，测试 `test/block321c-center-priority.test.mjs` 不引用；移除需改规则。

## 5. 测试辅助（2 文件 / 165 行）

| 行数 | 文件 | 判定 | 说明 |
| ---: | --- | --- | --- |
| 148 | `test/block162-ws-client.mjs` | archive-candidate | 文件头称供 `block162-ws-server` / `block162-agent-ws-endpoint` 两测试共用，但这两个测试不在盘（`test/block162*` 仅此文件）；无任何非 acceptance 引用，acceptance 证据 36 处提及。孤儿辅助 |
| 17 | `test/helpers/block235-registry-probe.mjs` | review-unreferenced | 仅被 `impact-map` 规则 `block235-qdomain-p4d-datamodel` 的 patterns 引用；`block235-export-federation-baseline.test.mjs` 不引用它。孤儿探针 |

## 6. 非活跃汇总与止损判断

| 类别 | 文件数 | 行数 | 占历史资产 | 占主仓 | 占全项目有效 |
| --- | ---: | ---: | ---: | ---: | ---: |
| impact-only（脚本） | 6 | 2,707 | 4.5% | 0.52% | 0.47% |
| archive-candidate | 2 | 623 | 1.0% | 0.12% | 0.11% |
| review-unreferenced | 1 | 17 | 0.03% | 0.003% | 0.003% |
| **合计** | **9** | **3,347** | **5.5%** | **0.64%** | **0.59%** |
| keep-active | 231 | 57,113 | 94.5% | — | — |

- 按 PLAN §3 止损线：可处置 < 20% → **建议停止**。
- 9 文件处置还伴随规则/注释/文档同步成本与回归风险，净收益 < 0.6%；单独开 Phase 2 工作包不划算。
- 若 owner 仍决定清理：建议只做一个 S 切片（先清 p4r 4 文件 2,651 行 + 2 个孤儿 helper 165 行，block57-live 与 ps1 视 owner 意见），走 HK-01 红绿 + 定向测试 + closeout；D1 决策点需明确「删除 vs 归档保留指针」边界。
- Phase 3（真重复收敛 ~600–700 行）与 Phase 4（大文件拆分，0 行）均不依赖本结果；但同样收益很低，建议不再单独投入，或仅在恰好改到相邻文件时顺手处理。

## 7. 建议

1. **接受止损，Phase 1 后结束本计划**：历史资产 94.5% 仍是现行回归网/验收驱动；保留现状。
2. 不启动 Phase 2；不启动 Phase 3/4 独立包（收益 <0.6% 或 0 行）。
3. 可选（需 owner 一句话）：只清理 9 个非活跃文件（3,347 行，0.6%），或仅清 p4r 4 文件（2,651 行）；同时更新 `impact-map` 规则、文档/测试注释、证据索引。
4. 本次 Phase 1 只新增 `acceptance/code-volume-phase1-2026-12-22/` 两个文件，未改产品代码、未提交。

## 8. 局限

- 引用匹配为文本级（精确文件名/路径 + 测试标签），动态拼接路径可能漏计（已用测试真实非注释引用与传递闭包降低误判）。
- 测试的语义重复/覆盖重叠未做 AST/覆盖率级分析；`test:all` 是否全部通过未在本只读审计内重跑。
- `lastCommit` 受批量重构影响（多数文件最后改动为 2026-12-07 之后），未用于判定年龄。
