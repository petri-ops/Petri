# UI-OBSERVATION-BATCH：观感挂账集中预审（2026-12-17）

- **工作包**：`UI-OBSERVATION-BATCH-2026-12-17`（BLOCK 形态；承接 UPG-P0-05 deferred 10 + UPG/P1/P2/SELF-EVOLVE 近期 in_progress 6）
- **用户发令**：2026-12-17「开工这次搞定」
- **状态**：`completed`（2026-12-17 收口；4 条按实机判据翻 verified，12 条缺标准/特定实机态保留并出一次性裁决材料）
- **truthDomain**：`ui-observation-batch`
- **依据**：`docs/user-preferences-codification.md`（2026-11-20 定稿偏好 canonical）、`AGENTS.md` §用户偏好 G2 观感零代签+偏好预审闭环、`acceptance/upgrade-2026-12-14/UPG-P0-05-LEDGER-DISPOSITION.json`、`docs/ui-productization-audit.md`
- **非目标**：不改功能语义/交互契约/路由/IPC/后端；不加依赖；不代签无标准条目；不触碰三独立仓；不外推 G1+
- **范围**：对 `UI-697/699/726/734/738/740/741/742/746/747` 与 `UI-757/758/759/760/761/763` 共 16 条做实机截图 + 逐条判据 pass/fail；能按已定稿偏好闭环的呈现面问题就地修；无标准的条目保留状态并出一次性裁决材料
- **验收**：每条 pass 有截图/断言证据与标准原话；fail 有具体原因与下一步；台账逐条写判据/证据；`closeout` 31/31 + docs/ui 门禁全绿

## 完成语义
16 条逐条完成「判据+证据+处置」即 completed；凡未取得偏好标准的条目只可标记 deferred/in_progress，不翻 verified。G0 永久 maintained · G1 进行中（六序按令推进）。

## 进度记录
- 2026-12-17：**启动**（用户发令「开工这次搞定」）；离屏测试实例 + 偏好预审闭环，逐条过账。

- 2026-12-17：**完成（收口）**——离屏 CDP 9223 flow 17/17 断言；UI-738/759/747/763 翻 verified（有截图+判据+偏好原话/通用标准）；UI-697/699/726/734/740/741/742/746/757/758/760/761 保留原状态并出 `RULING-MATERIAL.md` 一次性裁决；UI-738 根因（CSS 特异性覆盖）已修。G0 永久 maintained · G1 进行中（六序按令推进）。
