# PKG-REBUILD-SMOKE-2026-12-17 收口报告

- **结论**：`completed`——MAIN-REPO-EXTRACT 后打包态统一重建（7 仓 19 包进包）与 packaged smoke 补齐验证闭环；真实产物 + 真实启动 + 双 packaged drill 全 PASS；Node ABI 已恢复；`test:changed` 与 `closeout` 全绿。
- **用户发令**：2026-12-17「查看交接文档 继续干活」（承接 `docs/project-workspace-handoff.md` §6 单一建议）。

## 1. P1 打包态重建

- 命令：`env -u NODE_OPTIONS npm run prebuild && npm run build:all && ./node_modules/.bin/electron-builder --mac --arm64 -c.electronDist="$HOME/Library/Caches/electron/5a625dfd.../electron-v44.7.0-darwin-arm64.zip"`（日志 `p1-build.txt`，`BUILD_EXIT=0`）。
- 如实登记：首次 `npm run build:mac-arm64` 卡在 electron-builder 下载校验（`electron-download` 临时目录 `SHASUMS256.txt` 0 字节、挂起 8m25s），kill 后改用本机缓存的官方 Electron 44.7.0 arm64 zip（`-c.electronDist=<zip>`）重建成功（日志 `p1-build-attempt1-stalled.txt`）；产物与资源校验均基于重建后的真实 `Petri.app`。未改任何配置/源码。
- 产物（新构建）：
  - `dist/mac-arm64/Petri.app`：Info.plist `0.0.7`、Mach-O `arm64`、`Resources/app.asar` 86,288,710B（22:53:46）。
  - `dist/Petri-0.0.7-arm64.dmg`：224,745,196B，sha512 `6Y+PV8DjnjFQGQLKDD61BoSw9MpsddObhXtZhHDJ1wM1Phh9j6qZS2gm61SCLZEMegRUoh9Zmu38DCvjOaFmng==`（旧构建 223,269,144B）。
  - `dist/latest-mac.yml`：version `0.0.7`、sha512/size 与 DMG 一致、releaseDate `2026-12-17T14:54:09.155Z`。
  - `Resources/g0-build-subject.json`：sourceCommit `5137764b5787a802fae1a4947a0493812927829c`（P0 提交 HEAD）、darwin / arm64 / 0.0.7、baseline `g0-fifth-wave-establishing-0.6`（旧构建 sourceCommit `0825f7c68...`）。

## 2. P2 packaged smoke（`scripts/pkg-rebuild-smoke.mjs`，报告 `p2-smoke.json`）

- `ok:true`，**68 步全过**：
  - **A 产物对账**：Info.plist 版本 / arm64 架构 / build-subject（darwin、arm64、0.0.7、sourceCommit=HEAD、baseline）。
  - **B DMG 对账**：`latest-mac.yml` version/sha512/size 与 DMG 一致；DMG 只读挂载内部 `Petri.app` Info.plist `0.0.7`。
  - **C Resources 内容**：`Resources/host/packages` **18 包**在场且 name/version 与真源一致——kernel 6（kernel 0.3.0 / kernel-adapters / kernel-cli / kernel-sdk-ts / shared-config / std）+ host-sdk 7（host-protocol / host-run-state / host-policy / host-tools / host-runtime / host-sdk / **host-executors 0.1.0-preview.0**）+ runtime-kit 0.1.1 + **pack-sdk 0.1.0** + **electron-backend / electron-security 0.1.0** + **skill-sdk 0.1.0**；`shared-packages/{shared-pack-assets,shared-telemetry}` + `frontend/dist` 在场；关键包 CHANGELOG 随包。
  - **D packaged runtime smoke**（`ELECTRON_RUN_AS_NODE=1`，`pkg1-packaged-runtime-smoke.cjs`）：kernel 0.3.0 加载、旧薄 binder、host-protocol client `runTaskStatus=completed` / `runTaskOutput=protocol-client-ok`。
  - **E 真实启动（启动/健康/核心链路）**：真实 `Petri.app` 离屏启动（`--no-sandbox` + `PETRI_DISABLE_SAFE_STORAGE=1` + 隔离 data/user-data）→ 日志抓端口 3001 → `/api/health`：`status:ok` / `db_ok:true` / `write_probe_ok:true` / `readiness:true` / `version:1.0.0`（host/server 包版本）/ dataDir 一致 / instanceId+pid → CDP 页面：`window.petri` preload 桥在场（32 keys）、title `Petri`、root 3 子节点、正文非空 → 核心 GET API：`/api/ai/settings`、`/api/app/onboarding-status`、`/api/ai/health` 均 200 → 干净退出。

## 3. P2 双 packaged drill 复验（重建后的真实 `Petri.app`）

- `scripts/runtime-hotswap-packaged-drill.mjs` → `ok:true`（`packaged-hotswap-drill.json`）：install_slots（0.0.7/0.0.8/0.0.9 槽）→ boot_slot_v1（3001，0.0.7）→ ipc_status_initial → switch_to_v2（0.0.8，旧 pid 退出）→ manual_rollback（快照恢复回 0.0.7）→ health_failure_auto_rollback（坏槽 0.0.9 隔离 + 自动回滚 0.0.7）→ detach_on_quit（壳退出 server 存活）→ attach_on_restart（同 server pid，attaching, no spawn）→ detached_server_cleanup（排水端点）。
  - 如实登记：首跑在 detach_boot 报 `port_not_logged`——根因=drill 的 P6 `baseEnv` 未带 `PETRI_DISABLE_SAFE_STORAGE=1`（无头环境 Keychain 阻塞主进程，与初始 `appEnv` 不一致）；修复=在 `baseEnv` 补同一无头开关（仅演练脚本环境开关，非产品行为变更），重跑 PASS。
- `scripts/runtime-self-evolve-packaged-drill.mjs` → `ok:true`（`packaged-self-evolve-drill.json` + `evolution-evidence/{0.0.8,0.0.9}.json`）：自产初始槽 0.0.7（1231 文件）→ boot_slot_v1 → control_plane_initial → self_evolve_dual_port_switch_v2（0.0.7:3001 → 0.0.8:62887 双端口零排队切换，build/migrations/probe/health/switch/observe 全 ok）→ ui_control_plane（设置页「关于」区渲染 `v0.0.8`）→ bad_candidate_isolated（坏候选 0.0.9 health_failed → 隔离 + 活动版本/端口/pid 不变）。

## 4. P3 ABI 恢复 + 回归

- `env -u NODE_OPTIONS npm rebuild better-sqlite3` → `REBUILD_EXIT=0`（`p3-rebuild-better-sqlite3.txt`）；Node 侧 `better-sqlite3` 加载 + `SELECT 1` 通过（`node-pty` Node ABI 亦正常）。
- `test:changed`：`changed=14 nodeTests=14 frontendTests=0 syntax=2`，Node **82 tests / 82 pass / 0 fail**，`docs:check` PASS（263 registered）（`p3-test-changed.txt`，`TEST_CHANGED_EXIT=0`）。

## 5. 改动面

- 新增：`scripts/pkg-rebuild-smoke.mjs`（P2 smoke）、`docs/pkg-rebuild-smoke-plan-2026-12-17.md`、`acceptance/pkg-rebuild-smoke-2026-12-17/**`。
- 修改：`scripts/runtime-hotswap-packaged-drill.mjs`（P6 baseEnv 补 `PETRI_DISABLE_SAFE_STORAGE: '1'`）、`test/impact-map.json`（`pkg-rebuild-smoke` 规则）、canonical 六件套。
- 零产品行为/API/文案/DOM/样式改动；零新依赖；不发布/不打 tag/不建远端/不操作云上；6 个 1.0 冻结包与 protocol v1 冻结 schema 未动；`dist/` 不入库（证据存 JSON/文本 + sha256/size）。

## 6. 边界与未验证

- 打包态产物（`dist/`）为本地重建产物，未做签名/公证（本机无有效签名身份，electron-builder 日志 `skipped macOS application code signing`），未上传 Release。
- 构建网络受限：electron-builder 默认下载通道挂起，重建经本地缓存官方 Electron zip（`-c.electronDist`）完成；后续 CI/发布环境按原通道另行验证。
- 未运行全量测试套件（按定向优先纪律）；`closeout` 报告级既有红 `quality:perf` / `quality:ear` 非阻塞如实登记。

G0 永久 maintained · G1 进行中（六序按令推进）。
