# RUNTIME-KIT-EXTRACT-2026-12-17 收口报告

- **工作包**：`RUNTIME-KIT-EXTRACT-2026-12-17`（BLOCK 形态 · K0–K5）
- **用户发令**：2026-12-17「立项 你大致知道我的需求了 尽可能的实现复用性」→「按照计划一次性搞定并验收通过」
- **结论**：`completed`（K0–K5 全部完成；引擎抽为独立可复用库 `@petri/runtime-kit@0.1.0`，Petri 为第一宿主）

## 交付物

| 项 | 内容 |
| --- | --- |
| 独立仓 | `../petri-runtime-kit`（与 petri-kernel/petri-host-sdk 完全同构：`packages/runtime-kit/` 工作区 + versions.json localOnly + verify:versions + gate:kit-boundary + LICENSE/CHANGELOG；commit `c02af07`，tag `v0.1.0`） |
| 引擎模块（10） | `runtime-slots` · `runtime-trust` · `runtime-snapshot` · `runtime-detach` · `runtime-slot-builder` · `runtime-feed` · `runtime-slot-controller` · `runtime-dual-port` · `runtime-self-evolve` · `runtime-backend-bridge` + `defaults.js` + `index.js` + `runtime-migration-lint.mjs`（src 13 文件） |
| 宿主契约 ADR（K1） | `docs/runtime-kit-host-contract-adr-2026-12-17.md`（storeRoot / layout / runner / verification / hooks 五组契约 + 留宿主边界） |
| Petri 接入（K3） | `host/runtime-kit` 符号链接 → `../petri-runtime-kit`；`runtime-kit-repo.pin.json`（commit + src 冻结面 sha256）；`scripts/runtime-kit-pin-gate.mjs` + `gate:runtime-kit`（并入 prebuild / closeout）；`src/main/runtime-kit-loader.js` + 10 个 2 行 shim（引擎零副本）；`runtime-hotswap-wiring.js` + `src/ipc/hotswap.js` 留宿主 adapter；`scripts/runtime-migration-lint.mjs` 薄 CLI wrapper；`electron-builder.yml` extraResources 复制 `../petri-runtime-kit` → `Resources/host/runtime-kit`；`test/impact-map.json` 规则 `runtime-kit-extract` |
| 复用验证（K4） | `examples/minimal-host/`（mock backend + e2e）：自定义 layout（`server/` + `web/dist/`）/ env 键（`KIT_SLOT_ROOT`/`KIT_PORT`/`KIT_TOKEN`）/ authHeader / probeMarker，跑通「构建两槽 → 双端口切换 → 坏候选隔离回滚」 |
| 边界扫描 | `test/kit-boundary.test.mjs`：引擎零 `electron`/零宿主 IPC/零宿主进程管理 require；除 `defaults.js` 外无 Petri 专属字面量 |

## 验证结果（2026-12-17）

| 验证 | 结果 | 证据 |
| --- | --- | --- |
| 独立仓 `npm run check`（10 套引擎单测 + 边界 3 + minimal-host e2e 4 步） | 54 tests PASS + 3 PASS + 4 steps PASS | `kit-check.txt` |
| Petri 侧 `test/runtime-*.test.mjs`（行为基线，经 shim 加载 kit） | 63/63 PASS（含 `test/runtime-kit-pin-gate.test.mjs` 4/4） | `petri-runtime-tests.txt` |
| `npm run gate:runtime-kit` | PASS（`@petri/runtime-kit@0.1.0` commit `c02af07` · src 冻结面 sha `125a2f19…` · `host/packages/runtime-kit` 符号链接指向一致） | `gate-runtime-kit.txt` |
| `npm run gate:kernel-repo`（统一三仓 pin + host/packages 13 包级链接布局） | PASS（kernel 6 包 / host-sdk 6 包 / runtime-kit 1 包） | `gate-kernel-repo.txt` |
| `npm run closeout`（31 项聚合门，含 `gate:runtime-kit`） | PASS（报告级 perf/ear 既有红非阻塞） | `closeout-summary.txt` |
| `docs:reconcile` / `docs:check` | 0 异常 / PASS（251 registered documents） | 命令输出 |

## 诚实边界 / 未验证范围

- **打包态未重跑**：本轮未重建 `dist/` 打包产物，`scripts/runtime-self-evolve-packaged-drill.mjs` 与 `runtime-hotswap-packaged-drill.mjs` 未在本轮执行；`electron-builder.yml` 的 `extraResources` 与 `runtime-kit-loader` 打包路径解析已按现有打包结构接入，需在下一次打包构建时验证。
- **非范围**：不抽 Electron 壳业务（窗口/菜单/业务 IPC/安全策略/插件）；不做跨技术栈适配；不发布 npm / 不建远端；不改 protocol v1 冻结 schema；不热替换壳二进制；不触碰 UI-763 观感（维持 `in_progress`）。
- **独立仓属本地单仓依赖**：`host/runtime-kit` 符号链接依赖同级 checkout `../petri-runtime-kit`（与 `../petri-kernel`、`../petri-host-sdk` 同构）；CI/镜像环境需按 `kernel-repo` 先例供给（`.provisioned-from-mirror.json`）。
- `G0 永久 maintained · G1 进行中（六序按令推进）`。
