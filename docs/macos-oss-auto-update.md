# 桌面版自动更新（macOS / Windows · GitHub Releases）

最后更新：2026-12-05（**更新源切换 ECS → GitHub Releases**：用户裁决 ECS 随时下线、产物真源是 GitHub Release；默认 feed 改为 `https://github.com/petri-ops/Petri/releases/latest/download/`，清单 `latest-mac.yml` / `latest-win.yml` 随 v0.0.5 release 发布。`releases/latest/download/` 始终指向最新 release，清单与产物同域（github.com），相对路径天然满足 `resolveArtifactUrl` 同源门，不放宽任何安全约束。ECS 发布脚本 `scripts/publish-macos-ecs.sh` 与其专属测试已删除；`electron-builder.yml` publish 段从失效 OSS 改指 github provider。下方 OSS/ECS 章节为历史方案，保留供追溯。）

## 现行配置（GitHub Releases · 2026-12-05）

- **Feed URL**：`https://github.com/petri-ops/Petri/releases/latest/download/`（两个 updater 的 `DEFAULT_FEED_URL` / `DEFAULT_WIN_FEED_URL`；env `PETRI_UPDATE_FEED_URL` / `PETRI_WIN_UPDATE_FEED_URL` 可覆盖测试/回滚）
- **清单**：`latest-mac.yml`（macOS）、`latest-win.yml`（Windows），随每个 release 发布；上传副本与发布证据留档于 `acceptance/update-feed-github-releases/`
- **产物**：DMG / x64 exe 在 GitHub Release assets，清单 `url` 为相对文件名，解析为同域 `releases/latest/download/<file>`（302 到 CDN，updater follow redirect）
- **发布**：用 `gh release upload <tag> release/latest-mac.yml release/latest-win.yml --clobber`（gh CLI 已认证 petri-ops，需 `repo` scope）；清单最后上传，避免半发布态
- **客户端**：自动检查（主进程常驻轮询 + 窗口聚焦，BLOCK-453）+ 设置页手动检查；下载后 SHA-512 校验 → 打开 DMG/NSIS 向导由用户完成（未签名，无静默覆盖）
- **安装语义**：macOS 打开 DMG 由用户拖入 Applications；Windows 打开 NSIS 安装向导由用户替换（均未签名，不做静默自替换）
- **更新说明（UPG-P2-04，2026-12-15）**：`docs/releases/v<version>.md` 经 `node scripts/upg-p2-04-release-notes.mjs --inject --manifest <latest-*.yml> --tag v<version>`注入顶层 `releaseNotes`；updater `check()` 返回 `info.releaseNotes`，标题栏更新面板与「关于」页显示要点；版本不符拒绝注入。发布 workflow 已加可选注入步骤。
- **回滚（UPG-P2-04，2026-12-15）**：校验通过的下载记入 `<downloadsDir>/.petri-update-history.json`（≤10 条）；关于页「回滚到 v上一版」经 `updater:rollback` 打开严格低于当前版本的最近已验证旧包，打开前再次流式 SHA-512 校验，缺失/篡改拒绝并剔除记录。
- **包体瘦身（UPG-P2-04，2026-12-15）**：`electron-builder.yml` extraResources 排除 + `build/afterPack.js` `pack-prune` 移除 `*.map` 与 lockfile（保留 LICENSE/README）。
- **验证**：`curl -sIL <feed>/latest-mac.yml` 与 `latest-win.yml` 均 200；真实 `createMacOssUpdater.check()` / `createWindowsReleaseUpdater.check()` 对线上 feed 实测：0.0.4 → `hasUpdate=true, version=0.0.5`，0.0.5 → `false`（不误报）；HK-01 `test/update-feed-github-releases.test.mjs` 3/3 绿

## 历史方案（ECS · 2026-11-16～12-05，已退役）

> 以下 ECS 配置截至 2026-12-05 已由 GitHub Releases 取代，`scripts/publish-macos-ecs.sh` 已删除；保留供追溯，不再使用。

- 旧 Feed：`https://www.biof3.com/updates/macos/` / `.../windows/`
- 旧 ECS：`47.110.228.168`，docroot `/var/www/petri-updates/{macos,windows}/`
- 退役原因：ECS 随时下线，非产物真源；产物一直在 GitHub Release

## 历史方案（OSS · 2026-08～11，链已断）

> 以下 OSS 配置截至 2026-11-16 更新清单返回 404，已由上方 ECS 方案取代；保留供追溯，不再使用。

## 历史固定配置

- Bucket：`petri-uploads`
- Region：`cn-hangzhou`
- Endpoint：`oss-cn-hangzhou.aliyuncs.com`
- 对象前缀：`desktop/updates/macos/`
- 更新清单：`https://petri-uploads.oss-cn-hangzhou.aliyuncs.com/desktop/updates/macos/latest-mac.yml`
- 客户端实现：`src/macos-oss-updater.js`
- 更新方式：自动检查 → 下载匹配架构的 DMG → SHA-512 校验 → 打开安装包

> 历史注记（OSS 时代）：当时 GitHub 只保存源码与不可变标签，DMG/校验文件/更新清单由 OSS 分发。该方案已废弃——2026-12-05 起 DMG、exe、人工校验文件与应用内更新清单统一由 GitHub Releases 分发，见文首「现行配置」。

## 发布文件

每个版本生成：

- arm64/x64 DMG：应用按当前 Mac 架构自动选择、下载并打开。
- `SHA256SUMS-mac-<version>.txt`：人工下载校验。
- `latest-mac.yml`：更新渠道的原子入口。

带版本号的文件使用 `Cache-Control: public,max-age=31536000,immutable`；`latest-mac.yml` 使用 `no-cache,no-store,must-revalidate`。发布脚本始终先上传不可变文件，最后上传清单，避免客户端看到半发布版本。

客户端只需要匿名 HTTPS 读取权限，不需要 AccessKey、OSS SDK 或 `ossutil`。Apple Developer 付费账号也不是这个小团队更新流程的前置条件。

由于应用未使用 Developer ID 签名，安装动作不能静默替换正在运行的 `.app`。下载完成后 Petri 会打开已校验的 DMG，由成员把 Petri 拖入 Applications 覆盖旧版本；首次打开仍可能需要在“系统设置 → 隐私与安全性”中确认。

## 发布端 OSS 写权限

发布脚本使用项目内的官方 `ali-oss` Node SDK，不需要在系统中安装 `ossutil`。上传时仍需最小权限 RAM 用户或 STS 凭据；不要使用主账号 AccessKey，也不要把密钥写进仓库。

建议 RAM 权限仅允许对以下前缀执行列举、上传和覆盖：

```text
acs:oss:*:*:petri-uploads/desktop/updates/macos/*
```

发布脚本读取标准环境变量：

```bash
export OSS_ACCESS_KEY_ID=...
export OSS_ACCESS_KEY_SECRET=...
export OSS_REGION=cn-hangzhou
export OSS_ENDPOINT=oss-cn-hangzhou.aliyuncs.com
```

发布脚本也兼容项目旧变量 `OSS_AK` / `OSS_SK`，但优先使用官方变量名。

大于百 MB 的 DMG 默认使用 10 分钟上传响应超时和 10 MiB 分片；网络较慢时可通过
`PETRI_OSS_UPLOAD_TIMEOUT_MS` / `PETRI_OSS_UPLOAD_PART_SIZE` 临时调大，不能绕过版本、标签、清单或 SHA 校验。

本机已有的仓库根目录 `.petri-secrets` 会由 `scripts/publish-macos-oss.sh` 自动加载。该文件必须保持 `chmod 600`，已加入 `.gitignore`，禁止提交或把内容复制到聊天和日志。

## 固定发布流程

```bash
# 1. 设置新版本号并完成源码验证
npm run release:mac:prepare

# 2. 提交、创建不可变标签并推送
git tag -a v<version> -m "Petri Desktop v<version>"
git push origin main v<version>

# 3. 预览 OSS 对象、URL 和上传顺序
npm run release:mac:oss:dry-run

# 4. 上传；脚本会验证工作树干净且标签指向 HEAD
npm run release:mac:oss
```

上传后必须匿名验证 `latest-mac.yml` 和两套 DMG 均能通过 HTTPS `GET/HEAD` 访问，并核对清单中的 SHA-512 与本地文件一致。

## 当前状态与保留限制

截至 2026-07-19，发布端已从本地 `.petri-secrets` 安全加载 OSS 凭据并成功发布 `rc.3`、`rc.4`、`rc.6`。客户端只做匿名 HTTPS 读取，不需要 OSS SDK、AccessKey 或 `ossutil`。

Clash Verge 已固定为规则模式：阿里云 OSS 域名直连，OpenAI/Codex/GitHub 继续代理。错误的前置 `MATCH,DIRECT` 已移除；清单读取、DMG 下载与发布上传均验证成功，不再需要发布时手工切换代理模式。

保留限制只有 macOS 签名方式：当前没有 Developer ID 签名和 Apple 公证，应用不会静默覆盖安装。下载与 SHA-512 校验完成后会打开 DMG，由成员手动拖入 Applications。

## 2026-07-15 rc.3 发布结果

- 用户在可连接阿里云 OSS 的网络模式下执行 `npm run release:mac:oss` 成功。
- 上传顺序确认：arm64 DMG → x64 DMG → SHA-256 清单 → `latest-mac.yml`。
- 脚本最终输出 `complete`，用户端测试更新地址可用。
- Codex 所在的 Clash 全局模式仍会阻断阿里云 TLS，因此没有把该环境下的二次读取记为成功验证。
- GitHub 后续只同步源码；桌面 DMG 和自动更新清单统一放 OSS。`rc.3` 的 GitHub Release 草稿及中断上传的资产已删除，Git 标签保留为源码检查点。

`rc.4` 修复检查最新版本时没有任何反馈的问题：设置页成功检查且没有更高版本时显示“当前已是最新版本”。同时更新弹窗不再声称应用会自动重启，而是准确提示下载、校验并打开 DMG。

## 2026-07-15 rc.4 升级验收

- 线上 `latest-mac.yml` 已确认指向 `0.0.1-rc.4`，arm64/x64 DMG 与 SHA-256 清单均已上传。
- 隔离启动真实 `rc.3` 打包应用，通过其正式 IPC 检查更新，返回 `hasUpdate=true` 并正确选择 `Petri-0.0.1-rc.4-arm64.dmg`。
- 下载文件大小为 197,172,657 字节，与清单一致；SHA-512 与清单一致。
- `updater:install` 成功打开并挂载 `Petri 0.0.1-rc.4-arm64`，挂载包内版本确认为 `0.0.1-rc.4`。
- 验收使用复制出的临时应用与临时 `PETRI_LOCAL_DATA_DIR`，不覆盖正式安装；结束后已清理临时进程、应用、local data 与挂载，并恢复 `/Applications/Petri.app`。

## 2026-07-19 rc.6 发布与升级验收

- main、`origin/main` 与不可变标签 `v0.0.1-rc.6` 的发布提交一致（`907b695`；rc.6 历史节点；当前 OSS 基线为 `v0.0.1-rc.7`，发布提交 `ab519fa`，见 `releases/v0.0.1-rc.7.md`）。
- 上传顺序为 arm64 DMG → x64 DMG → SHA-256 清单 → `latest-mac.yml`，脚本输出 `complete`。
- 匿名清单指向 `0.0.1-rc.6`；人工 SHA-256 与本地最终产物一致。
- 使用正式更新器从 `rc.4`/arm64 视角返回 `hasUpdate=true`，选择 `Petri-0.0.1-rc.6-arm64.dmg`。
- 公开下载大小为 `194522883` bytes，更新器的大小与 SHA-512 校验通过。
- DMG 校验后只读挂载；包内版本和 build version 均为 `0.0.1-rc.6`，主可执行文件为 arm64。
- 未覆盖 `/Applications/Petri.app`，保留 rc.4 作为回滚点；未签名 RC 继续由成员手动拖入 Applications。
