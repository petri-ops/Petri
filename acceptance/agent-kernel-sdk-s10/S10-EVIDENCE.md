# KERNEL-SDK-S10 完整安装包重打（G-07）+ packaged 布局实测 + 版本治理 — 收口证据

- 日期：2026-12-15；基线（版本治理前置提交）`5104fa3ff`；用户明确：可以打安装包、做好版本控制，但不需要发布。
- 范围：macOS arm64 完整安装包重打（electron-builder DMG，`--publish never`）；真实 `Resources/core/packages/...` 加载实测；kernel 生态包 semver/CHANGELOG 治理；对外独立仓/npm 发布不执行。
- 证据：本文件 + `KERNEL-SDK-S10.json`（Golden **5/5**）+ `test/agent-kernel-sdk-s10.test.mjs`（HK-01 **5/5**）。

## 1. 安装包重打（G-07）

- 构建命令：`npm run prebuild && npm run build:all && ./node_modules/.bin/electron-builder --mac --arm64 --publish never`。
- 产物：`dist/Petri-0.0.7-arm64.dmg`（**220,974,162 bytes / 约 210.7 MiB**），SHA-256 `277493ea2ce52899816cbb93932047c9e02df25ddeaac2051e0ca8e0b7611021`；blockmap 同步产出。
- `dist/mac-arm64/Petri.app/Contents/Resources/g0-build-subject.json`：`sourceCommit=5104fa3ff...`、`platform=darwin`、`architecture=arm64`、`packageVersion=0.0.7`；`Info.plist` CFBundleShortVersionString=0.0.7。
- 签名/公证：本机无证书与 Apple 凭据，electron-builder 跳过签名、afterSign 跳过 notarization（未签名本地包，不伪造签名证据）。
- 构建过程仅本地产物；未执行 GitHub Releases / npm publish / 独立仓推送。x64 DMG 交叉构建因 Electron x64 下载超时（`connect ETIMEDOUT`）未产出；Windows NSIS 未在 macOS 本机构建（跨平台出包留 CI/Windows）。

## 2. Packaged 布局实测（真实产物）

- 使用打包后的 Electron 运行时（`ELECTRON_RUN_AS_NODE=1` 调 `Petri.app/Contents/MacOS/Petri`）加载 `Contents/Resources/core/...`：
  - `core/packages/kernel`（81 文件，`@petri/kernel` 0.2.0）：`describeKernel` name/contract v1/ports 7；`runAgentTask` → `completed / packaged-ok`；`SDK_VERSION=1.0.0-preview.2`。
  - `core/packages/kernel-adapters`（40 文件，`@petri/kernel-adapters` 0.2.0）：index 可加载（providers/storage/loopPersistence/policyStore/toolRouter/lib）。
  - `core/packages/kernel-cli`（4 文件，0.2.0）、`core/packages/kernel-sdk-ts`（3 文件，1.0.0-preview.2）、`std`、`shared-config` 均在 `Resources/core/packages/`。
  - 宿主旧路径薄 binder（`petri-server/helpers/tools-executor/active-job.js`、`observability/funnel-log.js`）在真实资源树可 require 且动作可用。
  - 四个包级 `CHANGELOG.md` 均随 `extraResources` 进入包内。
- 模拟 packaged 布局：`scripts/kernel-packaged-layout-check.mjs` → 83 文件、`completed / packaged-ok`（S5 兼容）。
- 真实校验脚本：`node scripts/kernel-packaged-real-check.mjs --json` → `ok:true`。

## 3. 版本控制（不引入依赖）

- 包级 semver + 元数据：`@petri/kernel` **0.2.0**、`@petri/kernel-adapters` **0.2.0**、`@petri/kernel-cli` **0.2.0**、`@petri/kernel-sdk` **1.0.0-preview.2**；均 `private:true`、`license:MIT`、`author:Petri`、无 `publishConfig`。
- `kernel-version.js` 从 `package.json` 读取 `KERNEL_VERSION`（单一真源）；`sdk/compat.js` `SDK_VERSION` 与 `kernel-sdk-ts/package.json` 同步；`kernel/README.md` 同步 SDK 版本。
- 四个包新增 `CHANGELOG.md`（Keep a Changelog / Semantic Versioning，含当前版本条目与历史 0.1.0/preview.1）；根 `CHANGELOG.md` 补 0.0.7 候选条目。
- 对外发布边界：包保持 `private:true`；根 package scripts 无 `npm publish`/`gh release`；electron-builder 显式 `--publish never`；未执行任何对外发布。

## 4. 验证结果

- HK-01 `test/agent-kernel-sdk-s10.test.mjs` **5/5**（semver/private/运行时版本单源、包级 CHANGELOG、不发布边界、模拟 packaged 布局与 afterPack 配置、真实打包产物加载）。
- Golden `scripts/agent-kernel-sdk-s10.mjs` → `KERNEL-SDK-S10.json` **5/5**：semver_single_source、changelogs_present、no_external_publish、simulated_packaged_layout、real_packaged_artifact。
- 回归：S0–S10 HK **55/55**；相关回归 `test:changed` / closeout 28/28；kernel 边界 74 文件 0 违规、adapter 边界 38 文件 0 违规；0 新依赖；未跟踪 WIP 零触碰。
- 备注：electron-builder 会把工作区原生模块（better-sqlite3/node-pty）重编译为 Electron ABI；构建后已 `npm rebuild better-sqlite3 node-pty` 恢复本地 Node ABI 供回归与 closeout 使用（不改包内产物）。

## 5. 剩余事项

1. **G-03 Java client**：本机无 Java Runtime（`javac`/`java` 不可用），源码就绪，未编译/运行（external-blocked）。
2. **G-04 独立仓 / npm 发布**：用户明确不需要发布；未执行；包保持 `private:true`。
3. **G-09 协议正式 v1 冻结**：当前仓内预览 `@petri/kernel-sdk` `1.0.0-preview.2`；正式 v1 冻结与对外兼容承诺待发布裁决。
4. **G-10 真实线上 Provider / 公网实测**：参考 adapter 仅注入 fetch 验证；真实线上调用待凭据/网络条件。
5. **G-07 备注**：本机 macOS arm64 DMG 已重打并实测；x64 交叉构建因下载超时、Windows NSIS 因 macOS 环境未出包（不伪造）。

G0 永久 maintained · G1 进行中（六序按令推进）。
