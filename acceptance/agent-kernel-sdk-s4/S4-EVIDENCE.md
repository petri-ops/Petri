# KERNEL-SDK-S4 二批内核抽取 — 收口证据

- 日期：2026-12-15；基线 `main@844c81087`（S3 收口）；用户「继续」。
- 约束：单一真源、旧路径薄 shim、0 新依赖、不碰 G1+、未跟踪 WIP 零触碰。
- 证据：本文件 + `KERNEL-SDK-S4.json`（Golden **6/6**）+ `test/agent-kernel-sdk-s4.test.mjs`（HK-01 **5/5**）。

## 1. 二批抽取（30 文件 / 3,022 行）

- `model/`（9）：`llm-providers/{model-profile,protocol-conversion,protocol-usage,stream-aggregate,dsml-guard}` + `helpers/model/{model-fallback-policy,model-timeout,model-token-ratios,run-usage}`；`run-usage` 内部 require 改指内核 `./protocol-usage`。
- `policy/`（4）：`approval/{permissions-contract,command-risk-rules,command-risk-spans,upload-domain-validation}`。
- `agent/`（10）：`agent/{agent-execution-policy,agent-pause,agent-reconciliation,agent-task-lifecycle,context-freshness,generation-intent,json-schema-subset,no-stream-subscriber,prompt-enhance-retry,provider-tool-names}`；`json-schema-subset` 改指 `../../std/is-plain-object`。
- `memory/`（3）：`memory/{memory-guard,local-retrieval,embedding-dim-guard}`。
- `loop/` 扩展：`result-cards.js` → `kernel/loop/result-cards.js`。
- `task/`（1）：`task/tool-job-lifecycle-registry.js`（`tool-retry-policy` 因 `process.env` 耦合保持宿主侧）。
- `lib/`（2）：`canonical-json.js`、`budget-constants.js`（shared-primitives 收齐 redaction+canonical-json+budget-constants）。
- 旧路径共 30 个 ≤4 行薄 shim（`module.exports = require(kernel)`），30/30 与内核同一模块对象断言；envexcluded `stream-stall-watchdog`/`tool-retry-policy` 保留宿主实现（`process.env` 耦合不满足零宿主依赖）。
- 内核包导出扩展：`kernel.model/policy/agent/memory/task/lib` 与 `loop.resultCards`；package.json exports 加 `./model ./policy ./agent ./memory ./task ./lib`。

## 2. 验证结果

- HK-01 `test/agent-kernel-sdk-s4.test.mjs` **5/5**（模块表面/旧路径 shim 同源/boundary 70 文件 0 违规/行为 smoke/源码锚点）。
- Golden `scripts/agent-kernel-sdk-s4.mjs` → `KERNEL-SDK-S4.json` **6/6**：extraction_surface_modules（30 文件/3,022 行）、shims_single_source 30/30、env_coupled_not_in_kernel、behavior_smoke、boundary_gate（70 文件 0 违规）、source_anchor_updated。
- 回归：S0–S4 HK + 相关模块回归 **329/329**（含 loop/harness/memory/provider-protocol/model-profile/permissions/command-risk/result-cards/upg-p1-02 等）；`quality:lint` 0 error；`quality:lint:ledger` PASS（warnings 域未涨）；`gate:checkjs` PASS；`quality:knip:check` PASS；`code-size-ledger` PASS；`closeout` 28/28。

## 3. 缺口处置（详见同目录 `GAP-DISPOSITION.md`）

- 本包关闭：G-01 二批宿主耦合纯模块未迁移。
- 下一包 S5 承接：G-02 参考 provider adapter（注入 fetch 单测，实时外部调用仍 external-blocked）、G-05 模拟 packaged 布局路径测试、G-06 模型自动规划 subtasks（planner + CLI `--auto-plan`）。
- 保持外部/裁决：G-03 Java Runtime 不可用（源码就绪）、G-04 独立仓/npm 发布待 owner、G-07 完整安装包重打（G0 边界）、G-09 协议正式 v1 冻结待对外发布裁决。
- 保留策略：旧路径薄 shim（G-08 compatibility）。

G0 永久 maintained · G1 进行中（六序按令推进）。
