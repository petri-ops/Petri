# UPG-P2-04 交付体验收口（M；不含签名/公证）— 收口证据

- 日期：2026-12-15；基线：`main@d33993592`（UPG-P2-03 收口提交）；用户连续推进发令：「可以的 直接整完UPG-P2」。
- 约束：不删历史 / 不重写 Git 历史；18 项既有未跟踪 WIP 零触碰；0 新依赖；不碰签名/公证与 G1+；W11-03 external-blocked 不硬做。
- 证据：本文件 + `UPG-P2-04-DELIVERY.json`（Golden **9/9** 门禁）+ `test/upg-p2-04-delivery.test.mjs`（HK-01 **7/7**）。

## 1. 更新说明 / 更新日志

- 单源模块 `src/release-notes.js`：`parseReleaseDoc` 从 `docs/releases/v<version>.md` 抽取「本版范围/候选范围」要点（净化控制字符、上限 1200 字符）；`injectReleaseNotes` 注入 `latest-*.yml` 顶层 `releaseNotes`（electron-updater 同字段），保留 files/version 等字段、重复注入幂等、清单与文档版本不一致拒绝；`extractReleaseNotes` 供两个 updater 解析 block scalar/单行说明。
- 发布 CLI `scripts/upg-p2-04-release-notes.mjs`（`node scripts/upg-p2-04-release-notes.mjs ...`）：`--inject --manifest <latest-*.yml> (--tag vX | --doc <md>) [--optional]`、`--print --doc`；文档/清单缺席在 `--optional` 下 skipped exit 0（不阻塞既有流水），非 optional 失败 exit 1。
- 发布流水接线：`.github/workflows/release.yml`（macOS）与 `.github/workflows/release-windows.yml`（Windows）在构建后、校验和前插入可选注入步骤；未改上传清单结构，既有流水步骤保持。
- 应用内呈现：`src/macos-oss-updater.js` / `src/windows-release-updater.js` 的 `check()` 返回 `info.releaseNotes`；`useAutoUpdate` 暴露 `releaseNotes`；标题栏 `UpdatePill` 面板与「关于」页 `UpdateChecker` 展示最多 3 条要点（无新页面/入口/内联样式）。
- 仓库更新日志：新增 `docs/releases/v0.0.7.md`（**未发布·工作树候选**，非 GA；不宣称已发布，上一已发布版本口径仍为 v0.0.5）；`CHANGELOG.md` Unreleased 指向该说明；`docs/DOC-REGISTRY.json` 登记 `RELEASE-V007`。

## 2. 回滚体验

- `src/update-history.js`：下载并通过清单 SHA-512 校验后写入 `<downloadsDir>/.petri-update-history.json`（最多 10 条、同版本同路径去重、只接受 downloadsDir 内 `.dmg/.exe` 路径，越界/非法记录忽略）。
- 两个 updater 暴露 `rollbackInfo()` 与 `rollback()`：候选=版本严格低于当前版本的最近已验证旧包；打开前再次流式 SHA-512 校验，路径缺失/被篡改即拒绝且从历史移除。
- IPC/桥：`src/ipc/channels.js` 登记 `updater:rollback`、`src/preload.js` 暴露 `rollback`、`src/ipc/auto-update.js` 三个分支（demo/disabled/真实）均注册 handler 并在 `updater:check` 附带 `rollback` 信息；`useAutoUpdate` 暴露 `rollbackVersion/rollingBack/rollback()`（统一 `getUpdater()` 使 desktop-bridge 直读 5→1，棘轮下调）；`UpdateChecker` 显示「回滚到 vX」按钮与错误提示。
- **更新/回滚演练**（Golden，离线假 feed + 临时下载目录，真实 updater 代码路径）：macOS 与 Windows 各走 `0.0.5→下载校验 0.0.6→0.0.6→下载校验 0.0.7→当前 0.0.7`，`rollbackInfo=0.0.6`、`rollback()` 校验并打开 0.0.6 旧包；篡改旧包后回滚被拒（`校验失败`）且不调用 openPath，历史条目被剔除（2→1）；步骤全部通过。

## 3. 安装包瘦身

- 新增 `build/pack-prune.js`：`prunePayloadTree` 移除 `*.map` 与 `package-lock.json`/`npm-shrinkwrap.json`，保留 LICENSE/README 等 md 与运行时文件。
- 接线：`electron-builder.yml` 的 `extraResources`（core/petri-server、core/shared-backend、core/packages、frontend/dist）加 `!**/*.map` / `!**/package-lock.json`；`build/afterPack.js` 在解出树 `Resources/node_modules`、重打包 asar 的 staging node_modules、core 嵌套树合并后三处调用 `prunePayloadTree`。
- **包体对比**（payload 字节级，见 JSON）：
  - source payload（extraResources 镜像目录）：109,441,514 B → 89,372,531 B，移除 20,068,983 B（**−18.34%**）；
  - 本机既有 v0.0.5 打包 app 资源树（`dist/mac-arm64/Petri.app/Contents/Resources`，信息性基线）：498,572,707 B → 476,146,367 B，移除 22,426,340 B（约 **−4.5%**）；
  - 局限：未重打完整 DMG/NSIS，压缩后体积差以出包实测为准（如实缺口）。

## 4. 跨平台一致性回归（W11-03）

- W11-03 仍需 macOS 真环境条件，按计划维持 `external-blocked`，本包不硬做、不宣称覆盖。
- 本包对 updater 共同的 release notes / 回滚历史逻辑做了 macOS + Windows 双平台离线演练（本地逻辑一致性，不等于 W11-03 收口）。

## 5. 发布流水保持绿

- Golden `release_manifest_assert`：本地 `dist/Petri-0.0.5-arm64.dmg` ↔ `dist/latest-mac.yml` 逐条 sha512+size 一致 PASS。
- 回归：updater/feed/IPC/UI-705 相关 **31/31**；release-contract/item91/release-pack-core-deps/block522 **22/22**；前端更新相关 **26/26**；theme-token-contract **21/21**；`tsc --noEmit` 0；`quality:lint` PASS（0 error，warnings 分域未涨）；`quality:knip:check` PASS（5 个新导出按动态 require 盲区留因入册）；`gate:code-size` PASS（electron.d.ts +2 行 allow-grow 留因）；`closeout` 全绿；0 新依赖。

## 6. 如实缺口

1. 未启动签名/公证（G1 序列 5 等外部条件），未签名首次打开/手动替换语义不变。
2. 更新/回滚演练为离线假 feed + 临时目录，未联网拉取 GitHub Releases，未重打完整安装包。
3. 包体对比为 payload 字节级；DMG/NSIS 压缩后实际体积需下次出包实读。
4. W11-03 维持 external-blocked，本包未覆盖。
5. 新增更新说明/回滚控件（UI-761）的实际观感未做 owner 实机过目，台账维持 `in_progress` 零代签。

## 7. 文件变更（显式清单）

- 新增：`src/release-notes.js`、`src/update-history.js`、`build/pack-prune.js`、`scripts/upg-p2-04-release-notes.mjs`、`scripts/upg-p2-04-delivery.mjs`、`test/upg-p2-04-delivery.test.mjs`、`docs/releases/v0.0.7.md`、`acceptance/upgrade-2026-12-14/UPG-P2-04-EVIDENCE.md`、`UPG-P2-04-DELIVERY.json`。
- 修改：`src/macos-oss-updater.js`、`src/windows-release-updater.js`、`src/ipc/auto-update.js`、`src/ipc/channels.js`、`src/preload.js`、`build/afterPack.js`、`electron-builder.yml`、`.github/workflows/release.yml`、`.github/workflows/release-windows.yml`、`frontend/src/hooks/useAutoUpdate.ts`、`frontend/src/lib/electron.d.ts`、`frontend/src/components/desktop/titlebar/UpdatePill.{tsx,module.css,test.tsx}`、`frontend/src/components/desktop/DesktopSettingsPanel/sections/UpdateChecker.{tsx,test.tsx}`、`frontend/src/hooks/useAutoUpdate.test.ts`、`CHANGELOG.md`、`docs/macos-oss-auto-update.md`、`test/impact-map.json`、`test/knip-baseline.json`、`test/desktop-bridge-baseline.json`、`acceptance/block-92/size-baseline.json`、`docs/DOC-REGISTRY.json`、canonical 回写（plan / roadmap / handoff / AUDIT-LOG / UI 台账）。

G0 永久 maintained · G1 进行中（六序按令推进）。
