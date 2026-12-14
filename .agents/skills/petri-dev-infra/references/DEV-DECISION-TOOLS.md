# DEV-DECISION-TOOLS — 开发时决策建议工具（canonical · G7）

> 建议器/评判器：增量附加、只加不减、低置信/降级=零建议或放行；不得减少任何静态门禁（impact-map 下限/收口链）。
> 透明标签 `jev×N` 与「只标真实使用」口径见 `AGENTS.md` §"Skill 使用透明度"。

## 主动行使纪律

下表时点**到点即跑**，不需用户提醒；结果（含零建议）如实附在交付/收口说明。确定性优先（uiAudit 硬规则、impact-map 下限、L1/L2 归因），Jev 只处理语义残差；按改动面喂（混批稀释置信）。零建议/降级非故障，也不跳过静态下限；每次调用落 `decision_log`。

## 时点表

| 时点 | 命令 | 作用 |
| --- | --- | --- |
| 规划定向测试前 | `npm run test:suggest -- --supply=cloud` | impact-map 下限之上追加测试域 |
| 台账回写前 | `npm run doc:suggest -- --supply=cloud --context "<改动说明>"` | 提示漏回写的 canonical 文档 |
| 测试失败归因 | `node scripts/block114-failure-triage.mjs <failures.json> -o report.json` | L1 指纹/L2 环境词表（零模型）→ L3 Jev 语义残差；低置信=needs_human |
| 收口/交接建议前 | `npm run next:suggest -- --supply=cloud --context "<收口摘要+队列>" --candidates "Q7|Q4b|…"` | 只选**一个**建议（禁「或」式多选；不可用按候选首个兜底并标注） |
| 收口声明/关键结论前 | `npm run output:judge -- --transcript <conv.jsonl> [--probe 3]` 或 `--request … --output … [--reference …] [--goals "a;b"]` | 三态 PASS/RETRY/ESCALATE，fit 0–4+忠实性+目标完备性；`--probe k`(<2/3=unstable) |

## 供给与观测

- **agent 调用固定 `--supply=cloud`**：读 `.petri-dev-user-data/` key 直连 Jev 云（只读不回显）——唯一有校准证据的供给；`--supply=file` 随 `data/decision-config.json`（现状恒零建议，安全静默）。
- 配不出（exit 3 缺 key / 451 / timeout）：按 `JEV-CLOUD-PROVISIONING.md` 症状表诊断。Laya 不可采纳是证据裁决（0.3.5 最优精度 0.45 vs 门 0.80），翻盘需重校准。
- 观测：`npm run decision:session`、`npm run decision:report [-- --hours=24|--since=日期]`（接点×调用量/延迟/降级/token 成本）；`below_threshold`/零建议=置信不足非故障，doc:suggest 建议给 `--context`。

## 红线

1. 建议只附加：不许因零建议跳过 impact-map 下限、收口门禁或回写纪律。
2. 阈值与门控证据绑定（`helpers/decision-thresholds.js`）：改 θ 必先重校准，「Laya 不可采纳」翻转同样需新证据。
3. key 只在 gitignored `.petri-dev-user-data/`，不回显不入仓。
4. 语料/校准脚本改动=接点证据失效，须重跑校准并同步注册表。
5. **评判门不替代执行真相**：功能准确性唯一裁决=测试/门禁/flow；无 reference 泛判只观测不门控；降级=fail-open。
6. 阈值附近单次判定加 `--probe 3`（轮间波动实测在案）。
