# Petri 模块边界与独立仓独立性审计（2026-12-19 · 只读）

- **文档性质**：`audit`（advisory · 只读审计；本轮不改产品代码、不改门禁、不修复任何问题；问题与建议待 owner 发令另立包）
- **基线**：`c141fb702`（`CROSS-LAYER-STABILITY-2026-12-19` 动态包落档后；`main = origin/main`，工作区干净）
- **口径**：静态 import/require 矩阵 + dependency-cruiser 实测 + Tarjan SCC（`@/` 别名解析）+ 7 仓 `package.json`/源码扫描 + 既有边界门禁实跑
- **用户 2026-12-19 原则**：**独立仓要独立；架构层面 7 个独立仓都属于同一个层（平级 peer），不应相互依赖、相互影响**
- **关联**：`docs/cross-layer-stability-plan-2026-12-19.md`（动态包建议台账 S-01~S-03；本审计的问题作为新建议追加其 §2 台账）

## 0. 结论摘要

1. **大分层边界是干净的**：`frontend ↔ server` 零源码互引；`src → server` 0、`server → frontend` 0；`server → src` 只有 4 条全是登记桥 `src/main/env-coordinator`（A-009）。
2. **但存在 4 类「混在一起」的问题**：① 架构门禁在 SERVER-PROMOTE 后失真（`server` 647 文件 / 869 模块不在 cruise 扫描面，R3/R4 空转）——纯盲区，实测按修正口径 0 违规；② `@/` 别名对 depcruise 不可见（1341 条未解析）→ 3 个真实环 + `pages/project-workspace` 被当公共 barrel；③ `libs → server` 5 条反向依赖；④ `server` 子域双向穿插（无文件级环）+ 若干杂项（死代码/断链 shim/迁移双写）。
3. **7 个独立仓：独立性实测合格**——跨仓源码依赖 0、跨仓 `package.json` `@petri/*` 依赖 0、各仓自带 `npm run check` 与边界门禁（kernel/adapters/host-sdk 3 门 + 5 个 kit 仓 `gate:kit-boundary`）；**唯一跨仓代码混入点是 `petri-host-sdk` 的 vendored kernel 快照（115 文件，`vendor.lock.json` 锁定）**，属「自包含」设计，需 owner 裁决其边界规则与同步口径。

## 1. 模块地图（实测体量）

| 模块 | 体量（不含 node_modules） | 职责 |
| --- | --- | --- |
| `frontend/src` | 623 个非测试 ts/tsx（总 1089，测试 466） | 体验层 React 18 + Vite + TS |
| `src/` | 121 个 js | Electron 壳（main / preload / ipc 29 域 185 通道） |
| `server/` | 647 个 js（cruise 含依赖 869 模块） | 唯一业务后端：routes 87 / agent-tools 72 / helpers 30 子目录 / domain 114 / governance 16 / compat 14 / mcp 27 / packs 25 / boot 3 |
| `libs/` | 25 个 js（libcore 22 + shared-pack-assets + shared-telemetry） | Petri 自有共享库（src+server 双边消费） |
| `host/packages/` | 19 个包级软链 → 7 独立仓（cruise 扫到 240 模块） | 宿主无关 SDK 挂载点 |

## 2. 跨顶层模块引用矩阵（静态 import + require 实测）

```text
frontend -> host: 8     （合法共享层：copilot-ui / shared-config；其中 5 条为 drift test）
server   -> host: 227   （kernel 110 / kernel-adapters 56 / std 41 / shared-config 22 / 其他 8）
server   -> libs: 107   （data-paths 36 / project-run-layout 15 / schema-versions 12 / …）
src      -> host: 9     （shell-kit：electron-backend / electron-security）
libs     -> host: 5     （kernel-adapters/logger、electron-backend/ready-signal、pack-sdk）
libs     -> server: 5   ← 反向依赖（见 §3-C）
server   -> src: 4      ← 全是 env-coordinator 登记桥（A-009）
frontend -> server: 0 ✓    frontend -> src: 0 ✓
server -> frontend: 0 ✓    src -> server: 0 ✓
```

## 3. 「混在一起」的问题（4 类，按严重度）

### A. 架构门禁在 SERVER-PROMOTE 后失真（P0 · 纯盲区，当前 0 违规）

- `scripts/lib/arch-cruise.mjs:23` `CRUISE_TARGETS = ['src','host','frontend/src']` 不含 `server` → 实测 full cruise `total modules 2168` 中 **`server modules: 0`**（647 个后端 js / 869 模块 / 2842 依赖全部漏扫）。该常量自 `8c74040e2`（core→host 迁移）起未再更新；SERVER-PROMOTE 只改了 `.dependency-cruiser.cjs` 的 R5/R6。
- `.dependency-cruiser.cjs`：R3 `from: ^host`、R4 `to: ^host pathNot host/packages/` 现在都是空转（`host` 只剩 SDK 软链）；`host` 目标反而把外部 SDK 240 模块纳入 cruise。
- 后果：R3（后端禁引主进程）、R4（前端禁引后端源码）、R6（内核层禁直引 packs）、P3-no-cycles 对 `server` 全部失效。
- 实测修正口径（R3 `from: ^server`、R4 `to: ^server`、circular）跑 `server + frontend/src`（2455 模块）：**0 违规 0 环**；单独 cruise `server`（869 模块 / 2842 deps）：R6 0 违规、0 环。→ 是门禁盲区，不是现存违规；后续新增不会被拦。
- 旁证：`server/mcp/branch-context.js` 用 `path.resolve(__dirname,'..','..','..','desktop')` 拼旧布局动态 require `src/database/branch-db.js` + `src/migration-runner`（路径失效→catch→null），全仓零引用（死代码），`arch-bridge` 棘轮（`test/arch-bridge-baseline.json` 27 文件）未登记它（正则只认 `env-coordinator` / `server` 桥）。

### B. frontend 的 `@/` 别名对 depcruise 不可见 → 3 个真实环 + pages barrel 混用（P0）

- `.dependency-cruiser.cjs` 未配 tsconfig paths → 实测 full cruise 5702 依赖中 **1341 条未解析（1336 条为 `@/…` 别名）**；`gate:arch-cycles` 报「0 存量环在册」只对相对路径成立。
- 按 `@/` 解析重建图（623 模块，Tarjan SCC）→ **3 个环**（均为 2 节点）：
  1. `frontend/src/lib/selectionBus.ts` ↔ `frontend/src/lib/events.ts`
  2. `frontend/src/lib/model-catalog.ts` ↔ `frontend/src/hooks/useAiSettings.ts`
  3. `frontend/src/components/workspace-panels/RightPanel.tsx` ↔ `frontend/src/pages/project-workspace.tsx`
- 第 3 个同时是「页面/组件混用」：`pages/project-workspace.tsx` 被当公共 barrel——**21 个** `components/hooks/lib` 文件 import `@/pages/...`（18 个只引 `project-workspace.module.css`，7 个引类型/值/组件：RightPanel 从页面 barrel 拿 `RightFileTree/BrowserPanel/readLastPanel/...`，页面又 import RightPanel；另有 `CenterPanel`/`PdfResultViewer`/`AppRailContext`/`DesktopSettingsPanel`/`GeneratedFilesSurface`）。
- 已知存量（有棘轮冻结、只减不增，非新债）：`desktop-bridge-ratchet` **25 文件 / 46 处**直接 `window.petriDesktop` 绕过 `lib/desktopBridge.ts`。

### C. `libs → server` 反向依赖（P1 · 5 条 / 3 文件）

- `libs/libcore/index.js:27` → `server/domain/agent-workflow`（`configure()` 内 lazy require）
- `libs/libcore/init.js:13,26,33` → `server/compat/executors`（顶层）+ `r-executor` + `py-executor`
- `libs/libcore/project-run-layout.js:22` → `server/governance/g0-baseline`（顶层）
- 架构总览 §4 写明 libs「不依赖 petri-server」；`init.js` 实质是「桌面版启动注册执行器/存储」的 server 装配逻辑，放在 libs 属职责混杂。无门禁守护（`test/libs-shared-layer.test.mjs` 只锁目录结构，不锁依赖方向）。

### D. server 内部子域双向穿插（P1 · 无文件级环）+ 杂项

- 双向边（A→B 与 B→A 同时存在）：`helpers ↔ agent-tools`（18/56）、`helpers ↔ routes`（1/166，`helpers/agent-fallback.js` → `routes/ai-agent/resume`）、`helpers ↔ packs`（1/27）、`agent-tools ↔ packs`（24/4）、`domain ↔ governance`（2/5）、`packs ↔ routes`（1/4，`packs/media/generate-tools.js` → `routes/generated-file`）、`packs ↔ mcp`（1/2，`packs/result/result-edit-tools.js` → `mcp/registry`）、`helpers ↔ compat`（2）。
- 其他单向但跨层的：`server/db/schema.js` → `governance/g0-baseline`；`server/compat/skill-kit-config.js` → `domain/pack-registry`；`server/port-guard.js` → `host/packages/electron-backend/src/port-guard.js`（后端引壳层包 1 处）。
- 死代码 / 断链 shim：
  - `server/mcp/branch-context.js`（旧布局 `../../../desktop` 动态 require，失效→null，零引用）；
  - `src/owned-backend-supervisor.js`（MAIN-REPO-EXTRACT E2 兼容 shim，`require('../../host/packages/electron-backend/src/supervisor.js')` 解析到仓外 → `LOAD FAIL: Cannot find module`；零引用，但仍在 `test/knip-baseline.json` 的 `files::` 保留面内）。
- 迁移资产双写（有意 + 有门禁）：`src/migrations/*.sql`（壳层目录，`src/main.js` 启动时 spawn `src/migration-runner.js` 执行）与 `server/domain/*-schema.js` 的 `buildMigrationSql()` 逐字节一致，由 `test/result-studio-migration.test.mjs` 强制。

## 4. 7 个独立仓独立性评估

### 4.1 目标原则（用户 2026-12-19 裁决）

- **独立仓要独立**；**架构层面 7 个独立仓都属于同一个层**（`host/packages` 挂载的 SDK 层，平级 peer）；**不应相互依赖、相互影响**。
- 可检验判据（本审计采用）：
  1. 仓间零源码依赖：无 import/require、无相对路径指向 sibling 仓源码；
  2. 仓间零 `package.json` 依赖：无跨仓 `@petri/*` 依赖、无 `file:`/workspace 依赖；
  3. 仓间零「代码副本」：不 vendor / 不拷贝别仓源码（唯一例外需显式裁决 + 锁）；
  4. 各仓可独立 `npm run check`（不依赖同级目录存在）；
  5. 宿主（Petri）是唯一组合点：仅经 `host/packages` 挂载 + `*-repo.pin.json` + pin gate。

### 4.2 实测结果（7 仓 19 包）

| 独立仓 | 包数 | 跨仓源码引用 | 跨仓 `@petri` 依赖 | vendored 别仓代码 | 边界门禁 / 独立 check |
| --- | --- | --- | --- | --- | --- |
| `../petri-kernel` | 6 | 0 | 0 | 无 | `kernel-boundary` + `kernel-adapters-boundary`（78 + 41 文件 0 违规）+ `npm run check` |
| `../petri-host-sdk` | 7 | 0 | 0 | **有：kernel 快照 115 文件（见 §4.3）** | `host-sdk-boundary`（35 文件 0 违规）+ `npm run check` |
| `../petri-runtime-kit` | 1 | 0 | 0 | 无 | `gate:kit-boundary` + `npm run check` |
| `../petri-pack-kit` | 1 | 0 | 0 | 无 | `gate:kit-boundary` + `npm run check` |
| `../petri-shell-kit` | 2 | 0 | 0 | 无 | `gate:kit-boundary` + `npm run check` |
| `../petri-skill-kit` | 1 | 0 | 0 | 无 | `gate:kit-boundary` + `npm run check` |
| `../petri-copilot-ui` | 1 | 0 | 0 | 无 | `gate:kit-boundary` + `npm run check` |

- 源码扫描 7 仓共 417 个 js/ts 文件：跨仓源码引用 0 真实命中（3 处命中均为测试夹具字符串/注释/自引用：kernel 边界负测夹具 `petri-server/db`、host-sdk 测试断言字符串 `../../../host-tools/index.js`、copilot-ui 注释 `@petri/copilot-ui/api-inject`）。
- `package.json` 扫描：仅 `kernel-cli → @petri/kernel + @petri/std`（仓内自有包），无任何跨仓 `@petri/*` 依赖。
- sibling 路径字符串仅出现在注释/文档（如 `MAIN-REPO-EXTRACT E1/E2` 来源注释）。
- 边界门禁实跑：`node scripts/kernel-boundary-gates.mjs` → PASS（kernel 78 / adapters 41 / host 35 文件，0 违规）；5 个 kit 仓 `gate:kit-boundary` 检查宿主无关（零 electron/express/DB/`PETRI_` 字面量、require 仅 node 内建或 `./` 相对路径、exports 显式）。

### 4.3 唯一跨仓代码混入点：host-sdk vendored kernel 快照

- `../petri-host-sdk/versions.json`：`selfContained: true`，`vendor: { sourceRepo: petri-kernel, sourceCommit: 2ef8a0a311b56735ec001777570a4b46f0267f6d, lockFile: packages/vendor.lock.json }`（vendoredAt 2026-12-17）。
- 快照范围（`packages/vendor.lock.json` 共 **115 文件**）：`packages/std` 9 + `packages/kernel-sdk-ts` 6 + `packages/kernel` 85 + `packages/kernel-cli` 13 + `packages/kernel-adapters/storage/file-storage.js` 1 + `docs/orch-2-swarm-adr-2026-12-15.md` 1。
- 硬规则（`../petri-host-sdk/docs/VENDORING.md`）：禁止在 host-sdk 私改快照；`npm run verify:versions` 逐文件 sha256 校验；改动先在 kernel 提交再 `vendor:sync`；测试不得依赖 `../petri-kernel` 路径。
- 同步现状：kernel pin 已到 `6cbe975`（领先快照 `2ef8a0a` 2 个提交：`eca0709`、`6cbe975`），这两笔只改了 `packages/kernel-adapters/routing/tool-router.js`（不在快照范围）→ 快照范围内文件与 pin 一致，**但 `sourceCommit` 落后 pin 2 个提交**；任何 kernel 快照范围内改动都需手工重新同步。
- 评价：这是「独立仓要独立」目标下**唯一需要裁决的张力点**——「自包含可独立跑 check」（当前设计）与「单一真源 / 同层不混」（同一份 kernel 代码在两仓各存一份，有漂移风险与同步成本）之间的取舍。

### 4.4 独立仓判据对照结论

- 判据 1/2/4/5：7 仓全部满足（零源码依赖、零 package 依赖、各自 `npm run check`、宿主唯一组合点）。
- 判据 3（零代码副本）：6 仓满足；`petri-host-sdk` 不满足（vendored kernel 快照 115 文件）——有 `vendor.lock.json` 锁定 + `verify:versions` 校验，属受控副本，但仍是跨仓代码混入。
- 口径提示：架构总览 §4 将 7 仓分述为 ⑤ 内核与 SDK / ⑥ 生态共享 / ⑦ 运行时，是**用途分组**而非依赖层级；按本次用户裁决，依赖关系上它们是**同层平级（零跨仓依赖）**，建议总览口径注明「同层平级、互不依赖」。

### 4.5 风险与建议（待发令）

- **R1 host-sdk vendor 快照**：owner 三选一——
  (a) 维持 self-contained，但把 `vendor.sourceCommit` 追平 kernel pin，并加门禁：快照范围文件相对 pin 有变更时 `verify:versions` 提示/失败要求 re-sync；
  (b) 取消 vendor 改引用（打破 selfContained 独立可跑，需裁决）；
  (c) 明确「仅快照范围文件变更才需同步」的规则 + 门禁化。
- **R2 跨仓隔离机械门禁**：新增 `gate:repo-isolation`（扫描 7 仓 `package.json` 与源码：禁跨仓 `@petri/*` 依赖、禁 `../petri-*` 源码路径引用；白名单只允许 `host-sdk` 的 `vendor.lock.json` 声明范围），把「独立仓不相互依赖」变成可执行规则。
- **R3 边界门禁覆盖面**：现有 `kernel-boundary` / `kernel-adapters-boundary` / `host-sdk-boundary` 只覆盖 3 仓；5 个 kit 仓的 `gate:kit-boundary` 只查宿主无关，未查「零 sibling 引用」。建议在 `gate:repo-isolation` 统一覆盖。

## 5. 候选处理包（未开工，待 owner 逐条发令）

| 候选 | 范围 | 优先级 | 说明 |
| --- | --- | --- | --- |
| ARCH-GATE-REPAIR | 修 `CRUISE_TARGETS` 加 `server`；R3/R4 `^host`→`^server`；depcruise 配 tsconfig paths 解 `@/`；重跑确认 0 违规 | P0 | 纯门禁修复，预计零违规（已试跑） |
| ARCH-BOUNDARY-CLEANUP | 3 个 `@/` 环 + pages barrel 归位；`libs→server` 5 条收编（init.js 归 server 等）；server 子域反向边收编；死代码 `branch-context` / 断链 shim `owned-backend-supervisor` 清理 | P1 | 涉及搬文件/改引用，需 HK-01 + 定向测试 |
| REPO-ISOLATION-GATE | 7 仓零跨仓依赖门禁 `gate:repo-isolation` + host-sdk vendor 快照裁决/同步规则 | 独立仓 | 需 owner 先裁决 §4.5 R1 |

## 6. 复算方法（只读）

- 顶层矩阵：遍历 `src` / `server` / `libs` / `frontend/src` 的 `require`/`import` 说明符，按顶层目录归并。
- 架构门禁：`node node_modules/dependency-cruiser/bin/dependency-cruiser.mjs src host frontend/src --config .dependency-cruiser.cjs --output-type json`（看 `modules` 与 `unresolved`）；`node scripts/quality-arch.mjs`、`node scripts/arch-cycles-gate.mjs --check`。
- 环：按 `@/` → `frontend/src` 解析后 Tarjan SCC（623 模块）。
- 独立仓：扫描 7 仓 `packages/*/package.json` 与全部 js/ts/tsx 说明符；`node scripts/kernel-boundary-gates.mjs`；`git -C ../petri-kernel log 2ef8a0a..6cbe975`；`../petri-host-sdk/packages/vendor.lock.json`。
- 基线：`c141fb702`。

G0 永久 maintained · G1 进行中（六序按令推进）。
