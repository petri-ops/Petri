# PKG-1 验收证据（2026-12-15）

- 工作包：`PKG-1-PACKAGING-X64-DMG-WINDOWS-NSIS-2026-12-15`
- 依据：用户发令继续 PKG-1 + Q7 拍板（路线 A：GitHub Actions 原生 runner build-only；不发布/不建 tag/不依赖 desktop-ci/仅 artifact；签名后置/0 新依赖）。
- 代码提交：`2859ebc7c`（实现）+ `ccfc818ec`（Windows latest-win.yml manifest 回退修复）；收口提交：本次收口 commit
- CI run：`49540280098`（`https://github.com/petri-ops/Petri/actions/runs/49540280098`，head `ccfc818ec`，conclusion `success`）；首跑 `49538580174` 仅 Windows 在 latest-win.yml 缺失处失败（Mac job 成功），已由 `ccfc818ec` 修复后重跑全绿。
- 性质：仅 PKG-1；不发布/不建 tag/不上传 GitHub Release/不操作阿里云/不改独立仓；不改 protocol v1 schema；0 新依赖；并发 notes WIP 未提交。

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| build-only workflow | `.github/workflows/pkg-1-build-only.yml` | `workflow_dispatch` + `push: branches: [pkg-1-build-only]`；`contents: read`；macos-latest 构建 x64 DMG、windows-latest 构建 NSIS x64（均 `--publish never`）；release notes 注入、manifest↔产物校验、打包 smoke、仅 `actions/upload-artifact@v4`；无 GitHub Release/tag/desktop-ci/写权限 |
| packaged smoke | `scripts/pkg1-packaged-smoke.mjs` | 校验版本/releaseDoc/manifest sha512+size+releaseNotes；mac 挂载 DMG 校验 `Petri.app` Info.plist/架构/版本/Resources；win 校验已安装目录 Resources/版本；调 runtime smoke；记录签名现状 |
| packaged runtime smoke | `scripts/pkg1-packaged-runtime-smoke.cjs` | 打包 Electron `ELECTRON_RUN_AS_NODE=1` 加载 `Resources/core/packages`（kernel/kernel-adapters/kernel-cli/kernel-sdk-ts/std/shared-config/host-*）、kernel runtime mock、旧宿主薄 binder、host-protocol 客户端 + packaged kernel SDK protocol server smoke |
| Windows installer smoke | `scripts/pkg1-win-installer-smoke.mjs` | NSIS `/S /D=` 静默安装 → 已安装目录 packaged smoke → 同版本覆盖重装（升级路径模拟）→ 静默卸载并校验 exe 移除 |
| HK-01 | `test/pkg-1-build-only-workflow.test.mjs` | 3/3（workflow build-only 边界/无发布无 tag/无 desktop-ci；脚本在场/语法/help/无发布动作；版本/发布说明/未签名限制/packaged layout） |
| 发布说明 | `docs/releases/v0.0.7.md` | 增加 PKG-1 build-only 验证说明与限制（未签未公证/不发布/仅 Actions artifact/同版本覆盖重装/无跨版本真实升级） |
| 证据文件 | `acceptance/pkg-1-packaging-2026-12-15/` | 本文件 + JSON + `pkg1-smoke-macos-x64.json` + `pkg1-smoke-windows-x64.json` + `SHA256SUMS-*.txt` + `latest-mac.yml`/`latest-win.yml`（不含大体积二进制） |

## 2. CI 验收结果（run 49540280098）

| 平台 | 产物 | 大小/哈希 | 结果 |
| --- | --- | --- | --- |
| macOS x64 (macos-latest) | `Petri-0.0.7-x64.dmg` | 225,967,086 B / sha256 `2be736202404fb5ea8b28a98ef3799c1e7b54feb02eab835bf0783a322755241` | **PASS**：build `--publish never`；release notes 注入 + manifest↔产物 sha512/size 对账；DMG 只读挂载校验 `Petri.app`（Info.plist 0.0.7、build-subject darwin/x64/0.0.7/sourceCommit ccfc818ec…）；打包 `Resources/core/packages` 加载（kernel 0.2.0 / contract 1 / 7 ports / SDK 1.0.0-preview.2 / host-* 1.0.0）；kernel runtime `packaged-ok`；host-protocol 客户端对 packaged kernel SDK protocol server 握手/describe/capabilities/runTask `completed`/`protocol-client-ok`（features 含 task_orchestration）；旧宿主薄 binder 可用；签名 `codesign` adhoc 无 Authority（未签名/未公证）；artifact 上传 `pkg-1-macos-x64` id `16880037905`（225,778,537 B zip） |
| Windows x64 (windows-latest) | `Petri-0.0.7-x64.exe` | 234,665,651 B / sha256 `3916fb0079377aa51b351ad22dd101a9e6339c6a9dbef01afaca262b745c7080` | **PASS**：build `--publish never`；latest-win.yml 生成/回退 + release notes 注入 + manifest↔产物 sha512/size 对账；NSIS 静默安装 exit 0 → 已安装目录 packaged smoke（Resources/core/packages、kernel runtime、protocol client、旧 binder 全部 pass）→ 同版本覆盖重装 exit 0、exe 仍在 → 静默卸载 exit 0 且 exe 移除；build-subject win32/x64/0.0.7/sourceCommit ccfc818ec…；未签名（electron-builder 日志 `no code signing certificate configured, signing is skipped`）；artifact 上传 `pkg-1-windows-x64` id `16880681875`（234,242,356 B zip） |

- 两份 `latest-*.yml` 均包含 `version: 0.0.7` 与注入的 `releaseNotes`（含未签名限制）；`SHA256SUMS-*.txt` 与 smoke 报告 hash 一致。
- 无 GitHub Release 上传、无 tag 创建；workflow 仅 `contents: read` + `actions/upload-artifact@v4`。
- 证据下载：CI 完成后通过 Actions artifact zip 的 HTTP range 只取小文件（smoke JSON/manifest/SHA 校验）并核对（见下）；完整二进制受本机到 GitHub blob 吞吐 ~10–60KB/s 限制未拉全量（本地全量约需 2 小时），二进制保留在 Actions artifacts（上述 artifact ID，retention 14 天），未创建任何 Release。

## 3. 验收门禁

- HK-01 `test/pkg-1-build-only-workflow.test.mjs` **3/3 PASS**；定向回归（release-pack-core-deps、upg-p2-04-delivery、agent-kernel-sdk-s10、oss/macos/windows updater）全绿；边界门禁 0 违规；lint/knip/code-size/tracked-consistency/docs:check/asset-weight PASS；`closeout` 全绿（如实标注 report-only）。

## 4. 遗留/限制

- 签名/公证后置：mac `adhoc`、无 Developer ID Authority；Windows 未签名（无 code signing 证书）；未签不翻 `supported`、不伪造签名证据；SmartScreen/Gatekeeper 交互不宣称覆盖。
- Windows “升级”为同版本覆盖重装（无跨版本旧安装包/真实更新服务）；未执行跨版本真实升级；macOS 仅 DMG 挂载/校验/卸载挂载（拖入 Applications 的安装/卸载非自动化）。
- 构建产物二进制未提交仓库（asset-weight 50MiB 限制），未本地全量下载；保留于 GitHub Actions `pkg-1-build-only` run `49540280098` artifacts（14 天）；证据仅保存小体积 smoke/manifest/SHA 文件。
- 未启动 SEC/HA/PROTO-2 等后续包；不改 protocol v1 schema；并发 notes WIP 未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。

- **最终 closeout**：31/31 PASS（exit 0）；`test:changed` changed=122 / nodeTests=62：node 430 tests（429 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 11 文件 187 项 PASS；hygiene PASS；asset-weight 49.98MiB/50.00MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红。
