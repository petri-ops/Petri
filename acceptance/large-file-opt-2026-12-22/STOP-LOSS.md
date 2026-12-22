# LARGE-FILE-OPT Wave-2 收尾止损（2026-12-22）

- **决策**：owner 2026-12-22「Wave-2 收尾止损 开整」→ wave-2 收尾，剩余 4 个 C 类单巨型函数止损接受（不拆）；不再单独开波。
- **终态**：基线 128 个 >500 行文件 = 拆分 26 + 止损接受 4 + CSS 保留 23 + 观察 75；待后续波次 0。
- **零产品代码**：本包只更新台账/证据/交接文档；无行为改动、无新依赖。

## 1. 止损接受清单（4 个，均 >700 行）

| 行数 | 文件 | 函数/形态 | 止损理由 |
| ---: | --- | --- | --- |
| 1037 | `src/main.js` | Electron 启动 bootstrap，`main()` 单巨型函数 | 启动时序/生命周期/窗口与 IPC 注册耦合，拆分需先建启动行为测试与阶段边界 |
| 972 | `server/agent-runner.js` | `runAgentLoop` 单巨型函数 | 循环状态/闭包集中，无自然模块缝；机械抽取易改行为 |
| 959 | `server/loop-orchestrator.js` | `runLoop` 单巨型函数 | 同上；与 agent-runner 交互面大 |
| 912 | `server/mcp/registry/run-plugin-script.js` | `_runPluginScript` 单巨型函数 | 步骤强耦合（解析/校验/执行/结果），抽取需先定阶段边界 |

## 2. 为什么止损

1. **收益仅维护性**：26 个机械可拆文件已全部拆到 <700 行（wave-1 11 + wave-2a 2 + wave-2b 11 + wave-2c 2），大文件体积/维护性主要矛盾已缓解。
2. **成本/风险显著更高**：余下 4 个是单巨型函数，不是可按顶层声明搬运的模块；拆前需先补行为测试/阶段边界，拆后仍要维持闭包状态与调用顺序，回归风险与验证成本高。
3. **止损线口径**：与 CODE-VOLUME Phase 1 一致——投入产出不成立即停，不为达标做高风险改造。

## 3. 不做什么

- 不为这 4 个文件单独开 wave-3 / 续波。
- 不把 4 个文件改小后写回台账假装清零；台账如实标 `stop-loss`。
- 不动 CSS 保留 23 个、观察 75 个（维持既有口径）。

## 4. 复访条件

- 后续功能需求触及这 4 个文件的核心流程时，随该功能包按需抽取（先行为测试/阶段边界，再抽 helper），不单独开波。
- 若未来建立对应行为测试基线，可重新评估是否拆；评估前维持现状。

## 5. 验证

- 台账：`LEDGER.md` / `LEDGER.json.gz`（`scan.mjs` 重跑：splitDone 26 / stopLoss 4 / remaining 0 / cssKept 23 / observed 75）。
- HK-01：`test/large-file-opt-2026-12-22.test.mjs` 5/5 PASS（计数对账 + 4 止损文件保持 >700 + STOP-LOSS 证据在场）。
- 门禁：`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `npm run closeout` 全绿（完整输出见 `closeout-w2-closeout.txt.xz`）。
- 零产品代码、零新依赖、零行为改动。
