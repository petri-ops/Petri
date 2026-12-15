# 格物 · 生信标杆包（petri-pack-bench-bio）

- 版本：1.0.0（Pack SDK schemaVersion 2）
- 场景：差异表达结果摘要
- 包含：模板技能 `bio-deg-summary`、领域提示片段、结果展示面 `bio-report`、黄金任务 `golden/task.json`、评测判据与包自测。
- 安装：设置 → 领域包 → 可用包（由 `discoverAvailablePacks` 发现）一键安装，或 `packRegistry.installPack(dataDir, packRoot)`。
- 黄金任务：按 `golden/task.json` 执行；判据由 `scripts/upg-p2-02-benchmark-packs.mjs` 评测（文件存在/JSON 字段/结论句）。
