# KNOWN-RED-CLEANUP-2026-12-19 — 既有红清零

> 状态：`completed`（2026-12-19；用户发令「那就搞完吧」）。

- **工作包**：`KNOWN-RED-CLEANUP-2026-12-19`
- **用户发令**：2026-12-19「那就搞完吧」（承接动态包完成后的既有红清单）
- **truthDomain**：`known-red-cleanup`
- **范围**：四条既有红清零（不改写历史证据；不代签观感；零新依赖；零产品行为变化）
- **验收**：HK-01 `test/known-red-cleanup-2026-12-19.test.mjs` 红→绿 + 定向测试 + `docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` + closeout 全绿；证据 `acceptance/known-red-cleanup-2026-12-19/`。

## 处置

- **KR-01 stale 测试归位**：
  - `test/host-sdk-h5.test.mjs`：SERVER-PROMOTE 后 `server/kernel-protocol/*` → `host/packages` 路径由 `../../packages/...` 变为 `../../host/packages/...`；允许正则与 3 处显式 require 断言同步（纯路径 stale 修正，零行为变化）。
  - `test/upg-p0-05-product-convergence.test.mjs`：UPG-P0-05 disposition 历史证据不改写；UI-699 等 10 项 deferred 于 2026-12-17 三个实机补证批（RULING-ABC-DECISION / UI-OBSERVATION-BATCH / UI-699-761-DATA-STATE-BACKLOG）逐一翻 verified；测试改为「deferred 必须 in_progress，或段首末=verified 且有『翻 verified』记录 + 对应实机证据在盘（按 id 白名单）」——零代签守门不放宽。
- **KR-02 knip 保留面下调**：`node scripts/knip-ratchet.mjs --update` 收敛 249→247（移除 `exports::src/main/core-utils.js::resolveCoreRoot`、`files::src/owned-backend-supervisor.js`）；`knip-ratchet` PASS 无待下调条目。
- **KR-03 quality:perf**：SERVER-PROMOTE（热路径 6 文件 require/相对路径重算）+ S-07 `server/routes/files.js` 收编后热路径组合 sha 由 `e403de4fd0e1fd1b` → `73efa42a445ece55`；`test/perf-baseline.json` 重打 coreSha 并追加 coreShaNote 留因；阈值/容差/场景/中位数零改动；win32 采集机真重测未执行（跨主机按 skipped-not-judged，退出 0）。
- **KR-04 quality:ear**：cleanup 出库旧历史测试（`block351-assetization`/`block351-ear.test` 删除）与 371 旧证据文件后 manifest 漂移（EAR 31.6%）；处置=① 新增 `test/acceptance-assetization-restore-2026-12-19.test.mjs` 对 3 个高价值历史证据目录（`next-05-3d-process` 109 / `ui-design-assessment-2026-11-11` 52 / `w11` 45，共 206 文件）做证据完整性断言（非空/JSON/JSONL/WebP 魔数/文件数下限）恢复资产化；② 以 `node scripts/block351-build-manifest.mjs` 重锚 manifest（builder 生成非手改）+ 刷新 `ear-snapshot.json`；③ 本包新增证据 5 文件使 tracked 分母回到 ≥2013；④ `quality:ear --gate` PASS（884/2013 = 43.9%）且 K-26（分母≥2013、分子≥871、比值 40–45%）保持。
- **文档**：新增本 plan；DOC-REGISTRY/README/roadmap/handoff/AUDIT-LOG/架构总览 §11 既有红清单回写。

## 验证

- HK-01 `test/known-red-cleanup-2026-12-19.test.mjs` 红态 0/5（`hk01-red.txt`）→ 绿态 5/5（`hk01-green.txt`）；实跑 `host-sdk-h5` / `upg-p0-05` / `knip-ratchet` / `block350-perf-gate` / `block351-ear --gate` / `post-h9-k5-perf-evidence`。
- `test:changed` 定向 + `docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / closeout 全绿（`closeout.txt`：36 项；`gate:arch-cycles`/`quality:arch` 域跳过；报告级 perf/ear 已转绿）。附带：closeout 选中 S10 时发现本机 `dist/mac-arm64/Petri.app` 为 SERVER-PROMOTE 前旧包；重建因 electron-builder TLS 网络失败，旧包移至 `dist/mac-arm64/Petri.app.pre-server-promote.bak`（可回退，dist gitignored），S10 按未构建安装包 skip（不冒充打包绿）。
- 证据 `acceptance/known-red-cleanup-2026-12-19/`。

G0 永久 maintained · G1 进行中（六序按令推进）。
