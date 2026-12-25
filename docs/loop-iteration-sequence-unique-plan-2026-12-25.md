---
capability: loop-iteration-sequence-unique
status: completed
goal: 修复 loop_iterations 在 (loop_run_id, sequence) 唯一约束上抛 UNIQUE constraint failed 导致侧边聊天 SSE 报错中断的问题，使同一 loop run 的 iteration 落库不再因序号重复而失败。
acceptance:
  - persistLoopIteration 对 (loop_run_id, sequence) 冲突有原子兜底（重分配或幂等），不再抛 UNIQUE constraint failed。
  - 非终态 loop run 复用场景下 sequence 接续不撞号。
  - 回归测试覆盖「同 run 撞号 / 取消后复用 run / 同会话双写入方」三类场景，且负测恢复旧行为判红。
  - 定向测试 + docs:check + test:changed 绿；现有 loop 测试不回归。
reopen: 同会话两个 loop 的语义冲突（侧聊内嵌面板与独立窗共用会话 id）不在本包；kernel 侧 sequence 生成语义若需重构另行裁决。
---

# LOOP-ITERATION-SEQUENCE-UNIQUE-2026-12-25 — loop_iterations 序号唯一约束冲突修复

> 状态：**completed**（2026-12-25 收口）：`server/db/loop-ledger.js` `persistLoopIteration` 事务内原子重分配 `MAX(sequence)+1` + 同 `iteration_id`/同 `hash` 幂等 + 跨进程 `UNIQUE` 最多 3 次重试；`server/routes/harness/loop.js` `POST /api/loop/iterate` 校验与写入收敛同一 `db.transaction`；回归 `test/loop-iteration-sequence-unique.test.mjs` 5/5（含负测），定向 67/67、ESLint 0/0、`gate:checkjs` 1635/1635。未改表结构/约束/前端/kernel 仓，0 新依赖。

## §1 立项依据

用户实测：侧边聊天报错

```
Error: UNIQUE constraint failed: loop_iterations.loop_run_id, loop_iterations.sequence
  at _dispatchSseEvent (src/components/copilot/copilotClient/agentTaskStream.ts:385)
  at _handleSseEvent (...:350) → subscribeAgentTaskOnce (...:289) → streamChatViaTask (copilotClient.ts:58)
```

报错是后端 SSE `error` 事件被前端 `agentTaskStream` 原样透出，不是侧聊 UI 缺陷。

根因链（现读源码，2026-12-25）：

1. `server/db/schema.js:134-149`：`loop_iterations` 表声明 `UNIQUE(loop_run_id, sequence)`。
2. `server/db/loop-ledger.js:248 persistLoopIteration`：先按 `iteration_id` 做不可变校验（:258 抛 `loop_iteration_immutable`），再 `INSERT ... ON CONFLICT(iteration_id) DO NOTHING`（:267）——**对 `(loop_run_id, sequence)` 冲突无任何兜底**。同一 `loop_run_id` 下出现「`iteration_id` 不同、`sequence` 相同」时，`ON CONFLICT` 接不住，SQLite 直接抛约束错误。
3. sequence 不是 DB 原子分配（如 `MAX(sequence)+1`），由调用方（kernel loop：`vendor/kernel-adapters/loop/run-persistence.js`，符号链接指向 `petri-kernel` 仓）按内存计数给定。
4. `server/db/loop-ledger.js:226 getActiveLoopRunForConversation`：非终态（planned/running）run 会被下一次运行复用；若上一轮未写终态（取消分支跳过终态落库），复用同一 `loop_run_id` 且 sequence 从 1 重数 → 撞已存在 iteration。
5. 潜在第二写入方：`server/helpers/agent-fallback.js:184 runAgentLoop({ ... parentLoopRunId: null })` 为同一会话另起 loop；侧聊内嵌面板与独立侧聊窗共用 per-project 会话 id 时两边同会话并发。
6. `server/routes/harness/loop.js:79-84`：`targetSeq` 顺序校验在 `db.transaction` 之外，先查后写存在竞窗。

同类问题在 `task_events` 已有先例修复：`server/agent-task-store.js`（BLOCK-450）用「原子 `MAX(seq)+1` 重分配 + 重试」兜底；`loop_iterations` 没有这层兜底。

## §2 范围

- `server/db/loop-ledger.js`：`persistLoopIteration` 增加 `(loop_run_id, sequence)` 冲突兜底（对齐 `agent-task-store.js` 的原子序号分配 + 重试形态）；`getActiveLoopRunForConversation` 复用非终态 run 时接续下一个可用 sequence（或在不接续时拒绝复用）。
- `server/routes/harness/loop.js`：`targetSeq` 校验与写入收敛到同一事务 / 改为 DB 原子分配后校验。
- 跨仓（仅当根因落在 kernel 侧 sequence 分配）：`petri-kernel` 仓 `kernel-adapters/loop/run-persistence.js` 的 sequence 接续修正，按 `kernel-repo.pin.json` 记录 pin 变更、独立提交。
- 新增回归测试 `test/loop-iteration-sequence-unique.test.mjs`：①同 run 不同 iteration_id 撞 sequence → 原子重分配或幂等，不抛约束错误；②取消后复用非终态 run → sequence 接续不撞号；③同会话双写入方并发（mock 双 runAgentLoop）→ 不丢 iteration、sequence 连续唯一；④负测：恢复旧行为判红。
- `test/impact-map.json`：补映射。

## §3 非范围

- 不改 `loop_iterations` 表结构/迁移，不删 `UNIQUE(loop_run_id, sequence)` 约束。
- 不改前端 `agentTaskStream.ts` 错误展示（仅验证其如实透出）。
- 不改侧聊会话 id 方案（`sideChatConvKey`）与双窗并发语义。
- 不重做 loop 状态机/取消语义；不新增依赖；不碰 UI 台账（零 UI 呈现变化）。

## §4 验收

- 上述四类回归测试全绿，且**负测**：恢复旧行为时判红。
- 定向 `node --test test/loop-iteration-sequence-unique.test.mjs` 绿。
- 既有 loop 测试（`test/loop-durability.test.mjs`、`test/loop-agent-integration.test.mjs`、`test/loop-controller-integration.test.mjs`）不回归。
- `npm run docs:check`、`npm run test:changed`（影响面）绿。
- 复现场景不再出现 `UNIQUE constraint failed: loop_iterations.loop_run_id, loop_iterations.sequence`。

## §5 门禁

`node --test test/loop-iteration-sequence-unique.test.mjs`、`npm run docs:check`、`npm run test:changed`、`npm run hygiene:check`。

## §6 风险

- 重分配 sequence 会改调用方给定的序号：需确认 iteration 的 hash/decision/evidence 引用不依赖固定 seq 语义。
- `vendor/` 为指向 `../petri-kernel` 的符号链接，本仓工具策略拒绝读取（`symlink_escape`）：开工第一步必须先核对 `kernel-repo.pin.json` 与 kernel 侧 sequence 分配实现；若需改 kernel，按 pin 流程升级并在本包登记。
- 复用 run 接续 sequence 必须与 kernel 侧生成逻辑一致，否则双写仍可能撞号——因此 DB 层原子兜底是必需项，不依赖调用方自觉。
- 侧聊双窗并发是用户态诱因：DB 兜底后仍可能语义上两个 loop 同会话打架，列为 reopen。

## §7 DoD

修复 + 回归测试 + 台账回写（AUDIT-LOG / registry → completed）+ 显式路径提交；开工前补 `WORK-PACKAGE-LAUNCH-CHECKLIST.md` 全项。
