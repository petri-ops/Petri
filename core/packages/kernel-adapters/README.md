# @petri/kernel-adapters

Petri 宿主 adapter 层：承接与具体宿主耦合的实现，经**显式工厂依赖注入**访问宿主能力，不直连 `petri-server` db/routes、Express、Electron、better-sqlite3。版本 `0.2.0`，`private: true`（不对外发布）。

## 布局

- `providers/`：DeepSeek/OpenAI-compatible/Anthropic/Responses/DashScope(embedding+vision) 适配、model-gateway、provider 常量/请求/usage helper。
- `lib/`：`logger`、`ai-usage-helper`（注入式用量/成本入口）。
- `storage/file-storage.js`：文件存储（Storage port 契约）。
- `loop/`：`harness-integration`、`post-turn`、`run-persistence` 工厂。
- `stores/policy-observation-store.js`、`routing/tool-router.js`：db/decision 注入工厂。
- `tools/`：`tools-executor` 核心与 active-job/job-support/job-run-finalizer/private-file-handlers/ssh-direct-cluster/preflight/result-files/job-provenance。
- `approval/`：trust-policy、tool-approval-policy、permissions、guest-permissions 工厂。
- `observability/`：incident-log、funnel-log、job-events 工厂。
- `agent/`：agent-resilience、conversation-compaction 工厂；`memory/`：memory-vectors 工厂。

## 约束与门禁

- 边界门禁：`node scripts/kernel-adapters-boundary-check.mjs`（仅允许 Node 内置、`kernel`/`std`/`shared-config` 与本包相对 require；禁止宿主路径）。
- 旧宿主路径为薄 binder/shim，兼容层清单见 `docs/shim-retirement-ledger.md`；新代码直接 require 本包工厂并注入宿主依赖。
- 版本/变更见 [CHANGELOG.md](./CHANGELOG.md)。

G0 永久 maintained · G1 进行中（六序按令推进）。
