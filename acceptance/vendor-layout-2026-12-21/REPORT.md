# VENDOR-LAYOUT-2026-12-21 收口报告（外部 SDK 挂载点 host/packages → vendor/）

- 触发：owner 2026-12-21 裁决「后面是独立运行的包 暂时先按照 vendor处理 至于里面的7个包的真实依赖情况 以后会逐个核对 再拆解」
- 性质：结构迁移（轻量包）· 零新依赖 · 保留单源符号链接挂载（零副本）
- 改动：
  1. `host/packages/` → 根 `vendor/`（扁平，去掉 packages 层；19 个包级符号链接深度 `../../../`→`../../`）；删除 `host/`；新增 `vendor/README.md`（原 host/README 归位改写）+ `vendor/VENDORED.lock.json`（7 仓 provenance：pin/repo/commit/packages/19 包；note 记「待逐个核对真实依赖后拆解」）。
  2. 7 个 `*-repo.pin.json` 的 `packagesDir` → `vendor`。
  3. 代码/配置/测试/CI/打包引用同步（`host/packages` 字面量 + `'host','packages'` 分段 + `'host'` 目录锚）：src（core-utils/diagnostic-redaction/runtime-kit-loader/ipc/main）、server、libs、frontend、scripts、test、`.github/actions/provision-kernel-packages/action.yml`、`electron-builder.yml`（`to: vendor`）、`build/afterPack.js`、`scripts/kernel-repo-pin-gate.mjs`（允许 vendor 根 README/VENDORED.lock 元数据文件）、`checkjs-ratchet`（排除面 host→vendor）、`silent-catch/console/arch-bridge/verify-schema/...` 扫描根。
  4. `petri-runtime-kit` 独立仓：`defaults.js` 布局 `vendor`（protocolFile/packagesDir/sourceRoots/excludedRelPrefixes）+ tests 同步 → commit `ae7a5fc`、versions.json freeze sha `382c3714…`；`runtime-kit-repo.pin.json` commit/sha 更新；镜像 `packages-ae7a5fc….tar.gz` 上传阿里云（sha256 563fd0d8… 对账一致）。
  5. 历史 acceptance 证据不改写（沿用 SERVER-PROMOTE 先例）；相关历史测试断言改活跃台+归档台合查 / 双路径兼容。
  6. 存量测试对齐：perf coreSha 重锚 `643af9259ba43c78`、flow-env 基线补 ui-767:28 存量、c53 快照重算、UI 分诊债 0 断言、U 材料 ruled、knip 247 事实等。
- HK-01：`test/vendor-layout.test.mjs` 4/4（红 3 fail → 绿 4/4）。
- 验证：closeout 全链（见 closeout.txt.gz）；`gate:kernel-repo` / `gate:runtime-kit` / `gate:copilot-ui` / `gate:repo-isolation` / `gate:tracked-consistency` / `gate:checkjs` / `gate:code-size` 全 PASS；runtime-kit 独立仓 check 54/54 + e2e PASS。
- 证据：`acceptance/vendor-layout-2026-12-21/`。

G0 永久 maintained · G1 进行中（六序按令推进）。
