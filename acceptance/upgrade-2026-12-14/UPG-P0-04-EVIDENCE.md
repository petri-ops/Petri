# UPG-P0-04 代码减熵 — 收口证据

- 日期：2026-12-15；基线：`main@28497895b`（UPG-P0-03 收口后）；用户发令：「UPG-P0-04 代码减熵 整完」。
- 约束：**不删历史、不重写 Git 历史、18 项未跟踪 WIP 零触碰、观感零代签、不新增并列入口、不改既有用户裁决、0 新依赖**；删工具须 owner 裁决（本包未删）；历史 acceptance 证据不改写（c53 快照随 CSS/UI 真源漂移重算除外，见 §6）。
- 证据：本文件 + [UPG-P0-04-TOOL-TRIAGE.json](./UPG-P0-04-TOOL-TRIAGE.json) / [.md](./UPG-P0-04-TOOL-TRIAGE.md) + [UPG-P0-04-DEPS-EVALUATION.json](./UPG-P0-04-DEPS-EVALUATION.json) / [.md](./UPG-P0-04-DEPS-EVALUATION.md) + [UPG-P0-04-AFTER.json](./UPG-P0-04-AFTER.json)；基线快照=`UPG-P0-03-AFTER.json` / `baseline.json`。

## 1. 交付结果（现读）

### 1.1 首批 5 个巨型文件（主文件 ≤1,000；新模块 ≤700）

| 文件 | 基线 | 收口后 | 拆分产物 |
|---|---:|---:|---|
| `frontend/src/pages/project-workspace.module.css` | 7,758 | **21**（@import 桶） | 15 个 `project-workspace.parts/part-NN.module.css`（最大 685）；`composes` 对同 partial 同序；原字节拼接逐字节等价 178,691 B |
| `frontend/src/components/copilot/simple-chat.css` | 5,572 | **16**（@import 桶） | 11 个 `simple-chat.parts/part-NN.css`（最大 668）；原字节拼接逐字节等价 136,413 B |
| `core/petri-server/helpers/tools-executor.js` | 2,106 | **966** | +4 模块：`private-file-handlers.js` 336 / `job-run-finalizer.js` 426 / `ssh-direct-cluster.js` 318 / `job-support.js` 195 |
| `frontend/src/components/copilot/SimpleChat.tsx` | 1,876 | **915** | +7 模块：`SimpleChatComposer.tsx` 594 / `SimpleChatTimeline.tsx` 208 / hooks `useSlashComposer` 260、`useComposerSend` 247、`useComposerAttachments` 145、`useMessageChrome` 140、`useComposerDraft` 75 |
| `core/petri-server/loop-orchestrator.js` | 1,684 | **963** | +5 模块：`result-cards.js` 94 / `vision-cache.js` 43 / `run-persistence.js` 352 / `provider-turn.js` 300 / `post-turn.js` 401 |

- `gate:code-size`：台账 **74 → 72 文件**；超预算总行数 **86,917 → 70,762（-16,155，-18.6%）**；生效例外 16 不变（SimpleChat/tools 仍 >700，例外未过期 2026-12-31；主文件均落在 plan ≤800–1,000 目标内；新模块全部 ≤700，未新入 L0 台账）。CSS 两旧 L0 条目随 `--write` 移出；`big-file-anchor.json` 重锚（loop 1684→963、SimpleChat 1876→915；另 2 个未拆文件保持）。
- 行为/兼容：三 JS 文件导出、`_test` 26 键、工厂 6 handler、`runLoop` async、事件/持久化/取消/重试/审批顺序与 B-06 装配点保持；三目标无 `require.cache`/`vi.mock` 直 mock；block462 无关。CSS 走 `@import` 桶（project-workspace partial 为 `*.module.css`，simple-chat 为 plain partial），Vite 构建探针验证作用域/全局/`composes`/`@keyframes` 语义不变；`gate:css-modules` 仅新增「白名单根 family partial」放行（根级新增 plain CSS 仍红，未改 `css-plain-baseline.json` 条目）。
- 事实说明：全仓代码总行数 322,798 → **324,335（+1,537，+0.48%）** / 文件 1,702→1,746——拆分为模块边界、导出/依赖装配、props/hook 签名与兼容 re-export 所增；超预算巨型文件台账净减 16,155 行（-18.6%）。两项同时如实报告，不把「台账减行」冒充「全仓减行」。

### 1.2 helpers 域化 + std 收编

- `core/petri-server/helpers/` 顶层 **232 → 60**（`gate:helpers-placement` PASS；`test/helpers-placement-baseline.json` 下调并更新 `_about`）；172 文件 `git mv` 入 **24 个新域目录** + 1 个并入既有 `remote-execution/`（现 26 子目录：agent 19 / media 19 / model3d 19 / approval 15 / model 10 / automation 9 / web 7 / workbench 7 / decision 6 / config 5 / memory 5 / observability 5 / storage 5 / task 5 / tools 5 / ui 5 / devtools 4 / learning 4 / pack 4 / runtime 4 / git 3 / artifact 2 / godot 2 / knowledge 2 / remote-execution 12 / tools-executor 9）。
- 引用改写：helpers 内部 109 文件/206 specifier + 外部 303 文件/589 处（core 80 / scripts 38 / test 185）；`impact-map` 162 pattern 原位替换（84 rule，rules 保持 508 + 新增 P0-04 规则后 509）；`gate:tracked-consistency` 4,716 处 PASS；`post-h9` 2 处引用迁移。
- **std 单源**：新增 `core/packages/std/atomic-file.js`（`atomicWriteJson`，pid 临时名/mode/chmod/trailingNewline/indent 对齐旧实现）；`core/shared-backend/atomic-file.js` 改薄 re-export；helpers 中 **7 份本地 JSON 原子写 + 6 个既有消费者**改走 std（3 份非 JSON 特殊写未动）。`isPlainObject` 全仓 **24 份本地定义**（helpers 15 + shared-backend 9）收编到 `core/packages/std/is-plain-object.js`；现读全仓仅 std 一处定义（`test/w8-std-and-placement` 增「helpers/shared-backend 无本地定义」契约）。
- 未合并（如实）：`sanitize*` 42 处/25 文件均为域语义，不合并；`resolveDataDir` 4 个 route 回落路径不同，不合并；`agent-journal` 轮转、`local-asr-model`/`whisper-model` 模型安装 3 份特殊写保留。

### 1.3 工具契约分层 / 删除候选 / 依赖评估

- 工具面 **124 未增未删**（模型可见 schema / char 预算未变）；新增不可见 sidecar [`core/petri-server/agent-tools/tool-surface-tiers.js`](../../core/petri-server/agent-tools/tool-surface-tiers.js) + `scripts/tool-contract-triage.mjs`：
  - `golden-core` **53**（prompt 点名 27 ∪ dev DB 调用 37 ∪ eval `tool_used` 7 ∪ 编排/目标/技能/提问内核）、`domain-pack` **69**、`compat-legacy` **2**（`generate_methods`、`verify_state`）；
  - pack 归属：core 77 / result-studio 18 / model3d 12 / computer 9 / media 4 / svg 2 / godot 2；`result_summary`/`result_annotations_list` 标 `handlerPack=result-studio`；
  - 逐条依据（prompt/eval/devCalls/tierBasis/readOnly/risk/sideEffect/deletionCandidate）见 [UPG-P0-04-TOOL-TRIAGE.json](./UPG-P0-04-TOOL-TRIAGE.json)；删除候选 2 条 `ownerDecision=pending`，**本包不代删**；按需加载扩展/`TOOL_FAMILIES` 扩域作为 owner 裁决项登记。
- 依赖过时：**只评估、不升级、0 lockfile/package 变更**：60 行（root 24 / frontend 31 / core 5）→ 26 同 major 可更新 / 26 大版本行（18 个不同包）/ 8 个 wanted=current；详见 [UPG-P0-04-DEPS-EVALUATION.md](./UPG-P0-04-DEPS-EVALUATION.md)。

### 1.4 证据/索引/UI 台账

- `docs/post-k7-readings-single-source.json` 随活源重算（impact-map 509 规则 / 未映射 113 / registry 688 / node tests 963 / fe 449 / evidence 34）；`block404` L0-8 转绿。
- UI 台账新增 **UI-756**（纯重构零视觉/交互变化，按 MAIN-GREEN-FIRST-AID 先例以 blockquote 登记、不占独立台账段、不增证据债；`ui:audit:check` PASS；debt 保持 25+18=43）；`c53` 快照（design/visual/responsive/perf/human-eye）随 CSS 逻辑读取与真源现读重算，**68/68 绿**（同时消化 HEAD 既有漂移；`acceptance/block332/ui-ledger-triage.json` 重算同构）。
- 触发面既有陈旧/环境项随批修正（不冒充拆分引入）：`block67` drag-out token 测试随 W7-10 固定 env token + 无 Origin 变更头；`block70` 默认 bind 对齐 W7-02 `127.0.0.1`；`install-core-deps` 增加 Homebrew 布局 npm-cli 候选（R1d 环境）；P4R 两测在外部 `petri-pack-bio` 缺 `registry/tool-registry.json` 时按既有 Rscript 先例 skip；`project-sandbox-artifacts` final-report 路径；`m6`/`block404`/尺寸锚/共享锚点测试随拆分为事实更新；`scientific-replay-package` 生成脚本自包含 `isPlainObject`（D2 收编误删模板内定义）。

## 2. 验证

- `npm run gate:code-size`：**PASS**（72 文件 = MANIFEST 24 + L0 48；总行 70,762；例外 16）。
- `gate:helpers-placement` 60/60 PASS；`gate:css-modules` PASS（根 13 / 白名单 13 / family partials 11）；`gate:ui-a11y` / `gate:ui-breakpoints` / `gate:ui-layout` / `gate:ui-visual` PASS；`gate:ui-audit`/`ui:audit:check` PASS（历史 670 编号）。
- `gate:silent-catch` 306 / `gate:console` 305 PASS（守恒）；`gate:arch-cycles` 0 环 / `gate:arch-bridge` / `quality:arch` PASS；`gate:version-parity` PASS；`gate:post-h9-contracts` 187/187 PASS；`gate:tracked-consistency` 4,716 处 PASS；`gate:user-assets` PASS；`hygiene:check` / `docs:check`（688）/ `docs:reconcile`（0 issues）PASS。
- `quality:types` PASS；`quality:lint` 0 errors；`quality:lint:ledger` **PASS**（warnings 基线下调 P1463→1462 / T397→396 / S532→528）；`quality:knip:check` PASS（新模块/新文件 0 新增键）；`post-s7-h9-structural-gates` B-04/B-16/B-18 PASS；`post-s7-h9-size-ledger-trace` 全绿；`c53-*` 68/68；`block332` 73/73（含 ui-ledger）。
- 定向测试：helpers 迁移受影响批 194 文件/1484 tests（初跑 6 fail 均修）；tools-executor 25 文件 213 pass；loop 宽回归 535/535；SimpleChat 前端 73 文件/426 tests + 静态 97 tests；CSS 6 契约 46/46 + Node 104/104。
- `npm run test:changed`（closeout 内最终一跑）：changed=749 / nodeTests=721（总 5,370：**5,345 pass / 0 fail / 25 skip**）；前端 **192 文件 / 1,285 tests** 全 PASS；`docs:check`（688）、`ui:audit:check`（670 历史编号）PASS。
- `npm run closeout`：**PASS — 28/28 阻塞门全绿**（报告级 `quality:perf` / `quality:ear` 存量红不改变退出码；`gate:asset-weight` PASS：repo-eligible **48.32MiB / 50MiB**，转换 666 / 压缩 1 / 归档 739 校验通过；较 P0-03 仅新增本包证据 4 文件）。
- 快照：`UPG-P0-04-AFTER.json` 现读 code **1,746 文件 / 324,335 行**（基线 1,702 / 322,798；+1,537/+0.48%）；`docs/` 17.05MB（du）；`acceptance/` 保持 P0-03 减重策略（asset 门禁 48.32MiB≤50MiB）；`.git` 提交后 `git gc`：505.07→**498.49MiB**（含 P0-03 历史旧 PNG；相对 P0-03 收口 499.64MiB 略降 1.15MiB；不 rewrite 前提下旧 PNG 仍在历史）。
- 未跑：CI 全量、`closeout:full`、P4R/P6 实机/存证重采（外部 bio pack 不完整）、全量 `test:all`（已由 721 定向 + 宽回归覆盖，但非全量声明）。

## 3. 诚实缺口与边界

1. **工具「裁剪」是分层标注 + 删除候选，不是删除**：124 工具、模型可见 schema、prompt 字符全部未变；`generate_methods`/`verify_state` 仅列候选（ownerDecision=pending）；按需加载扩展（domain-availability manifest 化 / TOOL_FAMILIES 19 域）留 owner 裁决。**未做删减**。
2. **全仓代码行数 +1,535（+0.48%）**：模块边界/装配/兼容导出所致；超预算巨型文件台账 -16,155 行（-18.6%）；主文件 tools 966 / loop 963 / SimpleChat 915 仍 >700 预算（≤1,000 达标），沿用未过期例外（2026-12-31），未强行拆到 ≤700。
3. **helpers 顶层 4 个 >700 文件仍在**（tools-executor 966 已拆、scene3d 1286、knowledge-space 880、methods-export 730）：P0-04 只承诺顶层 ≤60 + 收编重复工具；这些巨型 helper 留待后续拆刀。
4. **P4R/P6 历史 source-hash 存证**仍记录旧 `SimpleChat.tsx`/CSS hash；本环境 `petri-pack-bio` 缺 `registry/tool-registry.json`，P4R 两测按环境前置 skip（非静默跳过：meta 测试显式校验 blocker 文案）；若重跑 P4R/P6 需按验收脚本流程重绑 `--write-evidence`。
5. **c53 快照重算**同时消化了 HEAD 既有漂移（token assertions 19→21、UI 台账/证据债、focusVisibleRules 100→111 等）；`sourceCommit` 记录为 28497895b（提交前提；测试不锚 commit）；旧 c53 证据的 10 余项漂移不再保留为红。
6. **触发面既有红修正**：block67/block70/release-pack-R1d/P4R-skip/m6/block404 等属「静态路径或环境触发」的既有陈旧项，均在 §1.4 列明；未修无关既有红（`post-s7-color-ratchet` 因 UpdatePill 存量字面量；`quality:perf`/`quality:ear` 报告级；`block176` 等未选中项）。
7. **UI-756 纯重构零视觉/交互变化**：未做实机视觉 A/B（由字节守恒 + 语义测试 + 门禁兜底）；未代签观感；不占 UI 段/不增证据债。历史 `g0-rs-p4/p4r/p6/ux1h` 源哈希脚本若重跑需重绑。
8. **`post-h9` 证据台账**：期间一次 `post-s7-hygiene-gates` CLI 副作用把 `ipc-unused-triage`/`prompt-injection-inventory`/`structural-triage` 重写为 175；已恢复 HEAD 版本（历史 165 账本零改写），`gate:post-h9-contracts` 187/187 复绿。
9. **未接 CI/未跑全量**：新增 `scripts/tool-contract-triage.mjs`、`scripts/lib/css-logical-read.mjs` 已入 impact-map（`upg-p0-04-code-entropy` 规则，scripts 分类恰一），CI workflow 未改；全量 `test:all`/`verify:clean` 未跑。
10. 0 新依赖；18 项未跟踪 WIP 零触碰（`gate:user-assets` PASS，untracked=18）。
