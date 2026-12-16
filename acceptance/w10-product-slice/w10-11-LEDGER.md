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

## 追记（2026-12-15）：static/img 与退役流程孤儿夹具出库

- `static/img/` 31 文件（网站/PWA 占位图，零消费：`index.html` 无 favicon/manifest 链接，运行时代码/测试零引用）移出至 `../Petri-legacy-artifacts/static/img/`；`frontend/vite.config.ts` 删除 `publicDir` 覆盖，impact-map `brand-binary-assets` 收缩为 `icons/**`。
- `test/fixtures/sdc/` 6 文件与 `test/fixtures/neutral-plugins/sample-metrics/demo-data/wide-matrix.csv`（UI-450 退役 SDC1/data-profiler 流程遗留、全仓零引用）移出至 `../Petri-legacy-artifacts/test-fixtures/`；`test/platform-branch-freeze.test.mjs` BASELINE 删除 3 条已删测试残留。

## 追记（2026-12-15）：全仓目录系统清理（含隐藏文件）

- 本地运行时垃圾：删除 `sidecars/computer-use/.build`（131M，可由构建脚本重建，保留 `bin/`）、`frontend/tsconfig.tsbuildinfo` 与 `.petri-dev-user-data` 缓存；`.petri`、`.workbuddy`、`core/petri-server/petri.db` 与 acceptance 内 88 项被忽略本地日志/产物移至 `../Petri-legacy-artifacts/local-runtime/`。
- 过时测试脚本：删除 95 个旧 dev-verify flow、从根不可达/仅历史引用的 214 个一次性脚本与 `scripts/archive/` 23 个归档脚本；同步收缩 `test/knip-baseline.json`、`test/flow-env-trap-baseline.json` 与 impact-map 失效条目。
- 过时记录：删除 docs/archive 197 个未登记旧审计文件、294 篇已完成/被取代工作包/审计/计划文档（registry 717→423，coverage 重算）、165 个无活跃引用的旧 acceptance 目录（392 文件，保留 2026-12-15 当期证据）；`docs/post-k7-readings-single-source.json` 同步重生成。
- 尾批追加（2026-12-15）：再删 30 篇旧文档（registry 423→393）、8 个零引用历史探针脚本与 1 个孤立 flow；旧本地 DB 备份 227M 移至 `../Petri-legacy-artifacts/local-runtime/dev-data-backups/`，运行日志/缓存清理。
- 最新保留策略批（2026-12-15）：`test/` 保留 2026-12-01 后维护 + 当前 npm/CI/门禁依赖的测试（1007→594，删 413）；`scripts/` 保留当前依赖链（400→330，删 80）；flows 保留当前引用（69→21，删 48）；随之失效的 acceptance 目录删 181 个（473 文件 3.64M，验收文件 2439→1966）；impact-map 550→525 规则、coverage baseline 106→60、knip 基线按测试精简重定 247 键（55 项以「历史测试精简后保留」留因）、readings 重生成；docs 保持 393 文档。
- 继续收紧批（2026-12-15）：`package.json` npm 命令 283→95（保留当前 CI/closeout/开发/发布入口，`check` 改为 `closeout` 别名，保留 task:run/wait/status）；随之删旧测试 125（594→469，含仅注释/旧映射引用的 103 个）、旧脚本 56（330→274）、旧 acceptance 3 目录 6 文件；impact-map 511→479 规则、coverage baseline 56、knip 基线按历史测试精简重定留因、readings 同步；closeout 全绿。
- 文档/证据收敛批（2026-12-15）：docs registry 393→247（删 146 篇无活跃引用的旧 reference/completed/archived 文档；post-h9 决策材料 5 篇因契约门引用恢复）；asset manifest conversion 666→500（删 166 个零引用旧截图 7.07MiB，acceptance 40M→33M）；scripts/lib 删 1 个零引用文件；impact-map 479→478，coverage/readings 同步。当前仓库其余专项门禁与 test:changed 全绿；`gate:kernel-repo` 因同级 `petri-kernel` 工作区存在外部未提交改动阻塞（HEAD 仍等于 pin，未触碰该仓 WIP，未宣称全量 closeout）。

## 验证

- docs:check / ui:audit:check PASS；inbound 引用面核清（html 无代码引用；icons-backup 有活守卫测试；model3d 运行时写入目标是用户工作区非仓库）
- 2026-12-15 追记：定向 `node --test test/brand-icon-integration.test.mjs` PASS；docs:check PASS
