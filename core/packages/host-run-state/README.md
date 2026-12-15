# @petri/host-run-state

Host SDK headless run 状态机 / reducer / 事件桥（`0.1.0-preview.0`，CJS + `.d.ts`，`private: true`）。无 React/DOM、无网络/存储副作用。

- `createRunStateStore({ taskId?, maxToolActivities?, clock? })`：`apply(event) → {ok,reason?}`、`applyLocal(type,data)`、`snapshot()`、`subscribe(listener)`、`reset(taskId?)`
- 事件来源分离：`source:'kernel'` 使用 protocol v1 SSE 的 `seq`；`source:'host'`（审批/工具作业/断流/快照要求）使用 `localSeq`，两者互不插入
- 阶段复用 `turn-machine.js` 的 10 个 `RunPhase`；顶层 `RunStatus` 增加 `stalled`（断流重试耗尽/需快照重建，不伪造终态）
- 去重/顺序 fail-closed：stale 忽略；`seq` 缺口返回 `sequence_gap` 不推进；任务终态后事件返回 `terminal`
- `createEventBridge({ client, taskId, store, afterSeq?, dispatcher?, tools?, signal?, reconnect?, onError? })`：调用 `client.streamTaskEvents`，410/游标失效写入本地 `snapshot_required`，重试耗尽写入 `stream_disconnected`

边界：不做网络/SSE 解析（`@petri/host-protocol`）、不写库（`@petri/host-runtime` H3）、不含 UI 文案/React 绑定（宿主 UI 自行订阅 `snapshot()`）。展示摘要（Petri `tool-events.js` / `conversationRunStore.ts`）留在 Petri。

G0 永久 maintained · G1 进行中（六序按令推进）。
