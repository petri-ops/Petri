# DECISIONS-EXECUTION-2026-12-18 收口报告 — 裁决与可执行项推进

- 基线：`cd326e115`（`blueprint-review-handoff-2026-12-17`）；工作包 plan `docs/decisions-execution-plan-2026-12-18.md`
- 范围：用户发令「逐项按建议明确裁决、不再确认；排除外部条件项后全部执行推完」；纯文档零产品代码
- 证据：`acceptance/decisions-execution-2026-12-18/`（`p0-baseline.txt`、`REPORT.md`、`closeout-summary.txt`）

## 1. 裁决结果（29 项，全部落档）

| 组 | 裁决 | 落点 |
| --- | --- | --- |
| A 发布对外 | **仅 A1 做**：v0.0.7 本地发布候选冻结；A2 发布/tag/Release、A3 签名公证、A4 7 仓远端、A5 SEC-1、A6 SUS 投放、A7 judge 预算全部**不做** | plan §1；`docs/releases/v0.0.7.md` 冻结段；`docs/remaining-work-plan-2026-11-23.md` 2026-12-18 裁决台账 |
| B 体验观感 | B1 观察批 12 条已由 RULING-ABC（10 verified）+ UI-699/761 数据态补证覆盖，余项不代签；B2 主路径 4 入口维持现状；B3 UI 实机缺腿组本轮不做；B4 隧道/provider 不接；B5 G0 视觉诚实红维持 | 同上 + `docs/blueprint-review-handoff-2026-12-17.md` §六 |
| C 工程遗留 | **C1 清单已失效**（工作区干净、所列路径 GONE，零处置）；C2 工具契约 2 条不删；C3 按需加载不做；C4 docs-touch 维持观察不宣称达标；C5 依赖不升级；C6 accessMode 不启用；C7 pin 治理保持已绿 | `p0-baseline.txt` 实证；remaining-work-plan 裁决台账 |
| D 架构治理 | D1 主仓重构无触发不做；D2 shim 期限观察；**D3 旧蓝图二批清理做**（W2） | vision/charter/pending-work-backlog/stage-34 正文 + registry |
| E 阶段推进 | E1 G2 验收 / E2 Evidence Graph v1 不做（G1 外部出口未完、不跳阶段）；E3–E6 G3–G6 维持 LATER/RESEARCH/north-star | remaining-work-plan 裁决台账 |
| F 红线 | 维持不做：i18n、C-50、Qoder 全量语法/DAG 编辑/worker_threads/C-40、C-EXT-2、L3 进程级控制等 | 原 canonical 不动 |

## 2. 实际执行（W1 + W2）

### W1 · v0.0.7 本地发布候选冻结

`docs/releases/v0.0.7.md` 新增「本地发布候选冻结」段：

- **变更说明**（相对 v0.0.5）：7 仓 19 包抽离、Harness v2 / 记忆治理 / 工具契约 2.0 / 成本账本 / 信任产品化 / Pack SDK+3 标杆包 / Learning loop / 运行时热更新与自进化 / UI 观感验收 / 更新回滚与瘦身。
- **候选清单**：mac arm64 DMG 224,745,196 B、sha512 `6Y+PV8D…Fmng==`；`latest-mac.yml` 0.0.7 对齐；build-subject darwin/arm64/0.0.7、sourceCommit `5137764b5`；packaged smoke 68 步 + hotswap 8 步 + self-evolve 6 步证据指针；UI-767 打包态 10/10。
- **knownLimits**：签名/公证不做、SEC-1 keep 内部 CA、SUS 不投放、真机六格不做、隧道/provider 不接、7 仓远端不发布；对外动作需 owner 新发令。
- **未做**：不打 tag、不上传 Release、不建远端、不操作云上。

### W2 · 旧蓝图二批清理

| 文件 | 修改 |
| --- | --- |
| `docs/scientific-intelligence-os-vision.md` | §10 G1 状态改为「外部动作与发布就绪待发令」；RS 资格出口标销号；过渡映射表序列 4 改「已销号」；G2 状态注明 Pack SDK/3 标杆包已提前交付、Evidence Graph v1 未建；G1 并行轨补 L3 终裁撤销；G5 补商店面退役/远程市场 deferred；§11 阶梯归属同步 2026-12-18 口径 |
| `docs/remaining-work-plan-2026-11-23.md` | 新增 2026-12-18 裁决台账：G1 六序剩余 3 项并入、外部项销号、工程遗留裁决、阶段推进裁决、C 类旧登记刷新 |
| `docs/pending-work-backlog.md` | registry active → reference（历史快照不再作当前队列） |
| `docs/stage-3-4-execution-runlist.md` | 新增完成注记：13 包全收口、整波授权语义已消耗 |
| `docs/petri-master-charter.md` | 产品阶段指针改指 `remaining-work-plan`，历史六序仅作追溯 |
| `docs/blueprint-review-handoff-2026-12-17.md` | 新增 §六 执行裁决附录（29 项裁决落点） |
| `docs/DOC-REGISTRY.json` | 新工作包登记；vision/stage-34/backlog/handoff 状态与 notes 同步；coverage 267 |

## 3. 收尾

- **整体**：29 项需裁决事项全部按推荐默认裁定并落档；可执行的 A1/D3 已推完；其余按「不做/维持现状/如实登记」销号，无悬空待确认项；G0 永久 maintained 不变。
- **遗留**：外部条件（签名证书、域名、SUS 渠道、真机窗口、隧道/provider、7 仓远端、对外发布）按裁决不做且已在 `v0.0.7.md` 与裁决台账登记；日后条件到位或 owner 改判，按治理重新立项。观感不可达态维持 in_progress 零代签；G2/Evidence Graph v1 等阶段项未启动。
- **不建议重开**：RS 资格链、L3 进程级控制、远程市场、i18n 等已销号或 ⛔ 红线项。

G0 永久 maintained · G1 进行中（六序按令推进）。
