# UI-767-PACKAGED-ACCEPTANCE-2026-12-17 收口报告

- **工作包**：`UI-767-PACKAGED-ACCEPTANCE-2026-12-17`
- **用户发令**：2026-12-17「开干 整完」（承接上轮下一步建议：UI-767 打包态实机观感验收）
- **结论**：`completed`——UI-767（E5 copilot-ui 共享包迁出纯路径迁移）在重建打包态 `dist/mac-arm64/Petri.app` 0.0.7 上实机验收，**逐条判据 10/10 pass**，台账 `UI-767` 由 `in_progress` 翻 **`verified`**。

## 判据与证据（用户偏好标准原话 · 2026-11-20 canonical：文字少 / 布局和谐 / 默认收敛不占空间 / 列宽克制）

| # | 判据 | 结果 | 实测 |
| --- | --- | --- | --- |
| 1 | 打包态边界（localhost:3002 打包静态服务 + petri-desktop UA + `window.petri` 桥） | pass | 初始页 `http://localhost:3002/?test=1`（打包测试实例）；UA `petri-desktop/0.0.7`；桥 32 keys |
| 2 | `CopilotMarkdown` 根 `.cp-md` 渲染（`@petri/copilot-ui` 源码经 Vite 进打包 `Resources/frontend/dist`） | pass | mdWidth=564 / fontSize=12.25px / rows=2 |
| 3 | markdown 结构（`.cp-h` 标题 / `ul.cp-list li` / `table.cp-table` / `pre code`） | pass | 标题「实现要点」`h4.cp-h-2`；li=3；表格 tbody 2 行；代码块含 `runPipeline` |
| 4 | 文件引用 chip `a.cp-file-ref[data-reference-kind=workspace]` | pass | ×2（列表内 + 正文），title=`src/demo-pipeline.js`（resolve API 真实解析工作区文件） |
| 5 | 点击文件引用 → 工作区文件预览打开（`projectOpenWorkspaceFile`） | pass | previewBefore=false → previewVisible=true（右侧打开 `demo-pipeline.js` 代码预览） |
| 6 | 无横向溢出（B1 列宽克制） | pass | body=0 / md=0 / row=0；rowWidth=598 |
| 7 | 表格收敛 `.cp-table-scroll` 容器（默认收敛不占空间） | pass | tableWrapOverflow=fits |
| 8 | ActionCard 挂载面如实记录 | pass（如实） | `.cp-action` count=0：SimpleChat 路径未传 `actions` prop（`CopilotMarkdown actions?: CopilotAction[]` 未提供）→ 无挂载面，不伪造 DOM 注入 |
| 9 | 打包态 copilot 会话渲染截图 | pass | `ui-767-copilot-ui.webp`（1280 宽） |
| 10 | 文件引用点击后工作区预览截图 | pass | `ui-767-copilot-file-ref-open.webp`（1280 宽） |

## 取证路径

- **打包态离屏实例**：`dist/mac-arm64/Petri.app`（0.0.7 重建版，含 E5 后新 `frontend/dist`）`PETRI_TEST_INSTANCE=1` 离屏 + 隔离 `PETRI_LOCAL_DATA_DIR`/`userData` + `PETRI_TRUSTED_DESKTOP_ORIGINS=http://localhost:3002,http://127.0.0.1:3002` + `PETRI_DISABLE_SAFE_STORAGE=1` + `--no-sandbox` + `--remote-debugging-port=9225`。
- **隔离后端**：`PETRI_LOCAL_DATA_DIR=<tmp>/data R_SERVER_PORT=3001 node host/server/server.js`（空库经 `src/migration-runner.js` 初始化 v29；`/api/health` readiness=true/db_ok=true）。
- **真实数据态**：`POST /api/data/projects`（workspacePath=隔离工作区，含真实文件 `src/demo-pipeline.js`）→ `POST /api/ai/conversations`（projectId）→ 真实表写 `copilot_messages`（user + assistant markdown：标题/列表/表格/代码块 + 文件引用 `src/demo-pipeline.js`）。
- **flow**：`.agents/skills/petri-dev-infra/dev-verify/flows/ui-767-copilot-ui.cjs`，`npm run verify -- ui-767-copilot-ui` 退出码 0、1/1 断言 PASS；结构化结果 `ui-767-copilot-ui-results-darwin.json` + `ui-767-copilot-ui-live-darwin.json`。
- **截图预审**：两张 webp 逐张查看——会话页标题/列表（inline code 高亮）/表格/代码块（语法高亮+复制按钮）/文件引用 chip 渲染正常，消息区 564px 宽度克制、无溢出；点击引用后右侧文件预览 tab 显示 `demo-pipeline.js` 内容。顶部「上次运行未正常结束」横幅为隔离测试实例被 kill 后冷启动的本地记录提示（测试噪音，与 copilot-ui 无关）。
- **清理**：实例/后端已停、`/tmp` 隔离目录已删（无残留监听）。

## 验证

- HK-01：`test/ui-767-packaged-acceptance.test.mjs` 4/4（flow 契约 / 证据契约 / 打包态判据 / 台账契约）。
- `ui:audit:triage` 重算 + `ui:audit:check` PASS；`docs:reconcile` + `docs:check` PASS；`closeout` 全绿（报告级既有红 `quality:perf` / `quality:ear` 如实登记）。

## 改动面

- 新增：flow `ui-767-copilot-ui.cjs`、HK-01 `test/ui-767-packaged-acceptance.test.mjs`、`docs/ui-767-packaged-acceptance-plan-2026-12-17.md`、`acceptance/ui-767-packaged-acceptance-2026-12-17/**`。
- 修改：`docs/ui-productization-audit.md`（UI-767 verified + 头部摘要）、`acceptance/block-332/ui-ledger-triage.json`（triage 重算）、`test/impact-map.json`（`ui-767-packaged-acceptance` 规则）、canonical 六件套。
- 零产品代码改动（纯验收、零迭代）；零新依赖；不发布/不打 tag/不操作云上。

## 诚实边界

- UI-767 的 `verified` 是**打包态边界内**证据（真实打包产物 + 真实后端 + 真实表数据），不外推发布/GA。
- ActionCard 在 SimpleChat 路径无挂载面（`actions` prop 未传）——如实记录，不伪造。
- 观感判据为偏好预审闭环（标准原话 + 逐条判据 + 截图），无呈现面缺陷需修复（迭代 0 轮）。

G0 永久 maintained · G1 进行中（六序按令推进）。
