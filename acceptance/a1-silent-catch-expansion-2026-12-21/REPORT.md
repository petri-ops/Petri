# PHASE3-A1-SILENT-CATCH 收口报告（Phase 3 · P3-1 A1 静默吞错扩面）

- 触发：用户 2026-12-21「行 按照你的建议来 逐个推完」（`CLOSING-PLAN-2026-12-21` Phase 3 P3-1）
- 性质：轻量包（plan=CLOSING-PLAN §3 Phase 3）· 零行为变化（仅注释）· 零新依赖
- 承接：`acceptance/harness-invisible-issues/A1-EVIDENCE.md`「首批只覆盖用户可感知路径四文件；扩面（其余存量）未发令」

## 改动

- 剩余 60 处裸 `catch {}`（18 文件：src/ipc/{data-management,diagnostic,ssh-host,terminal,window-manager}、src/main/{_skills-runtime,_window-manager,brand,crash-guard,desktop-shell,env-coordinator}、src/plugin/{content-plugin,installed,io}、src/plugin-manager.js、src/preload.js、src/telemetry.js、libs/libcore/runtime-paths.js）逐处按 A1 分级判据分级：均为 A 类 fail-soft（清理 / 状态落盘尽力而为 / 窗口操作 / 路径探测 / 遥测 / 缩略图等，失败不改变给用户的结果）→ catch 内补 `/* fail-soft: <理由> */` 注释留因，零行为变化。
- `test/silent-catch-baseline.json`：`--write` 收敛 60 处/18 文件 → **0 处/0 文件**。
- living plan「下一阶段统一清单」A1 扩面两行标已收口（2026-12-21）。

## 验证

- `gate:silent-catch`：PASS（0 文件 / 0 处；基线 0）— `silent-catch-gate.txt`。
- HK-01 `test/silent-catch-expansion.test.mjs` 3/3（基线清零 + 18 文件无裸 catch/注释在场 + 台账回写）。
- `test/a1-silent-error-grading.test.mjs` 5/5；`gate:code-size` PASS；`quality:lint:ledger` PASS（warnings 未涨）；closeout 见 `closeout.txt.gz`。
- 证据：`acceptance/a1-silent-catch-expansion-2026-12-21/`。

G0 永久 maintained · G1 进行中（六序按令推进）。
