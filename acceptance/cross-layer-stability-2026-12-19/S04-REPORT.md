# CROSS-LAYER-STABILITY-2026-12-19 S-04 收口报告

- 工作包：CROSS-LAYER-STABILITY-2026-12-19（动态包 · planned · S-04 单条发令）
- 用户发令：2026-12-19「可以的 直接搞完 S02-08」
- 基线：HEAD = origin/main = `cc9c0145b`（S-05 收口后，工作区干净）
- 范围：架构门禁修复——`CRUISE_TARGETS` 补 `server`；R3/R4 `^host`→`^server`；depcruise 配 tsconfig paths 解 `@/`；修正口径 0 违规 0 环

## 1. 缺陷（审计 §3-A）

- `scripts/lib/arch-cruise.mjs` `CRUISE_TARGETS = ['src','host','frontend/src']` 无 `server` → 647 个后端 js / 869 模块漏扫，R3/R4/R6/无环对后端全盲。
- `.dependency-cruiser.cjs` R3 `from: ^host`、R4 `to: ^host pathNot host/packages/` 在 SERVER-PROMOTE 后空转（`host` 只剩 SDK 软链）。
- 未配 tsconfig paths → `@/` 别名 1341 条未解析 → 环与跨层边不可见。

## 2. 修复（3 文件 + 文案同步）

| 文件 | 改动 |
| --- | --- |
| `scripts/lib/arch-cruise.mjs` | `CRUISE_TARGETS = ['src', 'server', 'frontend/src']`（补 server；移 host——外部 SDK 由独立仓门禁守护）；`runSharedCruise` 返回补 `totalCruised` / `totalDependencies`（缓存同步） |
| `.dependency-cruiser.cjs` | R3 `from: ^server`（to `^src`，env-coordinator 登记桥 pathNot 保留）；R4 `to: ^server`；`options.tsConfig = { fileName: path.join(path.dirname(module.filename),'frontend','tsconfig.json') }` |
| `scripts/quality-arch.mjs` / `scripts/arch-cycles-gate.mjs` / `arch-cruise.mjs` | 文案同步（R1-R6 / src/server/frontend/src 范围） |

**tsConfig 绝对路径说明**：depcruise 把 `tsConfig.fileName` 原样传给 TS `parseJsonConfigFileContent` 作 `configFileName`；相对路径会让 `include: ["src"]` 相对 cwd 解析（根 `src/` 无 ts 文件 → TS18003），必须绝对路径（`path.join(__dirname, ...)` 运行时解析，随配置序列化进临时 cruise 配置）。

## 3. 试跑实测（修正口径）

- `src server frontend/src`：**2316 模块 / 7592 依赖 / 0 违规 0 环**；未解析 1341→14（余 14 = 动态 require / 外部依赖 `@modelcontextprotocol` / `occt-wasm` / `tiktoken` / `puppeteer` + 断链 shim `src/owned-backend-supervisor.js`，S-07 清理）。
- `npm run quality:arch` → PASS（R1-R6 无违规）；`node scripts/arch-cycles-gate.mjs --check` → PASS（0 存量环在册，无新环）。
- 注：S-05 已先行消除前端 3 环，故本次 @/ 解析打开后 0 环（依赖顺序：S-05 → S-04）。

## 4. 契约测试（HK-01 红→绿）

`test/cross-layer-stability-2026-12-19.test.mjs` 追加 2 断言（S-01 5 + S-09 4 + S-02 1 + S-05 3 + S-04 2 = 15）：

1. 配置断言（CRUISE_TARGETS 含 server 不含 host；R3 from ^server；R4 to ^server；tsConfig 绝对路径）+ `runSharedCruise()` 实测 R1-R6 0 违规 / 0 环 / totalCruised≥2000；
2. 台账回写 + 证据落盘。

红态（stash 回退配置后跑）：`s04-hk01-red.txt`（13 pass / 2 fail）；绿态：`s04-hk01-green.txt`（15/15 PASS）。

## 5. 影响面 / 红线

- 仅门禁配置/脚本 + 测试 + 文档/证据；零产品代码；零新依赖；未动 server / 独立仓 / pin；未放宽任何门禁（门禁从盲区恢复为生效）。
- 动态包 status 仍 `planned`（S-03、S-06、S-07、S-08 进行中）。

## 6. 验证

- HK-01 15/15（红→绿）；`quality:arch` PASS；`arch-cycles-gate --check` PASS；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `closeout` 全绿见 `s04-closeout.txt`（报告级既有红 quality:perf / quality:ear 如实登记）。

G0 永久 maintained · G1 进行中（六序按令推进）。
