# TRI-REPO-RESIDUAL：三独立仓残余收尾规划（2026-12-17）

- **工作包**：`TRI-REPO-RESIDUAL-2026-12-17`（BLOCK 形态 · 跨三仓单工作包 · 一次性收口）
- **用户发令**：2026-12-17「三仓剩下的事情 规划一下 再下一个工作包中直接整完」→ 2026-12-17「行 TRI-REPO-RESIDUAL-2026-12-17 R0-R5 一次性搞定」（D-K1/D-K2/D-K3/D-B8 默认推荐全批）
- **状态**：`completed`（R0–R5 全部完成；2026-12-17 收口）
- **truthDomain**：`tri-repo-residual`
- **前置已完成**：`KERNEL-REPO-EXTRACT-2026-12-15`、`RUNTIME-KIT-EXTRACT-2026-12-17`、`HOST-SDK-H5`（1.0 冻结）、内核优化复核 B0–B9（残余项见 §2）
- **配套参考**：`docs/host-remaining-design-map-2026-12-17.md`（主仓未抽层设计模式，只读梳理，不在本包实施范围）
- **非目标**：不发布 npm / 不新建远端（host-sdk 保持阿里云 origin 备份并 push；kernel / runtime-kit 保持无远端）；不改 `protocol.v1.schema.json`、`protocol.v1.freeze.json`、`host-sdk.v1.freeze.json`；不启动 PROTO-2 / host-sdk 2.0；零新依赖；不触碰主仓壳/服务/前端业务（K2 迁移落点除外）；不触碰 UI-763 观感、不代签

## 1. 目标

把三个独立仓当前可做的残余一次性收尾并关闭（不再挂账），补齐 RUNTIME-KIT-EXTRACT 遗留的打包态验证，三仓保持行为基线不变（除 D-K1 的公开导出收敛与版本 bump）：

1. **文档/路径真实**：三仓文档与旧路径清账。
2. **通用度收口**：kernel 不再含领域专属校验与硬编码宿主 env 键名（保持默认兼容）。
3. **导出面治理**：`"./*"` 通配子路径收敛为显式清单。
4. **复核残余关闭**：静默 catch 基线下降、protocol-server 状态核抽离或关闭、scan-utils 决策关闭。
5. **打包态验证**：runtime-kit `extraResources` 与打包态 loader/演练实测通过（或如实登记不可用）。
6. **接入闭合**：pin / 门禁 / closeout / 证据 / canonical 回写。

## 2. 现状基线（2026-12-17 现读）

| 仓 | 当前 HEAD | 版本/标签 | 现读基线 | 残余项 |
| --- | --- | --- | --- | --- |
| `../petri-kernel` | `c6544d4`（main，无远端） | kernel / kernel-adapters / kernel-cli / std / shared-config `0.2.0`；kernel-sdk `1.0.0-preview.2` | `npm run check` 绿：47 tests + verify:versions + gate:kernel-boundaries + gate:silent-catch | ① 旧路径 `core/packages|core/petri-server|core/shared-backend` 51 处；② `exports` 含 `"./*"` 4 包（kernel / kernel-adapters / shared-config / std）；③ 领域专属 `kernel/policy/upload-domain-validation.js`（被 `kernel-adapters/tools/tools-executor.js` 直接 require）；④ kernel 2 文件 5 处 `PETRI_*` env 键（`tool-retry-policy.js` / `stream-stall-watchdog.js`，另 `shared-config` 15 处 envKeys 为 Petri 默认预设）；⑤ 优化复核残余：B6 静默 catch 热点未逐一处理（基线 46 文件 / 136 处）、B8 `kernel-cli/protocol-server.mjs` 有状态核心仍留入口（1078 行）、B9 `scripts/lib/scan-utils.mjs` 未抽 |
| `../petri-host-sdk` | `44c19c2`（main = origin/main；origin=aliyun 私有裸仓备份） | host 6 包 `1.0.0`（tag `v1.0.0`）+ vendor 快照（sourceCommit `5a0bd9d`，115 文件） | `npm run check` 绿：34 tests + verify:versions + verify:dts-parity + gate:host-sdk-boundary + gate:silent-catch | ① 旧路径 11 处；② `silent-catch-baseline.json` 12 文件 / 57 处热点未处理（web-host/server 11、workspace-pack 8、host-runtime 7、node-transport 7 等）；③ vendor 快照内容与 kernel HEAD 无漂移（`git diff` vendored 路径 0），但 `sourceCommit` 未刷新且 kernel 本次改动将命中快照路径需 `vendor:sync`；④ 发布 / PROTO-2 / 2.0 属外置，不在本包 |
| `../petri-runtime-kit` | `9069521`（main，tag `v0.1.1`，无远端） | `@petri/runtime-kit` `0.1.1` | `npm run check` 绿：54 tests + kit-boundary 3 + minimal-host e2e 4 步 | ① **打包态未重建重跑**（RUNTIME-KIT-EXTRACT 登记的唯一未验证范围：`electron-builder` extraResources + `runtime-kit-loader` 打包路径 + 打包态 drill）；② 无其他代码残余；不建远端属设计 |

## 3. 工作包拆分（R0–R5，单包串行）

| 阶段 | 交付 | 验收 |
| --- | --- | --- |
| **R0 启动登记** | 发令后：DOC-REGISTRY `planned→active`、AUDIT-LOG 启动登记、冻结三仓基线（`npm run check` 输出存档） | `docs:check` 绿；基线证据落盘 |
| **R1 petri-kernel** | **K1 文档清账**：包 README/CHANGELOG、`docs/`、根 README/AGENTS 旧路径更新（历史迁移记录 `MIGRATION.md` 保留历史标注白名单）。**K2 通用度**：D-K1 域校验迁出（见 §4）+ D-K2 env 键可注入（默认保持 `PETRI_*` 兼容）+ D-K3 显式 `exports` 清单与引用迁移（三仓 145+59+14 处深引用先盘点后迁移，去 `"./*"`）；D-K4 TS tsc skip 留因核对。**K3 复核残余关闭**：B6 热点静默 catch 加最小留痕并下调 `silent-catch-baseline.json`；B8 状态容器抽入 `kernel-cli/lib/`（行为不变，回退预案=关闭登记）；B9 `scripts/lib/scan-utils.mjs` 抽或关闭；`docs/optimization-review-2026-12-16.md` 追加 §7.7 残余关闭表。**K4 版本/文档**：按 D-K1 bump 受影响包版本 + CHANGELOG + README | 仓内 `npm run check` 全绿（含新增测试）；旧路径 grep 0 命中（白名单除外）；`exports` 无 `"./*"`；冻结面 SHA 不变；`git status` 干净 |
| **R2 petri-host-sdk** | **H1 快照同步**：`npm run vendor:sync` 刷新 `packages/vendor.lock.json`、`versions.json.vendor.sourceCommit` 与 vendoredPackages → check → commit → `git push origin main`。**H2 文档清账**：旧路径 11 处。**H3 静默 catch**：热点分级留痕 + 基线下调。**H4 一致性**：VENDORING/AGENTS/README/CHANGELOG 同步；host 6 包版本与冻结面保持 1.0.0 / SHA 不变 | 仓内 `npm run check` 全绿；`verify:versions` 快照哈希通过；`origin/main == HEAD`；无未推送 |
| **R3 petri-runtime-kit + 打包态验证** | **T1 打包态**：Petri 侧重建本机可用架构安装包 → 校验 `Resources/host/packages/runtime-kit` 就位与 `runtime-kit-loader` 路径解析 → 跑 `scripts/runtime-hotswap-packaged-drill.mjs` 与 `scripts/runtime-self-evolve-packaged-drill.mjs` → 证据落 `acceptance/tri-repo-residual-2026-12-17/`（若本机打包环境不可用，如实登记不宣称）。**T2 仓内一致性**：AGENTS/README/CHANGELOG/tag 核对（预计零代码变更；若有变更则 check + 新 tag + pin） | 打包态演练 PASS（或如实登记不可用）；仓内 `npm run check` 全绿（54 + 3 + 4 步） |
| **R4 接入与门禁** | 更新三 pin（`kernel-repo.pin.json` / `host-sdk-repo.pin.json` / `runtime-kit-repo.pin.json` 如变）；跑 `gate:kernel-repo` / `gate:runtime-kit` / `gate:kernel-boundaries`；Petri 定向测试（`test:changed` + runtime/kernel/host-sdk 相关）；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `skills:check`；`npm run closeout` | 全部门禁绿；证据落盘；冻结 SHA 与 pin 对账一致 |
| **R5 收口** | registry 翻 completed、README/AUDIT-LOG/roadmap/handoff 回写；按 SHA 精确 push；收口笔录（含「G0 永久 maintained · G1 进行中（六序按令推进）」） | closeout 全绿 + docs:check 绿 + 证据齐备 |

## 4. 裁决点（默认按推荐执行；owner 可一次改批）

| 编号 | 事项 | 推荐 | 备选 |
| --- | --- | --- | --- |
| D-K1 | `upload-domain-validation.js`（领域专属）归属 | **迁出 kernel**：实现移到 Petri `host/server/helpers/approval/upload-domain-validation.js`；`createToolsExecutorModule` 增 `host.validateDomainUploads` 注入（未注入时 no-op 返回 `{ findings: [] }`）；`kernel/policy/index.js` 移除该导出；Petri 侧 binder 注入；同步 kernel/Petri 测试（block131 / agent-kernel-sdk-s4）与 host-sdk 快照；`kernel`/`kernel-adapters` `0.2.0 → 0.3.0` | 保留 kernel 并在 README 标注「领域专属限度」，本项关闭登记（不改版本） |
| D-K2 | kernel 内 `PETRI_*` env 键 | **可注入**：`tool-retry-policy` / `stream-stall-watchdog` 增加 env key 选项/映射，默认仍读 `PETRI_*`（Petri 行为零变化）；`shared-config` 中 `PETRI_*` envKeys 文档标注为「Petri 宿主默认预设」 | 不改名，仅在 README/边界说明登记为已知默认预设 |
| D-K3 | `exports` `"./*"` 过渡态 | **收敛为显式清单**：按三仓实际深引用 + 包内文件生成显式映射并迁移引用，移除 `"./*"`；新增门禁校验「引用路径 ⊆ 声明清单」 | 保留 `"./*"` 仅加弃用注释（本项挂账） |
| D-B8 | `kernel-cli/protocol-server.mjs` 有状态核心 | **抽状态容器/SSE 广播/tool 回调桥到 `kernel-cli/lib/`**（入口协议行为与 CLI 参数不变，回退预案=关闭登记） | 维持单文件并在复核记录写明理由关闭 |

## 5. 非范围（exclusions）

- 不发布 npm、不新建远端仓、不把 kernel / runtime-kit 推远端（host-sdk 仅按既有约定 push 其 aliyun origin 备份）。
- 不改 protocol v1 schema / 两份 freeze 文件 / host-sdk 1.0 冻结导出清单。
- 不启动 PROTO-2、host-sdk 2.0、SEC-1、云上资源操作（保持 quote_first / hold / wait_feedback）。
- 不重构主仓未抽层（见 `docs/host-remaining-design-map-2026-12-17.md`，后续另包发令）。
- 零新增第三方依赖；不触碰 UI-763 观感（维持 `in_progress` 不代签）与其它 WIP。

## 6. 风险与对策

| 风险 | 对策 |
| --- | --- |
| `exports` 收敛 / 域校验迁出破坏 Petri 深引用或公共导出 | 先全量盘点引用（三仓 + Petri）→ 迁移引用 → 加门禁 → `test:changed` + 定向测试；kernel/host-sdk 双仓 check 回归；失败即回退该项并转关闭登记 |
| kernel 改动命中 host-sdk 快照导致 `verify:versions` FAIL | 命中快照路径后必须 `npm run vendor:sync` → host-sdk `npm run check` → commit/push → 更新 Petri `host-sdk-repo.pin.json` |
| 版本 bump / pin 漂移 | 只 bump 受影响包；`gate:kernel-repo` / `gate:runtime-kit` 机械校验三仓 HEAD/干净/版本/冻结 SHA |
| 打包态演练受本机环境限制 | 如实登记未验证范围，不伪造；已在 R3 给出可执行自动化步骤 |
| 静默 catch 改动静默语义 | 只加留痕不改控制流/不改变错误传播，基线只减不增；行为基线测试先行 |

## 7. 验收门禁

- 三仓 `npm run check` 全绿（kernel ≥47 tests 含新增；host-sdk ≥34；runtime-kit 54 + 3 + e2e 4 步）；三仓工作区干净；pin 与 HEAD 对齐。
- Petri：`gate:kernel-repo`、`gate:runtime-kit`、`gate:kernel-boundaries` PASS；`test:changed` 全绿；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `skills:check` PASS；`npm run closeout` 全绿（报告级既有红如实标注）。
- 打包态演练 PASS 或如实登记不可用。
- 证据：`acceptance/tri-repo-residual-2026-12-17/REPORT.md` + 三仓 check 输出 + 门禁输出 + closeout 摘要。

## 8. 完成语义

R0–R5 全部绿、证据齐备、canonical 回写完成后才可标 `completed`；任一门红或未验证即保持 active 并在报告中如实声明。G0 永久 maintained · G1 进行中（六序按令推进）。

## 9. 进度记录

- 2026-12-17：**planned 落档**（用户发令「三仓剩下的事情 规划一下 再下一个工作包中直接整完」）——现读三仓基线（kernel 47 / host-sdk 34 / runtime-kit 54+3+4 步全绿）；登记残余清单、R0–R5 阶段、4 个默认推荐裁决点（D-K1/D-K2/D-K3/D-B8）；未开工，待 owner 发令。配套主仓设计模式梳理：`docs/host-remaining-design-map-2026-12-17.md`。
- 2026-12-17：**R0–R5 完成（一次性收口）**——用户发令「行 TRI-REPO-RESIDUAL-2026-12-17 R0-R5 一次性搞定」，裁决 D-K1/D-K2/D-K3/D-B8 默认推荐全批。**R0**：DOC-REGISTRY `planned→active→completed`、AUDIT-LOG、roadmap/handoff；三仓 check 基线冻结落 `acceptance/tri-repo-residual-2026-12-17/`。**R1 petri-kernel（commit `2ef8a0a`，tag `kernel@0.3.0`/`kernel-adapters@0.3.0`）**：K1 旧路径清账（packages/docs 0 命中，历史 `MIGRATION.md`/`optimization-review` 保留历史标注白名单）；K2 D-K1 `upload-domain-validation.js` 迁出 kernel（Petri `host/server/helpers/approval/upload-domain-validation.js` + `tools-executor` 注入 `host.validateDomainUploads`，未注入 no-op；kernel 公开导出移除）+ D-K2 env 键可注入（`tool-retry-policy` `DEFAULT_RETRY_MAX_ENV_KEY` / `stream-stall-watchdog` `DEFAULT_ENV_KEYS` + options，默认 `PETRI_*` 行为零变化；新增 `test/kernel/kernel-env-injection.test.mjs` 4 tests）+ D-K3 显式 `exports` 清单（kernel 82 / kernel-adapters 49 / shared-config 3 / std 7 条，去 `"./*"`；新增 `verify:exports` 门禁，5 包 / 80 条跨包引用已声明）+ D-K4 TS tsc skip 留因；K3 B6 静默 catch 热点留痕（31 文件/61 处，基线 34/79→31/61）+ B8 SSE/事件日志抽离 `kernel-cli/lib/protocol-events.mjs`（protocol-server 1078→995 行；有状态 HA 租约状态机保留入口关闭登记）+ B9 `scripts/lib/scan-utils.mjs` 抽离并接入 2 门禁；K4 `kernel`/`kernel-adapters` `0.2.0→0.3.0` + CHANGELOG/README/AGENTS/VERSIONING；仓内 `npm run check` 绿（51 tests + verify:versions + verify:exports + boundary gates + silent-catch）。**R2 petri-host-sdk（commit `cd1e645`，已 push origin main）**：`vendor:sync` 同步 kernel `2ef8a0a`（115 文件 + vendor.lock/versions.sourceCommit）；H2 旧路径清账（`host-sdk.v1.freeze.json` 冻结文件白名单未改）；H3 web-host 示例静默 catch 留痕（10 文件/44 处，基线 12/57→10/44）；H4 文档/CHANGELOG；`npm run check` 绿（34 tests + 4 gates）；host 6 包 1.0.0 冻结面/SHA 不变。**R3 petri-runtime-kit + 打包态**：仓内 `npm run check` 绿（54 tests + 边界 3 + e2e 4 步）无代码变更；Petri 重建 mac-arm64 安装包（`-c.electronDist=node_modules/electron/dist` 绕开本地无外网下载；产物 `Petri-0.0.7-arm64.dmg`）→ `Resources/host/packages/runtime-kit` 0.1.1 就位、kernel 0.3.0；`runtime-hotswap-packaged-drill.mjs` PASS（补 `PETRI_DISABLE_SAFE_STORAGE=1` 无头开关，脚本已同步）+ `runtime-self-evolve-packaged-drill.mjs` PASS（双端口切换/坏候选隔离回滚）；证据 `packaged-hotswap-drill.json` / `packaged-self-evolve-drill.json`。**R4**：pin 更新（kernel `2ef8a0a` 0.3.0 / host-sdk `cd1e645` / runtime-kit `9069521`）+ `gate:kernel-repo` / `gate:runtime-kit` / `gate:kernel-boundaries` PASS；`test:changed` 307 tests pass（impact-map 新增 `tri-repo-residual` 规则）；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `skills:check` PASS；`npm run closeout` 全绿（见 `acceptance/tri-repo-residual-2026-12-17/closeout-summary.txt`）。**R5**：canonical 回写 + 收口证据 `acceptance/tri-repo-residual-2026-12-17/REPORT.md`。未验证/诚实边界：本地 electron-builder 默认下载通道 TLS 失败（环境网络），以 `-c.electronDist=node_modules/electron/dist` 本地 Electron 完成重建验证；host-sdk push 已成功；kernel/runtime-kit 仍无远端（设计）。G0 永久 maintained · G1 进行中（六序按令推进）。
