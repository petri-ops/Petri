# DEV-DECISION-TOOLS — 开发时决策建议工具（canonical · G7）

> 建议器/评判器：增量附加、只加不减、低置信/降级=零建议或放行；不得减少任何静态门禁（impact-map 下限/收口链）。
> 透明标签 `jev×N` 与「只标真实使用」口径见 `AGENTS.md` §"Skill 使用透明度"。

## 按需可选（opt-in）纪律

Jev 建议器/评判器**默认不强制日常每步触发**：确定性门禁（`impact-map`、`docs:check`、`ui:audit:check`、L1/L2 归因）与主模型自身推理优先。仅在以下高价值场景按需运行，结果（含零建议/降级）如实记录：

- 失败归因遇到 L1/L2 无法定性的语义残差；
- 离线回归评测或关键收口声明需 `output:judge` 抽检；
- owner 显式要求跑建议器对比。

零建议/降级非故障，也不跳过静态下限；调用时落 `decision_log`。

## 可选命令

| 场景 | 命令 | 作用 |
| --- | --- | --- |
| 规划定向测试（可选） | `npm run test:suggest -- --supply=cloud` | impact-map 下限之上追加测试域建议 |
| 台账回写核漏（可选） | `npm run doc:suggest -- --supply=cloud --context "<改动说明>"` | 提示可能漏回写的 canonical 文档 |
| 测试失败归因 | `node scripts/block114-failure-triage.mjs <failures.json> -o report.json` | L1 指纹/L2 环境词表（零模型）→ L3 Jev 语义残差；低置信=needs_human |
| 交接候选排序（可选） | `npm run next:suggest -- --supply=cloud --context "<收口摘要+队列>" --candidates "<候选1>\|<候选2>"` | 只选**一个**建议（不可用按候选首个兜底并标注） |
| 关键结论/评测抽检（可选） | `npm run output:judge -- --transcript <conv.jsonl> [--probe 3]` 或 `--request … --output … [--reference …] [--goals "a;b"]` | 三态 PASS/RETRY/ESCALATE，fit 0–4+忠实性+目标完备性；`--probe k`(<2/3=unstable) |

## 供给与观测

- **agent 调用固定 `--supply=cloud`**：读 `.petri-dev-user-data/` key 直连 Jev 云（只读不回显）——唯一有校准证据的供给；`--supply=file` 默认落 `.petri-dev-user-data/data/decision-config.json`（原仓根 `data/decision-config.json` 已于 `ROOT-LAYOUT-2026-12-22` 归档至 `acceptance/root-layout-2026-12-22/archive/decision-config.json`）。
- 配不出（exit 3 缺 key / 451 / timeout）：按 `JEV-CLOUD-PROVISIONING.md` 症状表诊断。Laya 不可采纳是证据裁决（0.3.5 最优精度 0.45 vs 门 0.80），翻盘需重校准。
- 观测：`npm run decision:session`（取本轮增量与累计调用计数）；`below_threshold`/零建议=置信不足非故障，`doc:suggest` 建议给 `--context`。

## 红线

1. 建议只附加：不许因零建议跳过 impact-map 下限、收口门禁或回写纪律。
2. 阈值与门控证据绑定（`server/helpers/decision/decision-thresholds.js`）：改 θ 必先重校准，「Laya 不可采纳」翻转同样需新证据。
3. key 只在 gitignored `.petri-dev-user-data/`，不回显不入仓。
4. 语料/校准脚本改动=接点证据失效，须重跑校准并同步注册表。
5. **评判门不替代执行真相**：功能准确性唯一裁决=测试/门禁/flow；无 reference 泛判只观测不门控；降级=fail-open。
6. 阈值附近单次判定加 `--probe 3`（轮间波动实测在案）。
