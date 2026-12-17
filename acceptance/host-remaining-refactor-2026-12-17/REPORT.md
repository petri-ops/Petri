# HOST-REMAINING-REFACTOR-2026-12-17 收口报告

- **工作包**：`HOST-REMAINING-REFACTOR-2026-12-17`（BLOCK 形态 · 主仓未抽层重构首包）
- **用户发令**：2026-12-17「好的 继续」（承接 `docs/host-remaining-design-map-2026-12-17.md` §7 候选 A）
- **结论**：`completed`（候选 A 首 slices：`server-main.js` 非顺序敏感装配块抽出 + 特征化测试；B/C/D/E/F 另包发令）

## 交付物

| 项 | 内容 |
| --- | --- |
| 抽出模块 | `host/server/boot/exit-lifecycle.js`（`installBackendExitLifecycle`：信号/退出关库 + httpServer 关闭 + 2000ms 兜底，注入 `getHttpServer`/`processRef`/`exit` 供测试）、`host/server/boot/startup-recovery.js`（`runStartupRecovery`：stalled analysis/tool_jobs/LoopRun 恢复）、`host/server/boot/event-loop-monitor.js`（`startEventLoopMonitor`：1s 采样/perfProbe/告警/unref） |
| `server-main.js` | 469 → **319 行**（−150）；保留全部顺序敏感锚点与原位顺序：进程错误/监督钩子 → early-loop-guard → db/reportLoadBlock → network env → shared-backend init/configure → 插件装载（`loadFromSourcesArray([...])` + pack-registry）→ express Host 白名单 → 启动恢复调用 → bootstrap/退出生命周期调用 → retention/stale 对账（含 `onHeartbeatTimeout` 观测回调）→ routes/metrics/错误中间件 → cache scheduler → ai-bridge/agent-runner preload → 事件循环监控调用 → listen（token 落盘/funnel/automation）→ mobile-gateway |
| 特征化测试 | `test/server-boot-modules.test.mjs` 5 tests（退出生命周期两例/启动恢复两例/事件循环监控一例） |
| 门禁/地图 | `test/impact-map.json` 新增 `host-remaining-refactor` 规则；`code-size-ledger` 重打无漂移；既有源码扫描门禁/测试未放松 |

## 验证

- 定向：`node --test test/server-boot-modules.test.mjs` 5/5；扫描契约相关 49/49（block328 / harness-a5 / item98 / block520 p0/p1 / upg-p1-01 等）＋ post-h9-k4/item97/w8 30/30。
- `npm run test:changed`：**177 tests PASS**（含真实后端启动/排水/health 的 W5-12+W5-10 真进程回归）。
- `npm run closeout`：**31/31 PASS**（详见 `closeout-summary.txt`）；`docs:check` PASS（255 docs）/ `docs:reconcile` 0 异常 / `ui:audit:check` / `hygiene:check` / `skills:check` PASS。

## 诚实边界

- 本包仅做候选 A 首 slices（非顺序敏感装配块）；B（mcp/registry、plugin-loader 去单体）、C（shim 退场）、D（helpers 去重）、E（IPC codegen）、F（前端）未实施，仍在 `docs/host-remaining-design-map-2026-12-17.md` §7.2 候选中，需另包发令。
- 行为零变化：无 API/事件/权限/加载顺序改动；零新依赖；未触碰 UI 观感。

G0 永久 maintained · G1 进行中（六序按令推进）。
