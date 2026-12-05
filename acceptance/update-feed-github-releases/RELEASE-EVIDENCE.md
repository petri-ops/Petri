# 更新源切换 GitHub Releases — 发布证据（2026-12-05）

## 发布动作
- `gh auth status`：petri-ops（Scopes: gist, read:org, repo, workflow）
- `gh release upload v0.0.5 release/latest-mac.yml release/latest-win.yml --repo petri-ops/Petri --clobber` → exit 0
- 上传后 `curl -sIL https://github.com/petri-ops/Petri/releases/latest/download/latest-mac.yml` → HTTP 200
- 上传后 `curl -sIL .../latest-win.yml` → HTTP 200

## 清单与产物一致性（GitHub API 权威值 · v0.0.5）
| 产物 | size（bytes） | sha256（API digest） |
|------|--------------|---------------------|
| Petri-0.0.5-arm64.dmg | 250359366 | 157744d8cbb63470fd8c415ae7af7026530617ebdc19b87a655ec57fff9d2ad9 |
| Petri-0.0.5-x64.dmg | 255530105 | 40301b368abf54bc1c0ecad30386858483a75d764036e97bc53e433d63b6e108 |
| Petri-0.0.5-x64.exe | 473390556 | e0b600ac673e44f469f1c19062767352cc46d88b5f31bdd1462f6674ccc82aff |

清单 sha512/size 逐项与上述 size 吻合；exe sha256 `e0b600ac…ccc82aff` 与 AUDIT-LOG BLOCK-522 重打记录一致，确认 ECS 清单字节来自同一 v0.0.5 产物，sha512 可安全复用。

## 端到端 updater.check()（线上 feed，Node 原生 fetch 跟随 302）
- feed：`https://github.com/petri-ops/Petri/releases/latest/download/`
- mac arm64 / currentVersion=0.0.4 → `hasUpdate=true, version=0.0.5`, downloadUrl=`.../Petri-0.0.5-arm64.dmg`
- mac x64 / currentVersion=0.0.4 → `hasUpdate=true, version=0.0.5`, downloadUrl=`.../Petri-0.0.5-x64.dmg`
- win x64 / currentVersion=0.0.4 → `hasUpdate=true, version=0.0.5`, downloadUrl=`.../Petri-0.0.5-x64.exe`
- win x64 / currentVersion=0.0.5 → `hasUpdate=false`（不误报）

## 未变边界
- 未签名 NSIS/DMG：下载后 SHA-512 校验 → 打开安装向导/DMG 由用户完成，无静默自替换。
- 观感零代签；不碰 G1+（Provider / 公证 / GA 不外推）。
