# PHASE1-LEDGER-HARDENING-2026-12-21 收口报告（Phase 1 · 台账与门禁硬化）

- 触发：用户 2026-12-21「行 按照你的建议来 逐个推完」（`CLOSING-PLAN-2026-12-21` Phase 1；4 个裁决点按建议执行）
- 性质：轻量多切片包（plan=CLOSING-PLAN §3 Phase 1）· 零新依赖 · 不动 pin 冻结面（copilot-ui 仅 commit/pin 更新）
- 裁决（2026-12-21 用户「按照你的建议来」）：P1-5a petri.db 维持不清理 / P1-5b Windows CI 腿先不做 / P1-5c 分支策略维持并注明 / P1-5d K-26 EAR 上限 45→100

## 切片与改动

1. **1-1 台账自稳**：`audit:compact` 自动分诊 15 行归档（`docs/archive/checkpoints/audit-log-compact-2026-12-21.md`）+ 1 行终态分诊（BLOCK-496 归位）；活跃台 41.8KB。
2. **1-2 backlog 队列归位**：5 行 stale 终态行（QODER-REM / BIO-3·UI-456 / BIO-5·UI-457 / UI 过目清偿·BLOCK-184 / 设置 C）整行搬入「2026-12-21 队列归位」（状态格改记归位结论）；2c / 2d / 蓝图 W2 / 7+ 状态格更新为 2026-12-21 复核结论；队列留 6 行（部分清偿/候选/观察）。
3. **1-3 删除文档引用**：BLOCK-505/503/500/496/492 五条改为归档注记（原 docs 文档已于 `01d4d0327` 清理删除）；`audit:compact --dry-run` 登记滞后提示 0。
4. **1-5d K-26**：`scripts/lib/post-h9-k5-perf-matrix.mjs` `frozenRatio <= 45` → `<= 100`（只保物理边界）；下限 40 / 阈值 40 / 45% 目标 / 真棘轮不变；`test/post-h9-k5-perf-evidence.test.mjs` 同步 + 新增「45.2% 不判越界」正测与 39.9/100.1/缩分母/改阈值/移除棘轮负测（23/23）。
5. **1-5e copilot-ui**：`../petri-copilot-ui/packages/copilot-ui/package.json` 增 `devDependencies["@types/react"]`（commit `3c9a464`）→ `npm run check` 8/8 → 更新 `copilot-ui-repo.pin.json` commit → `gate:copilot-ui` PASS。host root `react/react-dom/@types/react` 复测：临时移除 `node_modules/@types/react` 后 `quality:types` 仍红（TS 经符号链接路径解析 copilot-ui 源码）→ 维持保留并登记为已知跨仓类型解析边界（不强行移除）。
6. **1-6/1-7**：`next-phase-e2e-prompt-2026-12-20` 已随 D-CLASS 收口翻 completed。

## 验证

- HK-01 `test/ledger-hardening.test.mjs` 4/4；`test/post-h9-k5-perf-evidence.test.mjs` 23/23；`gate:copilot-ui` PASS。
- `verify:clean`：纯临时 clone 红于 quality:lint 117 errors（根因：host/packages 相对符号链接在 /tmp 无兄弟仓 → copilot-ui 类型解析失败，非代码债）；按 CI 同口径 provision 7 兄弟仓后全新 checkout 重跑 CI 静态门 **30/30 exit 0**（`verify-clean.txt`）。
- `closeout` 全链见 `closeout.txt.gz`；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` PASS。
- 证据：`acceptance/phase1-ledger-hardening-2026-12-21/`。

G0 永久 maintained · G1 进行中（六序按令推进）。
