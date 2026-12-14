# UPG-P0-02 指令与治理减重（2026-12-15）

> 轻量包 · plan = `docs/product-upgrade-plan-2026-12-14.md` §4 UPG-P0-02 + AUDIT-LOG 条目。
> 接续执行：前序会话启动的 WIP 在 2026-12-15 00:39 停止；本轮接续完成审计补回、体量压降、证据与 canonical 回写、closeout。
> 基线：`acceptance/upgrade-2026-12-14/baseline.json`（2026-12-14）；本包证据目录 `acceptance/upgrade-2026-12-14/`。

## 1. 交付物

| 交付 | 位置 | 说明 |
| --- | --- | --- |
| 指令压降 | `AGENTS.md` + `.agents/skills/**/*.md`（40 文件） | **156,716 → 59,770 字符**（-61.9%）；红线词 **216 → 101**（-53.2%）；行数 2,571 → 1,099；`.md` 文件数不变（40） |
| 规则唯一 canonical + 指针 | 7 组重复规则（G1–G7） | 每组唯一 canonical；其余承载点改指针；细则见 `UPG-P0-02-RULE-PARITY.md` |
| 规则保全对照表 | `acceptance/upgrade-2026-12-14/UPG-P0-02-RULE-PARITY.md` | R01–R28 + S01–S03 + P01–P29；原承载点/唯一 canonical/指针化承载点逐条映射 |
| 机器门禁（HK-01） | `test/upg-p0-02-instruction-slimming.test.mjs` | 6 项断言：体量/7 组指针/对照表/ledger 可复现/docs-touch 监控/机器锚点与漂移 |
| 六件套回写自动化 | `scripts/ledger-write.mjs`（`npm run ledger:write`） | 只读计算 + 单一 ledger 摘要（head/branch/date/指令体量/docs-touch/证据清单 + roadmap/handoff/AUDIT-LOG 回写字段）；两次运行逐字节一致 |
| 写放大监控 | `scripts/docs-touch-monitor.mjs`（`npm run docs:touch:monitor`） | 30 天滑动窗口、目标 <30%、历史 jsonl、`--check` 防回退 |
| 影响图 | `test/impact-map.json` | 新规则 `upg-p0-02-instruction-slimming`（AGENTS/skills/两脚本/门禁测试/证据目录），`test:changed` 可选中 |
| 回写 | plan / roadmap / handoff / AUDIT-LOG / repair-roadmap | UPG-P0-02 翻 completed；下一步 P0-03；W4-07/W4-11 状态对账 |

## 2. 前后对照（现读）

| 指标 | 2026-12-14 基线 | 2026-12-15 收口 | 变化 |
| --- | ---: | ---: | ---: |
| 指令文件 | 40 | 40 | 0 |
| 指令字符 | 156,716 | **59,770** | **-61.9%**（目标 ≤60,000） |
| 红线词（必须/不得/禁止/红线） | 216 | **101** | **-53.2%** |
| 指令行数 | 2,571 | 1,099 | -57.3% |
| docs-touch（30 天） | 537/763 = 70.38% | 525/745 = 70.47%（since 2026-11-15） | **目标 <30% 未达**；已建基线与历史（1 条），转后续观察 |
| 新依赖 | — | **0** | — |

> docs-touch 口径：窗口随日期前移一天（基线 since 2026-11-14；本轮 since 2026-11-15），两个数不可直接当升降；**本轮未形成下降趋势，不宣称达标**。

## 3. 规则保全与接续审计修正

按 `$petri-code-review` 七维自查 + 独立只读审计（对比 HEAD 与工作树删减，逐条核对对照表）发现并修正：

### P1（审计确认的裁决/红线丢失，已补回）

1. **`petri-css-theme/SKILL.md`**：补回用户裁决 2026-11-03 的 §5 布局层修改（重构不追加/单一真源/四块几何量测/规则数阈值）、用户裁决 2026-11-04 的 §6 卡片高度链路（链路完整/禁固定高度/活 DOM 换算/自查问句/视口≈内容区 ≥0.8 实机断言）、§2.6 页头标准件（`.backBtn` 单一真源/页面级不放关闭钮）。对应 P11 扩展。
2. **委派禁区**：`templates/delegation-contract.md` 补回「需求含糊、破坏性、安全敏感、治理裁决、紧密耦合或需跨模块架构判断不委派」。

### P2（建议补，已按最小语义补回/登记）

- 用户偏好 canonical：恢复完整裁决语义（emoji/中英混排/标题按钮/审美/交互/工程/三种保留情况/人眼台账自动化等），补 `docs/user-preferences-codification.md` 指针；`dev Electron 边界内 verified` / `packaged 边界内 verified` 证据等级补回阶段口径。
- 代码质量：补回 `quality:knip:check` 逐键棘轮（`test/knip-baseline.json`，新增即红）、`quality:knip`/`quality:baseline` 只读报告、`quality:arch` R1–R5 指针、新违规三分类。
- 运维纪律：补回 auto-sync 四纪律（拉自动推不自动/分叉只登记 events/脚本禁写 AUDIT-LOG/会话启动对账）、dev 栈三面齐与黑屏恢复/cwd 陷阱、push 失败降级、AUDIT-LOG 处理闭环。
- 其他：TASK-FORM 分轨线不在前后端；调试引用全 URL 深链/跨模型复核声明；评审不橡皮图章、能量化就量化、自评与评审同标准。
- 漂移登记：OpenCodeReview（ocr）可选评审节退役（现流程未使用/未装，如需接入另立票）；auto-sync 长文与 dev 栈长文压缩后留脚本头注释为运行细则；六序现状等状态性描述删除（状态只活在 canonical）。
- 对照表指针真值修正：R23（governance→PRODUCT-PRINCIPLES）、R25（POSTMORTEM→governance）、R28（DEV-DECISION→AGENTS）、S01（AGENTS→governance）已补指针；对照表同步扩展。

### 取舍说明（透明度）

- 为满足 ≤60,000 字符，`aesthetic-atlas` 11 文件由 12,665 压缩至 7,034 字符（保留所有原则/表/可检规则，删展开例证与重复解释）；非治理红线，若需恢复展开版可另开包回填。
- 其余指令压缩以「删例证/合并同义句/指针化」为主；所有用户裁决级语义与红线按 P01–P29 逐条保留。

## 4. HK-01 与门禁

- 接续起点：前序 WIP 在 62,248 字符、HK-01 2 项红（体量 + G4 指针缺；G2/G5 已由前序修复）；审计另发现 2 处 P1。
- 修复后：`node --test test/upg-p0-02-instruction-slimming.test.mjs` **6/6 pass**（体量 59,770 ≤ 60,000、7 组指针齐全、对照表通过、ledger 两跑一致、docs-touch 监控通过、机器锚点保留）。
- 快速门禁：`docs:check` PASS（686）· `ui:audit:check` PASS（670）· `hygiene:check` PASS · `skills:check` PASS（14 内置 Skill）· `docs:reconcile` 0 手工候选 / 0 validation issues。
- **closeout 复盘（如实）**：
  1. 首轮：`gate:tracked-consistency` 红——本包新增脚本/测试/对照表尚未入库；显式 `git add` 本包文件后消除（未触碰既有未跟踪 WIP）。
  2. 次轮：`test:changed` 命中既有 `test/block520-p0-observability.test.mjs` OB-004 写序 flake（`second`/`first` 顺序翻转；单跑 4/4 绿；由既有未跟踪 WIP `acceptance/harness-observability/L3-PROCESS-RESTART-BOUNDARY.md` 触发，非本包改动面）。
  3. 复跑：**closeout PASS**（27 项摘要：25 PASS + 2 SKIPPED；`gate:arch-cycles` / `quality:arch` 域不相交跳过，不算 PASS；报告级 `quality:perf` / `quality:ear` 既有红，与 P0-01 基线一致）。`test:changed`（通过轮）changed=157 / nodeTests=57 / frontendTests=1 / syntax=6；Node 383 tests = 382 pass / 1 skip / 0 fail。
- 证据：`UPG-P0-02-RULE-PARITY.md`、`ledger-summary.json`、`docs-touch-report.json`、`docs-touch-history.jsonl`、本文件。

## 5. 环境与复现命令

```bash
node --test test/upg-p0-02-instruction-slimming.test.mjs
node scripts/ledger-write.mjs --date 2026-12-15 --out acceptance/upgrade-2026-12-14/ledger-summary.json
node scripts/docs-touch-monitor.mjs --date 2026-12-15
npm run docs:reconcile
npm run docs:check
npm run ui:audit:check
npm run hygiene:check
npm run closeout
```

## 6. 范围守住

- 0 新依赖；未改产品代码/UI 呈现/观感状态（UI 台账零改动、零代签）；未触碰 G1+（Provider/公证/GA/远程发布）。
- 不删历史、不重写 Git 历史；既有未跟踪 WIP 零触碰；仅显式路径提交本包文件。
- 用户偏好 canonical 段为**恢复完整裁决语义 + 补指针**，未新增/放宽用户裁决；该段增删仍须用户显式裁决。
- 长期指标诚实挂账：docs-touch 30 天 70.47% > 30% 目标，未形成下降趋势；已交付监控与历史，后续包持续观察。
