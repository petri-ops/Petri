# UPG-P0-03 未跟踪 WIP 清单（交 owner 裁决）

- 盘点日期：2026-12-15；范围：`git status --porcelain` 中 `??` 项（P0-03 收口暂存后现读）。
- 现读：**18 项顶层 / 105 文件 / 约 8.5MB**；`node scripts/user-asset-guard.mjs` PASS（保护清单 7 项全部落在本清单内，均未 add/stage/移动）。
- 本清单只做盘点和建议，**零删除、零移动、零暂存**；`docs/doc-index-2026-10.md` / `docs/doc-index-2026-11.md` 已作为 P0-03 docs 滚动作业入库，不计入本清单。

| 路径 | 规模 | 引用/用途 | 建议处置（owner 裁决） |
|---|---|---|---|
| `petri-logo-concepts_assets/` | 64 图 / 5.1MB | 品牌 Logo 概念、终版、尺寸板；被 `test/user-asset-guard-baseline.json`、`aesthetic-atlas/SKILL.md`、`acceptance/a0-identity-translation/decision-material.json` 引用 | **保留**（用户品牌资产，保护清单禁入库；仅 owner 可裁决） |
| `petri-logo-concepts.miora` | 12KB | WorkBuddy 画布/索引，指向 `_assets` | **保留**（用户资产·保护清单） |
| `assets/` | 2 文件 / 28KB | `logo.png` 1×1 占位（flow fixture）+ `pelican-from-petri.html` 用户自建；保护清单 | **保留**（`pelican` 必须保留；`logo.png` 属流程占位，仅 owner 可裁） |
| `model3d/enclosure-120x80x30-wall3p0.scene3d.json` | 4KB | 120×80×30 外壳 SceneSpec（与已入库 wall2p5 同族）；保护清单 | **保留**（用户资产·保护清单） |
| `acceptance/nso-2026-11-06/wave-0/full-test-shards/summary-1793978091259.json` | 4KB | 2026-11-06 wave-0 全量分片汇总（node-core 387 fail 谱系基线）；保护清单 | **保留**（用户资产·保护清单；勿整目录 add） |
| `acceptance/cultural-watermark/live-minimal/` | 5 文件 / 3.4MB | 已废弃极简水印方案实机证据（`allPass:false`）；与已入库 `minimal-variant-preserved/live-minimal/` 5 文件 sha256 全同，重复 3.4MB | **建议 owner 裁决外置/归档**（重复副本；删前需确认；亦可纳入冷存 manifest） |
| `acceptance/cleanup-retirement/` | 4 文件 / 44KB | 清退票留证（笔锋水印旧组件/CSS sha256 前值、block463 垃圾项目快照）；`AUDIT-LOG` / UI 台账 / impact-map 引用 | **可安全入库**（显式路径 add） |
| `acceptance/stall-live-2026-11-19/` | 8 untracked + 1 ignored / 120KB | BLOCK-507/508 停摆实机留档（live `ok:false`；mock `ok:true`）；RULINGS / impact-map / knip 引用 | **保留/待 owner 裁决**（证据；失败首层 log 可清） |
| `acceptance/stall-verify-2026-11-19/` | 9 文件 / 52KB | 507/508/338 测试输出 + flow + 实机 json（`pass:false`）；RULINGS / impact-map / knip 引用 | **保留/待 owner 裁决**（证据） |
| `acceptance/evals/golden-2026-11-21T04-33-23-871Z.json` 等 3 份 | 3 文件 / 12KB | 2026-11-21 golden / real-replay / smoke 报告；与 `*-latest.json` 同批，时间戳副本惯例 | **可安全入库** |
| `acceptance/harness-observability/L3-PROCESS-RESTART-BOUNDARY.md` | 6.3KB | L3 进程级 kill/restart 权限边界 U 类材料（决策档案，已撤包） | **可安全入库** |
| `.agents/skills/petri-dev-infra/dev-verify/flows/e02-delegated-walk.cjs` | 12KB | E-02 六条件实机取证 flow（配套已入库 `acceptance/e02-delegated-walk/`） | **可安全入库** |
| `docs/archive/checkpoints/audit-log-through-2026-11-27.r20261129T041759Z.md` | 1.7KB | 2026-11-29 重定向写出的孤档（唯一一条 item 91「release:mac」原文） | **保留/待 owner 裁决**（历史原文，勿直接删） |
| `tmp-block342-live/` | 1 SVG / 4KB | BLOCK-342 实机样本场（flow 可重生；impact-map 注不入库） | **待 owner 裁决清理**（需同步 impact-map + user-asset-guard baseline） |
| `tmp-review/` | 1 SVG / 4KB | BLOCK-342 核查样本（文件头注「核查完可整目录删除」） | **待 owner 裁决清理**（需同步 impact-map + baseline） |

## 建议 owner 一次裁决的 3 件事

1. **是否入库**：`cleanup-retirement/`、`L3-PROCESS-RESTART-BOUNDARY.md`、evals 3 份时间戳报告、`e02-delegated-walk.cjs`、两份 `summary-1795…json`（建议显式路径入库，但不在本包代做）。
2. **是否外置**：`acceptance/cultural-watermark/live-minimal/`（3.4MB 重复副本，是最值得减重的一项）。
3. **是否清理**：`tmp-block342-live/`、`tmp-review/`、`assets/logo.png`、`stall-live/.../first-layer/*.log`（需同批更新 `test/impact-map.json` / `test/user-asset-guard-baseline.json` / knip 留因项）。

> 保护清单注记仍写「9 项」，现读实为 7 项（项目基线陈旧，非本包改动）。本包对以上 18 项零触碰；`gate:user-assets` PASS（保护路径未入库/staged 不含保护路径）。
