# UPG-P2-02 标杆领域包（L）— 收口证据

- 日期：2026-12-15；基线：`main@8a169f235`（UPG-P2-01 收口提交）；用户连续推进发令：「可以的 直接整完UPG-P2」。
- 约束：不删历史 / 不重写 Git 历史；18 项既有未跟踪 WIP 零触碰；0 新依赖；不新增内核领域工具；不碰 G1+（签名/公证/远程分发）。
- 证据：本文件 + `UPG-P2-02-BENCHMARK-PACKS.json`（Golden **7/7** 门禁，3 包黄金任务 **100%**）+ `test/upg-p2-02-benchmark-packs.test.mjs`（HK-01 **5/5**）。

## 1. 三个标杆领域包（`resources/built-in-packs/`）

| packId | 场景 | 模板技能 | 结果展示面 | 黄金任务（3/3 判据） |
| --- | --- | --- | --- | --- |
| `petri-pack-bench-bio` | 生信 · 差异表达摘要 | `bio-deg-summary`（SKILL.md） | `bio-report`（`ui/result.html`） | 读 counts CSV → `deg_summary.json`（GENE_A）/`deg_report.md`（结论句） |
| `petri-pack-bench-cad3d` | 3D/CAD · 支架规格校验 | `cad3d-design-review`（SKILL.md） | `cad3d-model`（`ui/result.html`） | 读 bracket-spec → `bracket-validated.json`（valid=true）/`bracket-notes.md`（壁厚 3mm） |
| `petri-pack-bench-svcdoc` | SVG/文档 · 图标与说明 | `svg-doc-authoring`（SKILL.md） | `svg-doc`（`ui/result.html`） | 读规范 → `icon.svg`（viewBox 64）/`icon-notes.md`（图标说明） |

- 每包齐备：`pack.json`（schemaVersion 2 / semver 1.0.0 / 权限 / requires.core / benchmark / tests）、`README.md`（场景/版本/安装/黄金任务/判据）、`skills/<id>/SKILL.md`、`promptFragments/domain-guidance.md`（领域标识 `[BENCH-*]`）、`ui/result.html`、`examples/prompts.json`、`golden/task.json`（fixtures/artifacts/criteria）、`tests/pack.test.mjs`（包自测）。
- **一键安装**：`pack-registry.discoverAvailablePacks({projectRoot})` 新增扫描仓内 `resources/built-in-packs/*`；既有 pack 商店/注册表链路（桌面 `pack:list-available` / `/api/packs/available` → `installPack`）即可发现并一键安装 3 包。

## 2. 装包即得能力（实测接线）

- 安装 3 包到数据目录后：`loadPackContributions` 投影出各包 `resultSurfaces`（entry `ui/result.html`）；`renderPackPromptFragments` 注入各包领域提示（`[BENCH-BIO]/[BENCH-CAD3D]/[BENCH-SVCDOC]`）；`skill-registry.loadPackSkills()` 发现各包模板技能；停用某包后其提示片段消失（装/停用真实生效）。
- **Golden 端到端**（每包独立隔离后端 + 临时数据目录 + mock 脚本 provider；已安装该包，mock provider 收到首个请求后真写产物）：
  - 3 包全部 `status=done`；黄金任务判据各 **3/3**（`file_exists` / `json_field` / `file_contains`）→ 合计 **9/9，成功率 100%**；
  - 首个 provider 请求的 system prompt 均含对应 `[BENCH-*]` 标识（`promptFragmentInjected=true`），证明领域能力由已装包注入而非内核硬编码；
  - 3 包均通过 `certifyPack`（含包内自测 `exit=0`）、`installPack` 成功、结果展示面/技能/README 文档齐备。
- 门禁 **7/7 allPass**（三包可发现 / 已认证 / 已安装 / 黄金任务 100% / 提示片段注入 / 结果展示面 / 技能与文档）。

## 3. 验证

- HK-01：`node --test test/upg-p2-02-benchmark-packs.test.mjs` **5/5 PASS**（发现+认证；包结构齐备；黄金判据静态自洽；安装→贡献/提示/技能→停用消失；证据门禁）。
- 回归：block84 / block211-pack-dirs / block87-projection-data / block215 / block216 共 **27/27**；P2-01 认证授权复用同一 `pack-sdk`（3 包均通过）。
- 门禁：`closeout` 全绿；0 新依赖；18 项 WIP 零触碰。
- 如实缺口：① mock 脚本化 provider 执行黄金任务只证装包接线/提示注入/判据/落盘，不代表真实模型效果；② 3 包为内容/协议型标杆包（技能模板+领域提示+结果展示面+黄金任务/评测），不新增内核工具、不依赖外部运行时/网络；③ 原生结果面为只读展示 HTML（不执行包内脚本），用户一键安装复用既有 pack 商店链路。

## 4. 文件变更（显式清单）

- 新增：`resources/built-in-packs/petri-pack-bench-bio/**`、`petri-pack-bench-cad3d/**`、`petri-pack-bench-svcdoc/**`（各 9 文件）、`scripts/upg-p2-02-benchmark-packs.mjs`、`test/upg-p2-02-benchmark-packs.test.mjs`、`acceptance/upgrade-2026-12-14/UPG-P2-02-EVIDENCE.md`、`UPG-P2-02-BENCHMARK-PACKS.json`。
- 修改：`core/shared-backend/pack-registry.js`（discoverAvailablePacks 纳入仓内 built-in-packs）、`test/impact-map.json`、canonical 文档回写（plan / roadmap / handoff / AUDIT-LOG）。

G0 永久 maintained · G1 进行中（六序按令推进）。
