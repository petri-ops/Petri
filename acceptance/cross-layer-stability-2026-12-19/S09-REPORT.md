# CROSS-LAYER-STABILITY-2026-12-19 S-09 收口报告

- 工作包：CROSS-LAYER-STABILITY-2026-12-19（动态包 · planned · S-09 单条发令）
- 用户发令：2026-12-19「记 S-09 并开始」
- 基线：HEAD = origin/main = `8236afe2e`（S-01 收口后，工作区干净）
- 范围：启动时 `plugin load failed` —— `src/plugin/paths.js` `resolveProjectRoot()` 仍返回 `host`（SERVER-PROMOTE 遗留）导致 4 处 `PROJECT_ROOT/server/*` 断链

## 1. 根因（只读核实）

| 项 | 事实 |
| --- | --- |
| 缺陷函数 | `src/plugin/paths.js:52-55` `resolveProjectRoot()`：dev 返回 `path.resolve(__dirname,'..','..','host')`；packaged 返回 `path.join(process.resourcesPath,'host')` |
| 目录现状 | SERVER-PROMOTE（2026-12-18）后 `host/` 只剩 `README.md` + `packages/`；`server/` 在仓根（打包态 `Resources/server`，见 electron-builder.yml `./server → server`） |
| 下游 4 处 | `src/plugin-manager.js:92` / `src/plugin/installed.js:20` / `src/plugin/uninstall.js:37` 的 `path.join(PROJECT_ROOT,'server','plugin-loader.js')`；`src/plugin/paths.js:101` 的 `require(path.join(PROJECT_ROOT,'server','config'))` |
| 失败表现 | 修复前 `require('./src/plugin-manager.js')` → `MODULE_NOT_FOUND: Cannot find module '.../host/server/plugin-loader.js'`；`src/main/_plugin-loader.js` 捕获并打印 `[desktop] plugin load failed: ...`（非致命，应用无插件启动） |
| 影响面 | dev 与 packaged 双模式都错（packaged 期望 `Resources/server/plugin-loader.js`，实际拼出 `Resources/host/server/...`）；`PROJECT_ROOT` 无其他消费者（`plugin-manager.js:550` 仅 re-export，grep 全仓无外部解构） |

## 2. 改动（1 函数 2 行）

`src/plugin/paths.js` `resolveProjectRoot()`：

- 改动前：packaged → `path.join(process.resourcesPath, 'host')`；dev → `path.resolve(__dirname, '..', '..', 'host')`
- 改动后：packaged → `process.resourcesPath`；dev → `path.resolve(__dirname, '..', '..')`（仓根）
- 语义对齐 `src/main/core-utils.js` 的 `_PROJECT_ROOT`（dev=仓根，packaged=resourcesPath）；4 处下游 `path.join(PROJECT_ROOT,'server',…)` 无需改动即恢复。

行为：插件加载链（`src/main.js → src/main/_plugin-loader.js → src/plugin-manager.js → server/plugin-loader.js`）恢复可解析；`getServerConfig()` 的 `server/config` 同步恢复。

## 3. 契约测试（HK-01 红→绿）

`test/cross-layer-stability-2026-12-19.test.mjs` 追加 4 断言（S-01 5 断言保持全绿 → 共 9）：

1. dev：子进程 require `src/plugin/paths.js`，`PROJECT_ROOT === 仓根`，`server/plugin-loader.js` 与 `server/config.js` 可解析；
2. packaged：子进程 mock electron（`app.isPackaged=true`）+ `process.resourcesPath`，`PROJECT_ROOT === resourcesPath`（无 `host` 后缀）；
3. `plugin-manager` 顶层 require 不再 `MODULE_NOT_FOUND`，`loadAllPlugins` 为 function；
4. 台账回写 + 证据落盘（S-09 已收口 + 本目录 s09-* 文件在场）。

红态：`s09-hk01-red.txt`（5 pass / 4 fail）；绿态：`s09-hk01-green.txt`（9/9 PASS）。

## 4. 影响面 / 红线

- 只动 `src/plugin/paths.js` 1 函数 + 契约测试 + impact-map/文档/证据；未动 `server/`、独立仓、pin、门禁基线。
- 零新依赖；未放宽任何门禁；未动 UI（UI 台账 N/A）。
- 动态包状态保持 `planned`（S-02~S-08 仍待 owner 逐条发令）；本次仅 S-09 收口。

## 5. 验证

- HK-01 9/9（红→绿）；定向测试见 `s09-targeted-tests.txt`；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `closeout` 全绿见 `s09-closeout.txt`（报告级既有红 quality:perf / quality:ear 如实登记）。
- 证据目录：`acceptance/cross-layer-stability-2026-12-19/`（本文件 + s09-hk01-red.txt + s09-hk01-green.txt + s09-targeted-tests.txt + s09-closeout.txt；S-01 证据保留不动）。

G0 永久 maintained · G1 进行中（六序按令推进）。
