# CODE-VOLUME-PHASE2-2026-12-22 · 历史资产清理（9 文件先归档后删除）

- **工作包**：`CODE-VOLUME-PHASE2-2026-12-22`（Phase 2 · 轻量包 · 单包串行）
- **owner 发令**：2026-12-22「我的意思是 C 清文件 但是这些文件先归档 但是不删除 防止有问题……如果 git 版本控制可以恢复 那就彻底清理」
- **状态**：`completed`
- **truthDomain**：`code-volume-phase2`
- **基线**：`main@12cf2ab39e19014dbb8a0796f1219da6747b2cb7`
- **前置**：`acceptance/code-volume-audit-2026-12-22/`（盘点 + PLAN）· `acceptance/code-volume-phase1-2026-12-22/`（Phase 1 只读审计，9 文件 / 3,347 行非活跃）
- **依赖**：零新依赖；零产品代码行为改动

## 1. 范围与处置

先归档、再删除工作树文件（9 文件 / 3,347 行）；9 文件均已在基线提交中跟踪，`git checkout 12cf2ab39 -- <path>` 可逐文件恢复。

| 行数 | 文件 | 原判定 | 删除前非 acceptance 引用面 |
| ---: | --- | --- | --- |
| 1,099 | `scripts/g0-rs-p4r-ui-driver.cjs` | impact-only | 仅 p4r cluster + impact-map `p4r-capture` |
| 945 | `scripts/g0-rs-p4r-live-observation.mjs` | impact-only | 仅 p4r cluster + impact-map `p4r-capture` |
| 414 | `scripts/g0-rs-p4r-ui-observation.mjs` | impact-only | 仅 impact-map `p4r-capture` |
| 193 | `scripts/g0-rs-p4r-source-observation.mjs` | impact-only | 仅 impact-map `p4r-capture` |
| 475 | `scripts/block57-live.cjs` | archive-candidate | 测试注释 + `docs/ui-productization-audit.md` 历史行 |
| 148 | `test/block162-ws-client.mjs` | archive-candidate | 无（所称两测试不在盘） |
| 41 | `scripts/block321c-enum-windows-rect.ps1` | impact-only | 仅 impact-map `block321c-center-priority` |
| 15 | `scripts/block321c-resize-window.ps1` | impact-only | 仅 impact-map `block321c-center-priority` |
| 17 | `test/helpers/block235-registry-probe.mjs` | review-unreferenced | 仅 impact-map `block235-qdomain-p4d-datamodel` |

## 2. 归档（删除前完成）

- 归档包：`acceptance/code-volume-phase2-2026-12-22/archive/code-volume-phase2-archived-9-files.tar.gz`（41,008 B；sha256 `f7c5010f535d0d0781b8fae034866c691ceb7e912ff619ed78b61aaaf2d179dc`；`tar -tzf` 列出 9 路径）。
- 清单：`archive/ARCHIVE-MANIFEST.json`（逐文件 lines / bytes / sha256 / git blob / 恢复命令；baseCommit 12cf2ab39…）。
- 说明：`archive/ARCHIVE.md`（清单 + 恢复方式 + 历史台账不改写说明）。
- 恢复：`git checkout 12cf2ab39 -- <path>`（Git 历史）或 `tar -xzf <archive> <path>`（不依赖 Git 对象库）。

## 3. 改动文件面

- 删除 9 文件（`git rm`，3,347 行）。
- `test/impact-map.json`：
  - `p4r-capture` 移除 4 个观察驱动 patterns（保留 capture/corpus/baseline/acceptance/pack + 2 tests）；
  - `block321c-center-priority` 移除 2 个 ps1 patterns（其余 patterns/tests 保留）；
  - `block235-qdomain-p4d-datamodel` 移除 orphan helper pattern（其余保留）；
  - 新增 `code-volume-phase2-2026-12-22` 规则（patterns 覆盖新测试 + 三个 `acceptance/code-volume-*` 目录；tests 指向 HK-01；commands docs-check）。
- `test/block57-remote-execution.test.mjs`：顶部注释改为归档指针（不再指向已删除脚本路径）。
- `docs/ui-productization-audit.md` 历史行（`scripts/block57-live.cjs`）按「不改写历史」保留原样。
- 新增 HK-01：`test/code-volume-phase2-2026-12-22.test.mjs`（5 用例：删除 / 归档可恢复 / impact-map 同步 + 新规则 / block57 注释 / 历史台账不改写）。
- `docs/post-k7-readings-single-source.json`：重生成（impact-map 509 规则 / 未映射 52；tests node=518 fe=466）。
- 台账：`docs/AUDIT-LOG.md` 顶行 + ✅ 行；`docs/next-steps-roadmap.md` 顶行；`docs/project-workspace-handoff.md` 顶行；`acceptance/code-volume-audit-2026-12-22/TEMP-CODE-VOLUME-NOTE.md` 追加执行结果指针。

## 4. 验证

- HK-01：红 `test/code-volume-phase2-2026-12-22.test.mjs` 5 用例 2 pass / 3 fail（文件仍在 + impact-map 仍引用）→ 绿 5/5（`hk01-red.txt` / `hk01-green.txt`）。
- 定向测试（Node 24）：`test/code-volume-phase2-2026-12-22.test.mjs` · `block57-remote-execution` · `block321c-center-priority` · `block235-export-federation-baseline` · `p4r-baseline` · `perf-probe` · `test-affected` · `platform-branch-freeze` · `nso-w5-impact-coverage` → **61 tests / 60 pass / 1 skip / 0 fail**（`targeted-tests.txt`）。
- 门禁：`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` 见 §5；`npm run closeout` 结果见 `closeout.txt.gz`。
- 说明：首次定向跑出现 2 项 better-sqlite3 ABI 137 vs 127 红（PATH 默认 Node 22 所致）与 1 项 acceptance 未入 impact-map 红；切 Node 24 + 把三个 `acceptance/code-volume-*` 目录纳入新规则 patterns 后全绿。

## 5. 门禁结果

- 静态门：`docs:check` PASS（292 registered documents）· `docs:reconcile`（Registered 292 / Unregistered 0 / Archive candidates 0 / Validation issues 0）· `ui:audit:check` PASS · `hygiene:check` PASS（`gate-results.txt`）。
- closeout：**PASS — 门禁全绿**（37 项聚合 + 7 报告；`gate:arch-cycles` / `quality:arch` 域未命中跳过；`closeout.txt.gz`）。
- 过程修复：① `knip.json` root entry 补两个只读审计脚本（`acceptance/code-volume-audit-2026-12-22/audit.mjs`、`acceptance/code-volume-phase1-2026-12-22/audit.mjs`），消除 `quality:knip:check` 2 个新增 files 键；② 证据压缩（`closeout.txt.gz` 43KB、`DISPOSITION.json.gz` 28KB）使 `gate:asset-weight` 回到 50MiB 内。
- 定向测试首跑的环境说明（Node 22 vs better-sqlite3 ABI 137）不影响最终结论；最终验证统一使用 Node 24（`/opt/homebrew/opt/node@24/bin`）。

## 6. 语义与边界

- 删除仅限 Phase 1 判定为非活跃的 9 文件；未动任何 live 测试/脚本/产品代码；`acceptance/` 历史证据零触碰。
- 归档包随本包证据入库，Git 历史 + tar 双通道可恢复；历史台账行不改写。
- 零新依赖；未改版本号；未改 pin/独立仓。
