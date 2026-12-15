# W10-11 仓库遗留物归档（2026-12-09 · inbound 引用先核后动）

## frontend/ 6 个 live/fixture html —— 归档到 acceptance 证据目录（保留链路）

全部是已收口工作包的实机取证 harness，随验收批次入库。按 provenance 归位：
- block509-live.html → acceptance/block509-c55-video-p4/live-2026-11-20/
- ui713-live.html → acceptance/ui-713/live-2026-11-19/
- ui709-live.html → acceptance/block503-outputs/yi2-ui709/（RULINGS.md 与 yi-rest 工具记录证实归属）
- ui707-live.html → acceptance/block503-outputs/yi3-ui707/
- ui710-fixture/model.html → acceptance/block503-outputs/yi1-ui710/
frontend/ 只剩 index.html（真入口）。移动不改内容，纯归位（git mv 留历史）。

## icons-legacy-backup/（20 文件）—— 保留，非遗留物

test/brand-icon-integration.test.mjs HK-01-2 活测试守卫：「旧图标备份留档可一键回退（不删旧图）」
逐文件断言存在。删除=破坏守卫+失去回退能力。审查者不知测试在守卫它。

## model3d/（28 跟踪文件）—— 拆分处置

- runs/（22）+ bom/（4）= 运行时产物（3D 探针实机测试写入），延续 b4c2b26b8 先例
  「model3d/runs/ 运行时产物从仓库移除+gitignore（探针实机测试产物不应入库）」——
  git rm + .gitignore 补 model3d/bom/（runs/ 已有）
- 2 个 .scene3d.json = block-322 有意入库的实机测试素材（ea6e717ce），保留

## 追记（2026-12-15）：icons-legacy-backup/ 出库冷存

owner 授权清理后，20 文件整体移出仓库至 `../Petri-legacy-artifacts/icons-legacy-backup/`（需回退直接拷回 `icons-legacy-backup/`）。
`test/brand-icon-integration.test.mjs` HK-01-2 同步改为断言仓库内不再保留 `icons-legacy-backup/`（防回库），其余图标断言不变。

## 验证

- docs:check / ui:audit:check PASS；inbound 引用面核清（html 无代码引用；icons-backup 有活守卫测试；model3d 运行时写入目标是用户工作区非仓库）
- 2026-12-15 追记：定向 `node --test test/brand-icon-integration.test.mjs` PASS；docs:check PASS
