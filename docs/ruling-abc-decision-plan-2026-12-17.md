# RULING-ABC-DECISION：UI-OBSERVATION-BATCH 12 条偏好裁决落地（2026-12-17）

- **工作包**：`RULING-ABC-DECISION-2026-12-17`（BLOCK；承接 UI-OBSERVATION-BATCH-2026-12-17）
- **用户发令**：2026-12-17「行」（批准一次性裁决材料 A1+B1+C1）
- **状态**：`completed`（2026-12-17 收口；10 条按批准标准翻 verified，2 条数据态不可达保留）
- **truthDomain**：`ruling-abc-decision`
- **依据**：`acceptance/ui-observation-batch-2026-12-17/RULING-MATERIAL.md`；偏好 canonical `docs/user-preferences-codification.md`（2026-11-20 定稿）
- **批准标准**：A1 失败/降级给真实原因+下一步；B1 沿用文字少/默认收敛/列宽克制/少线条通则；C1 红绿灯正常态可见/最大化隐藏 + 开关勾选即生效
- **范围**：UI-697/699/726/734/740/741/742/746/757/758/760/761 共 12 条，按批准标准补实机判据与证据，能过则翻 verified，不能过如实保留
- **非目标**：不改功能语义/交互契约；零新依赖；不触碰三独立仓；不外推 G1+
- **完成语义**：12 条逐条有判据+证据+处置；closeout 31/31 + docs/ui 门禁全绿；无证据不翻 verified。G0 永久 maintained · G1 进行中（六序按令推进）。

## 进度记录
- 2026-12-17：**启动**（用户回「行」批准 A1+B1+C1）；按批准标准逐条补证。

- 2026-12-17：**完成（收口）**——离屏 flow 13/13 断言；UI-697/726/734/740/741/742/746/757/758/760 翻 verified；UI-699（长列表数据态）、UI-761（updater releaseNotes/回滚态）保留 unavailable；A1 文案单源修 3 处裸 fetch 错误（3 tests）；证据 `acceptance/ruling-abc-decision-2026-12-17/`。G0 永久 maintained · G1 进行中（六序按令推进）。
