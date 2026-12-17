# MAIN-REPO-EXTRACT-2026-12-17 总收口报告（E0–E6）

- **结论**：`completed`——主仓可独立件按 D-1～D-6 默认推荐全部抽离，目标拓扑 **3 独立仓 13 包 → 7 独立仓 19 包**（`host/packages` 19 个包级符号链接）达成；行为/API/事件/文案/DOM/样式零变化；不发布、不建远端、零新第三方依赖；未触碰 `protocol.v1.schema.json` / `protocol.v1.freeze.json` / `host-sdk.v1.freeze.json` 与 6 个 1.0 冻结包。
- **用户发令**：2026-12-17「能独立的都独立 设计好合理 做好计划准备开证」→「行！ 冲」（批准 D-1～D-6 默认推荐）→「请继续完成未完成的任务」/「继续」。

## 1. 目标拓扑（7 仓 19 包）

| 独立仓 | 包（版本） | commit / tag | 冻结面 | Petri 挂载 | pin / gate | 证据 |
| --- | --- | --- | --- | --- | --- | --- |
| `../petri-kernel` | 6 包（既有） | `2ef8a0a` | protocol schema / freeze | `host/packages/{kernel,kernel-adapters,kernel-cli,kernel-sdk-ts,shared-config,std}` | `kernel-repo.pin.json` + `gate:kernel-repo` | E0 基线 |
| `../petri-host-sdk` | 6 个 1.0 冻结包 + **`@petri/host-executors@0.1.0-preview.0`** | `827edd9`（远端已 push） | `hostSdkFreezeSha256 ff5829a7…`（6 包 freeze 未改） | `host/packages/host-*`（7） | `host-sdk-repo.pin.json`（7 包）+ `gate:kernel-repo` | `e4-host-executors/` |
| `../petri-runtime-kit` | 1 包（既有） | `9069521` | runtimeKitFreezeSha256 | `host/packages/runtime-kit` | `runtime-kit-repo.pin.json` + `gate:runtime-kit` | E0 基线 |
| `../petri-pack-kit` | `@petri/pack-sdk@0.1.0` | `d860f09` / `v0.1.0` | `4caf0c3f85e9…` | `host/packages/pack-sdk` | `pack-kit-repo.pin.json` + `gate:pack-kit` | `e1-pack-kit/` |
| `../petri-shell-kit` | `@petri/electron-backend@0.1.0` + `@petri/electron-security@0.1.0` | `fbfd979` / `v0.1.0` | `9575f096443a…` | `host/packages/electron-{backend,security}` | `shell-kit-repo.pin.json` + `gate:shell-kit` | `e2-shell-kit/` |
| `../petri-skill-kit` | `@petri/skill-sdk@0.1.0` | `ef52271` / `v0.1.0` | `961f933d06ed…` | `host/packages/skill-sdk` | `skill-kit-repo.pin.json` + `gate:skill-kit` | `e3-skill-kit/` |
| `../petri-copilot-ui` | `@petri/copilot-ui@0.1.0`（TS/TSX 源码包） | `8184f44` / `v0.1.0` | `8f9e498b904e…` | `host/packages/copilot-ui` | `copilot-ui-repo.pin.json` + `gate:copilot-ui` | `e5-copilot-ui/` |

- 新仓均为同级本地 Git 仓（无远端、不发布、本地 tag），`versions.json` `localOnly:true`、包 `private:true`、显式 `exports`（无通配）。
- 新仓 `npm run check` 全绿：pack-kit 11 tests + minimal-host e2e；shell-kit 15 tests + e2e；skill-kit 8 tests + e2e；host-executors 4 tests（host-sdk 全仓 38 tests）；copilot-ui `tsc --noEmit` strict + 8 tests。

## 2. Petri 接入面

- `host/packages` 19 个包级符号链接（kernel 6 + host-sdk 7 + runtime-kit 1 + pack-kit 1 + shell-kit 2 + skill-kit 1 + copilot-ui 1）；`test/kernel-repo-pin-gate.test.mjs` 按全部 `*-repo.pin.json` 声明包数动态对账。
- 7 条 pin gate（`gate:kernel-repo` / `gate:runtime-kit` / `gate:pack-kit` / `gate:shell-kit` / `gate:skill-kit` / `gate:copilot-ui` + 既有 `gate:kernel-repo` 三仓统一）全部并入 `prebuild` 与 `closeout`。
- `electron-builder.yml` extraResources：kernel / host-sdk（`host-*/**` 含 host-executors）/ runtime-kit / pack-kit / shell-kit / skill-kit 从各仓权威源复制；copilot-ui 源码经 Vite 打包进 `frontend/dist`（无需 extraResources）；`host/shared-packages` 仍复制 `shared-pack-assets` / `shared-telemetry`。
- 宿主 adapter 保留旧导出面与行为：E1 `host/shared-backend/pack-sdk.js` 等；E2 `src/main/*` / `src/ipc/_ipc-*` / `host/server/port-guard.js` / `host/shared-backend/ready-signal.js`；E3 `skill-kit-config.js` + 6 个薄 adapter；E4 `host/shared-backend/executors/executors-config.js` + 4 个薄 adapter（保留 `PETRI_R_HOME/PETRI_PY_HOME/PETRI_LOCAL_DATA_DIR/PY_POOL_SIZE/PY_RUN_TIMEOUT_MS`、rHome 兜底与 W7-03 精确名单）；E5 前端 3 消费点直引 `host/packages/copilot-ui/src/*`（旧 `host/shared-packages/shared-copilot/` 删除）。
- 留守主仓（非范围）：`host/server` 主体、`host/shared-backend` 其余领域服务、`shared-telemetry`、`shared-pack-assets` 消费面、`mobile-gateway`、`src/ipc/*` 契约、`frontend/src` 产品 UI。

## 3. 验证（E6 收口）

- 7 条 pin gate + `prebuild`（含 preload 检查）PASS；`npm run build:spa` 构建 PASS（Vite 产物落 `frontend/dist`）。
- `test:changed` 全绿（E4：Node 296 = 294 pass / 2 skipped + 前端 5 文件；E5：Node 358 pass + 前端 21 文件，另全量 466 文件通过；E3：Node 434；E2：Node 613 + 前端 198）。
- 前端 `npx tsc --noEmit` PASS；copilot 相关 9 文件 54 tests 全绿。
- `npm run closeout` 全绿（`e6-closeout.txt`）：全部阻塞门禁 PASS；报告级既有红 `quality:perf`（exit 2）/ `quality:ear`（exit 1）非阻塞如实登记。
- `docs:reconcile` + `docs:check`（262 registered documents）PASS；`ui:audit:check` PASS（UI-767 登记）；`hygiene:check` / `skills:check`（14 内置 Skill）/ `gate:tracked-consistency` PASS。

## 4. 阶段证据索引

- `e0-state-baseline.txt` / `e0-closeout-baseline.txt`：E0 基线。
- `e1-pack-kit/`、`e2-shell-kit/`、`e3-skill-kit/`、`e4-host-executors/`、`e5-copilot-ui/`：各阶段 `REPORT.md` + kit check + pin gate + Petri 定向测试 + test:changed。
- `e6-closeout.txt`：E6 closeout 门禁结论行摘要。

## 5. 未验证 / 边界（如实登记）

- **打包态未重建**：E1–E5 期间未执行 electron-builder 打包（`dist/mac-arm64/Petri.app` 为旧构建）；E6 仅做 `prebuild` + `build:spa` 与 `electron-builder.yml` extraResources 静态核对。打包态 smoke 留待后续发布前统一重建验证。
- 测试适配（如实登记，均为源码锚点/路径随迁而非行为放宽）：E2 `item98`/`m5a`/`w7-09`/`w8-17`/`m6-engineering-debt` 锚点改指 kit 真源或同步拆分现状；E3 `block199-config-drift`/`platform-branch-freeze`/`a2-console-wave1`；E4 `w7-03`/`platform-compat`/`platform-branch-freeze`/`kernel-repo-pin-gate.test.mjs`（链接总数动态对账）；E5 `closeout-cleanup-2026-12-15.test.mjs`（9 包→8 包，shared-copilot 已迁出）+ `knip-baseline.json` 3 个 types 键路径随迁 + `docs/ui-productization-audit.md` UI-767。
- 新仓 devDependencies：copilot-ui 仅 `typescript` + `@types/react`（dev-only）；Petri 依赖面零新增。
- 独立仓均无远端（host-sdk 既有远端已同步 push 新提交）；后续若需远端/发布按 owner 发令另行处理。

G0 永久 maintained · G1 进行中（六序按令推进）。
