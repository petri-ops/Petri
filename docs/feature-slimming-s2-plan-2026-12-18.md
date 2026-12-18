# 功能面瘦身 S2 — 死代码逐案清理核验（2026-12-18）

- **工作包**：`FEATURE-SLIMMING-S2-2026-12-18`（BLOCK 形态 · 单包串行 · 零删除核验）
- **用户发令**：2026-12-18「行的 S1-S4逐个整完」
- **状态**：`completed`（证据 `acceptance/feature-slimming-s2-2026-12-18/`：REPORT.md、hk01-red.txt、hk01-green.txt、targeted-tests.txt、closeout-summary.txt）
- **truthDomain**：`feature-slimming-s2`
- **前置**：`673b2c7ae`（S1 收口对账补正）；`FEATURE-SLIMMING-S0-2026-12-18` 判定 knip 250 键 **0 真死候选**
- **依赖**：零新依赖

## 1. 范围（核验，零删除）

- 复核 S0 判定：knip 保留面 250 键（104 exports / 84 files / 62 types）中无「真死且无证据引用」候选；`node scripts/knip-ratchet.mjs` PASS；`deadCandidatesSample=[]`。
- 结论固化：S2 无候选 → **零删除**（0 文件删除）、**不下调** `test/knip-baseline.json` 基线（250 键 / updatedAt=2026-12-17 不动）；不删 dev-verify flows 与 acceptance 历史脚本。
- 如未来出现新增真死候选，按新工作包另裁，不在本包扩大范围。

## 2. 非范围（红线）

- 不删任何 exports/types/files；不下调 knip 基线；不动 dev-verify flows / acceptance 脚本（S0 判定为动态证据与历史证据）。
- 不重开已裁决冻结项（工具 2 条删除候选 `generate_methods` / `verify_state` 仍不删）；不扩大到 REST 292。
- 不碰 S3（发现面折叠）与 S4（结构性瘦身）面；观感零代签；零新依赖、零外部动作。

## 3. 验收门禁

- HK-01 `test/feature-slimming-s2.test.mjs`（登记/plan、基线 250 键、S0 0 真死候选、S2 结论 REPORT、红绿日志）先红后绿；红绿日志落 `acceptance/feature-slimming-s2-2026-12-18/`。
- impact-map 规则 `feature-slimming-s2` 登记；`test:changed` / `docs:check` / `docs:reconcile` / `ui:audit:check` / `closeout`；证据落盘；收口后 commit/push。

## 4. 完成语义

S2 收口 = 0 真死候选复算一致、knip 保留面 250 键冻结未变、零删除、基线未下调、门禁全绿；不等于新增清理（无候选即无清理可做），S3/S4 另包推进。

## 5. 收口结果（completed）

- knip 保留面 250 键复核 0 真死候选、`knip-ratchet` PASS；零删除（0 文件删除）、基线不下调（updatedAt 仍 2026-12-17）；冻结项未重开、REST 292 未触碰。
- HK-01 4/4（红 1/4 → 绿 4/4）；`test:changed` 全绿、docs:check 271、closeout 全绿（报告级既有红如实登记）；零产品代码、零新依赖；按 SHA 核对后 commit/push。

G0 永久 maintained · G1 进行中（六序按令推进）。
