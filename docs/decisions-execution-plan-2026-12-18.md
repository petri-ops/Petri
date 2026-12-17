# 裁决与可执行项推进（2026-12-18）

- **工作包**：`DECISIONS-EXECUTION-2026-12-18`（BLOCK 形态 · 单包串行 · 纯文档零产品代码）
- **用户发令**：2026-12-18「先列出可能需要裁决的所有事项并逐项按你的建议明确裁决，不要再确认；随后排除外部条件限制项，把所有能推进的事项全部执行并推完」
- **状态**：`completed`（W0–W4 全部完成；29 项裁决落档；A1/D3 执行；证据 `acceptance/decisions-execution-2026-12-18/`）
- **truthDomain**：`decisions-execution`
- **前置**：`cd326e115`（`blueprint-review-handoff-2026-12-17` 交接文档落档）
- **非目标**：不发版/不打 tag/不上传 Release/不建远端仓/不操作云上/不伪造签名或观感证据；不改产品代码、测试、构建配置；不重开已销号项

## 1. 裁决清单（全部由执行方按推荐默认裁定，无需再确认）

| # | 事项 | 裁决 | 理由 / 处置 |
|---|---|---|---|
| A1 | v0.0.7 发布就绪本地冻结 | **做**（W1） | 打包态 0.0.7 已验证；纯本地文档，零对外动作 |
| A2 | 打 tag / 上传 Release / 对外分发 | **不做** | 对外动作需 owner 发令；本轮禁止 |
| A3 | 签名/公证（证书） | **不做** | 已有裁决「不是硬门」；证书未到位，维持未签名/未公证声明 |
| A4 | 7 仓远端 / npm 发布（G-04） | **不做** | 已裁决不发布，保持 private + pin gate |
| A5 | SEC-1 公网证书替换内部 CA | **不做** | hold；保持内部 CA、不操作云上 |
| A6 | SUS 真人样本投放 | **不做（销号）** | 渠道需外部授权；问卷留库，按 knownLimits 如实登记 |
| A7 | C-26/C-27 judge 预算实验 | **不做** | 前裁决 deferred，维持 |
| B1 | 观感挂账清偿 | **部分已清偿，余项不做** | 观察批 12 条已由 RULING-ABC（10 条 verified）与 UI-699/761 数据态补证覆盖；余下不可达态保持 in_progress，不代签、不补拍 |
| B2 | 主路径 4 入口收敛 | **不做（销号）** | 维持现状；入口不增不减，不翻既有裁决 |
| B3 | UI 实机缺腿组（UI-693/663/595/593/475/482/522） | **不做（本轮）** | 需专用实机 flow/多环境，部分已 verified；与治理批混包会破坏单包串行纪律；如实登记 |
| B4 | UI-650 / UI-468 真实 provider/隧道 | **不做** | 外部条件未到位；保持 unavailable |
| B5 | G0 qualified 视觉诚实红 | **不做** | 11-24 裁决维持不补拍不伪造 |
| C1 | 18 项未跟踪 WIP 处置 | **不做（清单已失效）** | 现读工作区干净，`p0-baseline.txt` 实证所列路径全部 GONE；无未跟踪 WIP 可处置 |
| C2 | 工具契约 2 条删除候选 | **不删（销号）** | 维持 `generate_methods` / `verify_state`，不代删 |
| C3 | 工具按需加载扩展 | **不做（销号）** | 架构裁决：维持 124 全量目录 + 既有 pack/domain 分层 |
| C4 | docs-touch 30 天占比 <30% | **不做（维持观察）** | 不虚构达标；继续 ledger:write 自动化观察 |
| C5 | 17 个大版本依赖升级 | **不升级** | 维持只读评估，不擅改 lockfile |
| C6 | W10-02 accessMode 维度启用 | **不做** | 维持 policy 拒绝制（BLOCK-31） |
| C7 | 7 仓 pin/版本治理 | **保持（已绿）** | 随 closeout 的 7 条 gate 验证 |
| D1 | 主仓重构候选 | **不做** | 无触发信号（同类叠层 ≥2 次 / 第二变体 / 绕过抽象） |
| D2 | shim/binder 退场期限 | **不做（观察）** | 期限 2027-06-30 / v2.0 |
| D3 | 旧蓝图二批清理 + vision §10 口径修订 | **做**（W2） | 纯文档治理，按已有裁决事实机械对齐 |
| E1 | G2 领域包组合正式验收 | **不做** | G1 外部出口未完成，不跳阶段 |
| E2 | Evidence Graph v1 | **不做** | 依赖 E1 / owner 进入 G2 裁决 |
| E3–E6 | G3 自治 / G4 联邦 / G5 生态 / G6 自进化 | **不做** | LATER / RESEARCH / north-star，不进入本轮 |
| F | 明确不做清单（i18n/C-50/Qoder 全量语法/DAG 编辑/worker_threads/C-40/C-EXT-2/L3 等） | **维持不做** | 既有裁决红线，不重开 |

## 2. 波次

| 波次 | 范围 | 验收 |
| --- | --- | --- |
| W0 启动登记 | 本 plan + DOC-REGISTRY active + README/AUDIT-LOG/roadmap/handoff + `p0-baseline.txt` | `docs:check` 绿 |
| W1 发布候选冻结 | `docs/releases/v0.0.7.md` 增「本地发布候选冻结」：变更说明 + 未签名/未公证声明 + 候选清单（DMG sha512/size、build-subject、latest-mac.yml）+ 证据指针 | 与 `acceptance/pkg-rebuild-smoke-2026-12-17/` 对账一致；不打 tag/不上传 |
| W2 蓝图二批清理 | vision §10/§11 口径修订；G1 六序剩余 3 项并入 remaining-work-plan；pending-work-backlog active→reference；stage-34/RS 旧计划加退役注记；charter 指针同步；registry 同步 | `docs:check` / `docs:reconcile` 绿 |
| W3 裁决台账回写 | 上述全部裁决写入 `remaining-work-plan`（新增裁决段）+ `blueprint-review-handoff`（新增执行裁决附录）+ 证据 REPORT；外部项按 knownLimits 登记 | 裁决 #1–#29 全部有落点 |
| W4 门禁 + 收口 | 契约测试 + impact-map 规则 + closeout + 六件套回写 + commit/push | closeout 全绿（报告级既有红如实登记） |

## 3. 完成语义

- **本包完成** = 全部裁决有文字落点 + A1/D3 落地 + 其余不做项销号/维持登记；不等于 G1 资格完成（SUS、真机六格、签名等外部项按裁决不做，如实登记）。
- 任何后续若外部条件到位或 owner 改判，按既有治理重新立项，不在本包内自动重启。

G0 永久 maintained · G1 进行中（六序按令推进）。

## 4. 收口结果（completed）

- W0–W4 全部完成：29 项裁决逐项裁定并落档；A1 v0.0.7 本地发布候选冻结（不打 tag/不上传/不对外）；D3 旧蓝图二批清理（vision §10/§11、G1 六序 3 项并入、backlog 降级、stage-34 注记、charter 指针）；其余按不做/维持现状/knownLimits 销号。
- 契约测试 `test/decisions-execution.test.mjs` 5/5 PASS；impact-map 规则 `decisions-execution`；`docs:check` 267 PASS；`docs:reconcile` 0 候选/0 issues；`closeout` 全绿（报告级既有红如实登记）。
- 完整收尾见 `acceptance/decisions-execution-2026-12-18/REPORT.md`。

G0 永久 maintained · G1 进行中（六序按令推进）。
