# UPG-P0-01 基线仪表 + 审核小账（2026-12-14）

> 轻量包 · plan = `docs/product-upgrade-plan-2026-12-14.md` §4 UPG-P0-01 + AUDIT-LOG 条目。
> 证据目录：`acceptance/upgrade-2026-12-14/`；基线 JSON：`baseline.json`（date=2026-12-14）。

## 1. 交付物

| 交付 | 位置 | 说明 |
| --- | --- | --- |
| 体量仪表脚本 | `scripts/project-health-metrics.mjs` | 纯只读；`--out` 落 JSON、`--date` 固定统计日（可复现）；npm 别名 `npm run metrics:project` |
| 基线 JSON | `acceptance/upgrade-2026-12-14/baseline.json` | 2026-12-14 现读基线（两次运行 `cmp` 逐字节一致） |
| hygiene 检查项 6 | `.agents/skills/petri-dev-infra/scripts/hygiene-check.mjs` | skill 发现桥形态：`.claude/skills/*` / `.codebuddy/skills/*` 必须真 symlink 且 realpath 指向 `.agents/skills/<name>`（目录副本/普通文件/错指向/断链均 FAIL）；导出 `collectSkillBridgeIssues`，导入不再触发 `main()` |
| 发现桥修复 | `.claude/skills/petri-ui-design` | 目录副本（6 文件 100644）→ 120000 symlink → `../../.agents/skills/petri-ui-design` |
| 审核小账纠偏 | `docs/repair-roadmap-2026-12-07.md` §W4-02 / `docs/project-workspace-handoff.md` | remaining-work-plan 仍在库且 registry active；v0.0.6 对外采购旧句 → v0.0.7 已出包，后续发布另发令 |
| 分支对齐 | Git | 本地 main rebase 到 origin/main `125e55b24` 之上（计划落档 `d905f5504`） |

## 2. HK-01 红 → 绿

- **红**（实现前）：`node --test test/upg-p0-01-skill-bridge-hygiene.test.mjs test/upg-p0-01-project-health-metrics.test.mjs`
  → `ERR_MODULE_NOT_FOUND scripts/project-health-metrics.mjs` + `collectSkillBridgeIssues` 未导出（模块缺失）。
- **绿**（实现后）：同上命令 **5/5 pass**（2 文件）：
  - 发现桥：目录副本 `not_a_symlink`；错指向 `target_mismatch`；断链 `broken_link`；当前仓库 0 issue。
  - 仪表：fixture 文件口径 + 当前仓库可测量（code.lines > 100000、registry > 600、workspace.head 存在）。

## 3. 基线读数（2026-12-14，`baseline.json` 摘要）

- code：**1,702 files / 322,798 lines**（src 17,407 / core 104,137 / frontend 201,254；排除 node_modules）
- giant files：**>1,500 行 10 个**；Top：project-workspace.module.css 7,757 · simple-chat.css 5,571 · desktop.css 2,215 · tools-executor.js 2,106 · SvgEditorViewer.module.css 1,996
- tests：**1,411**（node 960 / frontend 451；含本包新增 2 测试；原基线 1,409）
- docs：registry **686** / active canonical **18** / docs 顶层 md **656**
- UI 台账：**589** 条；标题含加粗 `in_progress` 的启发式计数 **27**（方法=heading-bold-token-heuristic，精确状态以台账正文为准）
- 指令体量：**40 files / 2,571 lines / 156,716 chars**；红线词（必须/不得/禁止/红线）**216** 处（本仪表定义口径）
- 体积：docs 16MB · acceptance 360MB · `.git` 493MB · test 9MB · frontend/src 17MB · core 97MB
- docs-touch：近 30 天（since 2026-11-14）**537 / 763 = 70.38%**
- workspace：head `d905f5504` · branch main · untracked 条目 **18**（既有 WIP，零触碰）
- goldenPath：`unmeasured`（measuredBy=UPG-P0-05）

## 4. 环境与复现命令

```bash
node --test test/upg-p0-01-skill-bridge-hygiene.test.mjs test/upg-p0-01-project-health-metrics.test.mjs
node scripts/project-health-metrics.mjs --date 2026-12-14 --out acceptance/upgrade-2026-12-14/baseline.json
node scripts/project-health-metrics.mjs --date 2026-12-14 > /tmp/petri-metrics-2.json  # 与 baseline 对比
npm run hygiene:check   # 新检查项 6：✅ skill 发现桥形态：全部为真 symlink 且指向 canonical
npm run docs:check
npm run ui:audit:check
```

## 5. 伴生基线重锚（阻塞解除留因）

- `eslint-suppressions.json`：`npx eslint . --prune-suppressions`（无缓存）删除 **123 文件 / 636 行**陈旧抑制（222→99 文件），**只收缩不放宽**——触发原因：`quality:lint` 在 ESLint 9.39 对未清理的抑制项 exit 2；当前 0 error / 2,387 warnings。
- `acceptance/post-s7-2026-11-10/h9/big-file-anchor.json`：`node scripts/post-s7-big-file-ratchet.mjs --write` 重锚——`loop-orchestrator.js` 1685→1684（W10/W11 改动后锚未同步；尺寸台账已是 1684 / 新 sha256 `85ef1eb9…`）；只减不增收紧，关联测试 13/13 绿。
- `docs/AUDIT-LOG.md`：`closeout` 首步 `audit:compact` 机械归档 3 行历史至 `docs/archive/checkpoints/audit-log-through-2026-12-09.md`（搬移不改写，计数守恒）；生成归档 `docs/archive/checkpoints/audit-log-compact-2026-12-14.md`。
- `test/knip-baseline.json`：`node scripts/knip-ratchet.mjs --update --allow-grow …` 为 5 个**前序包遗留未跟踪 WIP**（e02-delegated-walk flow / stall-live 两探针 / stall-verify flow / cleanup-retirement 留证组件）留因入保留面（428 键）——非本包改动、文件零触碰；knip 扫描工作区可见致 `quality:knip:check` 红；定性沿用既有 `acceptance/stall-live-*` 动态入口先例（理由写入 growAllowances）。
- `test/impact-map.json`：新增 `upg-p0-01-baseline-metrics` 规则（classifiesScripts=true，覆盖新脚本/测试/skill 桥/本证据目录）。

## 6. 范围守住

- 不删历史、不重写 Git 历史；18 项既有 untracked WIP 零触碰；观感零代签；G1+ 零触碰。
- 变更文件（显式路径）：`scripts/project-health-metrics.mjs` + 2 测试 + hygiene-check + `.claude/skills/petri-ui-design` + package.json + impact-map + 3 docs + 本证据目录。
