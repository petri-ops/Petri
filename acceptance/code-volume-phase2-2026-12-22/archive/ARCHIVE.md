# 归档说明 · CODE-VOLUME-PHASE2-2026-12-22

> 本目录保存 2026-12-22 Phase 2 清理的 9 个非活跃历史文件（共 3,347 行），在删除工作树文件前先归档；删除后可通过本归档包或 Git 历史恢复。
> 基线提交：`12cf2ab39e19014dbb8a0796f1219da6747b2cb7`（`main`，2026-12-21 VENDOR-LAYOUT 收口）。
> 归档包：`code-volume-phase2-archived-9-files.tar.gz`（41,008 B，sha256 `f7c5010f535d0d0781b8fae034866c691ceb7e912ff619ed78b61aaaf2d179dc`）
> 逐文件清单（sha256 / git blob / 行数）：`ARCHIVE-MANIFEST.json`。

## 文件清单（9 文件 / 3,347 行）

| 行数 | 文件 | 原用途 | 处置前引用面 |
| ---: | --- | --- | --- |
| 1,099 | `scripts/g0-rs-p4r-ui-driver.cjs` | G0-RS P4R UI 观察驱动 | 仅 p4r cluster + impact-map `p4r-capture` |
| 945 | `scripts/g0-rs-p4r-live-observation.mjs` | P4R live 观察 | 仅 p4r cluster + impact-map |
| 414 | `scripts/g0-rs-p4r-ui-observation.mjs` | P4R UI 观察入口 | 仅 impact-map |
| 193 | `scripts/g0-rs-p4r-source-observation.mjs` | P4R source 观察 | 仅 impact-map |
| 475 | `scripts/block57-live.cjs` | BLOCK-57 远程执行实机脚本 | 测试注释 + `docs/ui-productization-audit.md` 历史行 |
| 148 | `test/block162-ws-client.mjs` | BLOCK-162 WS 测试辅助 | 无（所称两个测试不在盘；仅 acceptance 证据提及） |
| 41 | `scripts/block321c-enum-windows-rect.ps1` | BLOCK-321c Windows 窗口枚举 | 仅 impact-map |
| 15 | `scripts/block321c-resize-window.ps1` | BLOCK-321c Windows 窗口缩放 | 仅 impact-map |
| 17 | `test/helpers/block235-registry-probe.mjs` | BLOCK-235 探针辅助 | 仅 impact-map |

## 恢复方式

1. **从 Git 历史恢复（推荐）**：
   ```bash
   git checkout 12cf2ab39 -- <path>
   ```
   （完整 SHA：`12cf2ab39e19014dbb8a0796f1219da6747b2cb7`；每个文件的 git blob SHA 见 manifest）
2. **从本归档包恢复**（不依赖 Git 对象库）：
   ```bash
   tar -xzf acceptance/code-volume-phase2-2026-12-22/archive/code-volume-phase2-archived-9-files.tar.gz <path>
   ```

## 说明

- 删除前已归档；`ARCHIVE-MANIFEST.json` 记录逐文件 sha256、行数、git blob 与恢复命令。
- `docs/ui-productization-audit.md` 中 `scripts/block57-live.cjs` 属历史台账行，按「不改写历史」保留原样，未改写；`acceptance/` 历史证据未动。
- `test/impact-map.json` 已同步移除 9 路径引用（`p4r-capture` 4 条、`block321c-center-priority` 2 条、`block235-qdomain-p4d-datamodel` 1 条），并新增 `code-volume-phase2-2026-12-22` 规则。
- `test/block57-remote-execution.test.mjs` 顶部注释已更新为归档指针。
