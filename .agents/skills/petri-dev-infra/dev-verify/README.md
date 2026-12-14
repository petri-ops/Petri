# dev-verify — 实机校验公共底座（petri-dev-infra 随包资产）

四个原语（`lib.cjs`）：`pollTargets({port})` 轮询 CDP `/json`（默认 9222，`PETRI_DEBUG_PORT` 覆盖）· `filterPageTargets`+`selectPageTarget` 主窗探测（按项目树+右栏判真主窗）· `evalJs`/`screenshotPng` 带超时的求值与取证 · `createRun({name,evidenceDir})` 断言记录 + `<id>-live.json` 落盘。

## 硬规则：UI 面断言一律轮询到目标态

`onReady`/异步 state 的可见值要等下一个 React commit 才落地，点击后单次 `textContent` 会读到占位「—」。写法：`poll()` 到目标值再断言，超时才判失败；不得把「读到过一次」当证据，也不得延时盲等。

## 新增校验 flow

拷贝 `flows/_template.cjs` 为 `flows/<id>.cjs`，导出 `{ id, description, evidenceDir, async run({ assert }) }`；运行 `npm run verify -- <id>`，清单 `npm run verify -- --list`。

## 硬规则：测试窗口不得出现在屏幕上（**无可见窗口纪律 canonical** · 用户裁决 2026-10-17；2026-10-23 复发）

- **Agent 的 flow / live 脚本一律不得设置 `PETRI_TEST_ONSCREEN`**（含直接 `spawn` Electron 时写进 env）。测试实例默认 `show:false` 离屏渲染（`backgroundThrottling:false` 保证 rAF 与 CDP 照常）。
- 人要看测试过程只能手动跑 `bash scripts/start-test-instance.sh --onscreen`（唯一合法入口）；UI 腿用 `bash scripts/start-test-instance.sh`（CDP 9223、离屏），探针跑完立即 `kill`。
- 隐藏窗下 `Page.captureScreenshot` 可能等不到合成帧——截图必须有界超时，失败如实记 `screenshot_unavailable`，**不得靠开窗换证据**；DOM/`elementFromPoint` 断言优先。
- 机械门禁：`test/live-window-policy.test.mjs`（扫 `scripts/` 与 `dev-verify/flows/`，命中 `PETRI_TEST_ONSCREEN` 即红）。

纪律：本底座只连接既有 dev 栈，不启动/重启 Electron（后端代码变更后必须重启 dev Electron）；CDP 客户端按仓库根懒解析宿主脚本（单源复用，不建第二套连接层）；跨仓库复用见 `../PORTING.md`。
