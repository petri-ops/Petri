# 审计广播台历史归档 · through 2026-12-17

> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（BLOCK-170 自稳设计；
> 活跃台只留「最后更新」链最近 8 条，本档=被淘汰链行原文追加，搬移不改写）。
> 状态与完成语义以 canonical 文档（roadmap/plan/DOC-REGISTRY）为准，本档仅作广播历史追溯。

最后更新：2026-12-17（✅ **UI-767-PACKAGED-ACCEPTANCE-2026-12-17 收口（当前状态）**：用户发令「开干 整完」——E5 copilot-ui 共享包迁出后打包态实机观感验收：重建打包态 `dist/mac-arm64/Petri.app` 0.0.7 离屏实例（`PETRI_TEST_INSTANCE=1` + 隔离 dataDir/userData + 外部隔离后端 :3001，CDP 9225，初始页 `http://localhost:3002/?test=1`）+ 真实项目/会话 + `copilot_messages`（user + assistant markdown：标题/列表/表格/代码块 + 文件引用 `src/demo-pipeline.js`）驱动 `SimpleChat` → `CopilotMarkdown`；逐条判据 **10/10 pass**（`.cp-md` 根、`h4.cp-h-2`「实现要点」、`ul.cp-list li`=3、`table.cp-table` 2 行收敛 `.cp-table-scroll` fits、`pre code` 含 runPipeline、文件引用 `a.cp-file-ref[data-reference-kind=workspace]`×2、点击打开工作区文件预览 before=false→after=true、无横向溢出 body/md/row=0、打包态边界 petri-desktop/0.0.7 UA + `window.petri` 32 keys；ActionCard 无挂载面如实记录 `.cp-action` count=0 不伪造）；截图 `ui-767-copilot-ui.webp` + `ui-767-copilot-file-ref-open.webp`；**UI-767 翻 verified**；flow `ui-767-copilot-ui` 1/1 PASS、HK-01 4/4、`ui:audit:triage` 重算 + `ui:audit:check` PASS；零产品代码改动/零新依赖；证据 `acceptance/ui-767-packaged-acceptance-2026-12-17/`；串行槽位空，下一步待 owner 发令。G0 永久 maintained · G1 进行中（六序按令推进）。）
