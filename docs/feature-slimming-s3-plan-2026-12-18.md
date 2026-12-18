# 功能面瘦身 S3 — 发现面折叠（索引化与退役注记，零删除）（2026-12-18）

- **工作包**：`FEATURE-SLIMMING-S3-2026-12-18`（BLOCK 形态 · 单包串行 · 零删除）
- **用户发令**：2026-12-18「行的 S1-S4逐个整完」
- **状态**：`completed`（证据 `acceptance/feature-slimming-s3-2026-12-18/`：REPORT.md、hk01-red.txt、hk01-green.txt、targeted-tests.txt、closeout-summary.txt）
- **truthDomain**：`feature-slimming-s3`
- **前置**：`146be1a62`（S2 收口）；S0 结论「S3 仅注记/索引化」
- **依赖**：零新依赖

## 1. 范围（只注记/索引化，不删文件）

- **文档/脚本发现面折叠索引**：新增 `docs/legacy-discovery-index-2026-12-18.md`，把 completed/reference 文档、月度 doc-index、`scripts/*` 历史 block 脚本与 `acceptance/` 证据入口折叠成一张导航索引（不删除/不移动任何文件；`docs:reconcile` 归档候选仍 0）。
- **Result Studio 内核资产退役注记**：新增 `frontend/src/components/result-studio/README.md`，标明产品面已退役、目录保留为 artifact/产物内核资产（viewer/血缘/选择总线消费）、不改目录名、不删文件。
- **compareVersions 命名注记（S1 审计行遗留候选收尾）**：`src/macos-oss-updater.js` 的 `compareVersions` 同时被 `src/windows-release-updater.js` 复用 → 加归属/复用注记（零行为变化，不抽公共 util）。
- **UI 台账**：以广播注记（UI-768）登记 Result Studio 目录注记，不新增 `##` 段、不改任何 `in_progress` / `verified` 状态（观感零代签）。

## 2. 非范围（红线）

- 不删除/移动/归档任何历史文档、脚本或验收证据；不改目录名；不改产品行为逻辑（注记仅注释/文档）。
- 不重开已裁决冻结项（REST 292 / 工具 2 条删除候选 / S4 面）；零新依赖、零外部动作；观感零代签。

## 3. 验收门禁

- HK-01 `test/feature-slimming-s3.test.mjs` 先红后绿（登记/索引/注记/零删除/证据）；红绿日志落 `acceptance/feature-slimming-s3-2026-12-18/`。
- impact-map 规则 `feature-slimming-s3` 登记；`test:changed` / `docs:check` / `docs:reconcile` / `ui:audit:check` / `closeout`；证据落盘；收口后 commit/push。

## 4. 完成语义

S3 收口 = 历史发现面有单一折叠索引可发现、Result Studio 退役注记与 compareVersions 命名注记在场、零删除、门禁全绿；S4 另包推进。

## 5. 收口结果（completed）

- 交付：`docs/legacy-discovery-index-2026-12-18.md`（reference 登记 + README 入口）；`frontend/src/components/result-studio/README.md` 退役注记（UI-768 广播注记，不改状态、观感零代签）；`src/macos-oss-updater.js` compareVersions 复用归属注记（零行为变化）。
- 零删除/不移动/不归档、不改目录名、冻结项未重开、S4 面零触碰。
- HK-01 5/5（红 1/5 → 绿 5/5）；`test:changed` 全绿、docs:check 273、closeout 全绿（报告级既有红如实登记）；零新依赖；按 SHA 核对后 commit/push。

G0 永久 maintained · G1 进行中（六序按令推进）。
