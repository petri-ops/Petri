# PKG-REBUILD-SMOKE：MAIN-REPO-EXTRACT 后打包态重建与 packaged smoke（2026-12-17）

- **工作包**：`PKG-REBUILD-SMOKE-2026-12-17`（BLOCK 形态 · 阶段串行）
- **用户发令**：2026-12-17「查看交接文档 继续干活」（承接 `docs/project-workspace-handoff.md` §6 单一建议）
- **状态**：`completed`（P0–P4 全部完成；证据 `acceptance/pkg-rebuild-smoke-2026-12-17/`：REPORT.md、p1-build.txt、p2-smoke.json、packaged-hotswap-drill.json、packaged-self-evolve-drill.json、p3-rebuild-better-sqlite3.txt、p3-test-changed.txt）
- **truthDomain**：`pkg-rebuild-smoke`
- **前置已完成**：`MAIN-REPO-EXTRACT-2026-12-17`（7 独立仓 19 包；打包态未重建如实登记）、`TRI-REPO-RESIDUAL-2026-12-17`（R3 打包态重建 + 双 packaged drill PASS，基于旧构建）
- **依据**：`docs/project-workspace-handoff.md` §5 未验证 + §6 单一建议；`docs/main-repo-extract-plan-2026-12-17.md`；`acceptance/main-repo-extract-2026-12-17/REPORT.md` §5
- **非目标**：不发布 / 不打 tag / 不上传 Release / 不建远端；不改行为/API/事件/文案/DOM/样式；零新第三方依赖；不代签观感；不操作云上；不动 6 个 1.0 冻结包与 `protocol.v1.schema.json` / `protocol.v1.freeze.json` / `host-sdk.v1.freeze.json`

## 1. 目标

MAIN-REPO-EXTRACT 收口时打包态未重建（`dist/mac-arm64/Petri.app` 为旧构建，7 仓 19 包拓扑未经 electron-builder 实际打包验证）。本包补齐打包态验证闭环：

1. **重建**：`npm run build:mac-arm64`（prebuild 含 6 条 pin gate + preload 检查 → build:spa → electron-builder --mac --arm64）产出 `dist/mac-arm64/Petri.app` + `dist/Petri-0.0.7-arm64.dmg` + `dist/latest-mac.yml`。
2. **产物对账**：Info.plist 版本 0.0.7 / arm64 架构（Mach-O）/ `g0-build-subject.json`（platform darwin、architecture arm64、packageVersion 0.0.7、sourceCommit=HEAD）/ DMG sha512+size 与 `latest-mac.yml` 一致。
3. **打包内容对账**：`Resources/host/packages` 18 包在场且 package.json name/version 与真源一致（kernel 6 + host-sdk 7 含 `host-executors` + `runtime-kit` 1 + `pack-sdk` 1 + `electron-backend`/`electron-security` 2 + `skill-sdk` 1）+ `shared-packages` 2 目录；`copilot-ui` 源码经 Vite 打包进 `frontend/dist`（不进 Resources）。
4. **packaged runtime smoke**：`ELECTRON_RUN_AS_NODE=1` 加载 Resources 内 kernel/adapters/host-protocol client smoke + 新包 `require` 可用（pack-sdk / electron-backend / electron-security / skill-sdk / runtime-kit / host-executors）。
5. **真实启动 smoke（启动/健康/核心链路）**：真实 `Petri.app` 离屏启动（`--no-sandbox` / `PETRI_DISABLE_SAFE_STORAGE=1` / 隔离 user-data 与 data dir）→ 日志抓端口 → `GET /api/health`（`status:ok` / `db_ok:true` / `version:0.0.7`）→ CDP 页面加载（`window.petri` preload 桥在场 + 页面渲染非空）→ 核心 API（`/api/projects` 等）响应 → 干净退出。
6. **打包态热更新/自进化链路复验**：重建后重跑 `scripts/runtime-hotswap-packaged-drill.mjs` 与 `scripts/runtime-self-evolve-packaged-drill.mjs`（TRI-REPO-RESIDUAL 时基于旧构建，重建后需复验）。
7. **ABI 恢复 + 回归**：`npm rebuild better-sqlite3` 恢复 Node ABI → 定向测试 + closeout 全绿。
8. **收口**：证据 `acceptance/pkg-rebuild-smoke-2026-12-17/`；六件套回写；commit + push。

## 2. 阶段拆分（P0–P4）

| 阶段 | 交付 | 验收 |
| --- | --- | --- |
| P0 启动登记 | plan + DOC-REGISTRY active + README + AUDIT-LOG + roadmap + handoff + 基线快照 `acceptance/pkg-rebuild-smoke-2026-12-17/` | `docs:check` 绿；基线证据落盘 |
| P1 打包态重建 | `env -u NODE_OPTIONS npm run build:mac-arm64`；产物与 build-subject 快照 | build PASS；新产物落 `dist/`（时间戳/大小/sha256） |
| P2 packaged smoke | 新 `scripts/pkg-rebuild-smoke.mjs`（产物/内容/runtime/启动健康核心链路）+ 双 packaged drill 复跑 | smoke 全断言 PASS；双 drill PASS（证据 JSON） |
| P3 ABI 恢复 + 回归 | `npm rebuild better-sqlite3`；Node ABI 验证（better-sqlite3 可加载）；定向测试 `test:changed` | Node ABI 恢复；`test:changed` 绿 |
| P4 收口 | `closeout`；证据归档；六件套回写；commit + push | closeout 全绿（报告级既有红 quality:perf / quality:ear 如实登记） |

## 3. 风险与边界

- electron-builder 会把 `better-sqlite3` 重编为 Electron ABI → 重建后、跑任何 Node 测试前必须先 `npm rebuild better-sqlite3` 恢复 Node ABI。
- 构建/演练需 `env -u NODE_OPTIONS` + Node 24 PATH（`/opt/homebrew/opt/node@24/bin`）。
- 无头环境启动打包 app 需 `--no-sandbox` + `PETRI_DISABLE_SAFE_STORAGE=1`（macOS Keychain 弹窗阻塞主进程）。
- 打包产物 `dist/` 不入库（gitignore）；证据只存 JSON/文本摘要 + 产物 sha256/size。
- 不发布、不打 tag、不上传 Release；不新建独立仓。

G0 永久 maintained · G1 进行中（六序按令推进）。
