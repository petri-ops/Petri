# UI-767：Copilot UI 共享包迁出后的打包态实机观感验收（2026-12-17）

- **工作包**：`UI-767-PACKAGED-ACCEPTANCE-2026-12-17`（BLOCK 形态 · 单包串行）
- **用户发令**：2026-12-17「开干 整完」（承接上轮交付下一步建议：UI-767 打包态实机观感验收）
- **状态**：`completed`（P0–P3 全部完成；UI-767 翻 verified 判据 10/10 pass；证据 `acceptance/ui-767-packaged-acceptance-2026-12-17/`：REPORT.md、ui-767-copilot-ui-results-darwin.json、ui-767-copilot-ui-live-darwin.json、ui-767-copilot-ui.webp、ui-767-copilot-file-ref-open.webp）
- **truthDomain**：`ui-767-packaged-acceptance`
- **前置已完成**：`MAIN-REPO-EXTRACT-2026-12-17`（E5 Copilot UI 迁出至 `../petri-copilot-ui`，UI-767 登记 in_progress）、`PKG-REBUILD-SMOKE-2026-12-17`（打包态重建 0.0.7 + smoke 68 步 + 双 packaged drill PASS）
- **非目标**：不改产品功能/路由/IPC/样式/文案；不代签无判据观感项；零新依赖；不发布/不打 tag/不操作云上；不触碰三独立仓

## 1. 目标

UI-767（E5 纯路径迁移：`host/shared-packages/shared-copilot` 7 文件迁至独立仓 `../petri-copilot-ui`，3 个消费点直引 `host/packages/copilot-ui/src/*`）在打包态（重建后的 `dist/mac-arm64/Petri.app`，`frontend/dist` 含新 copilot-ui 源码构建产物）做实机观感验收，按用户偏好标准（`docs/user-preferences-codification.md` 2026-11-20 定稿：文字少、布局和谐、默认收敛不占空间、列宽克制；细节优先序「文字少」高于「信息密度高」）逐条判据：

1. 打包态离屏实例（`PETRI_TEST_INSTANCE=1` + 隔离 dataDir/userData + CDP 9225）加载真实打包前端产物（非 dev 源码）；
2. 真实会话数据（API 创建项目/会话 + 真实表写 `copilot_messages`：user + assistant markdown 消息）驱动 `SimpleChat` → `CopilotMarkdown`（`@petri/copilot-ui`）渲染；
3. 逐条判据：
   - `.cp-md` 根在场、markdown 结构渲染（标题/列表/表格/代码块）；
   - 文件引用 `a.cp-file-ref`（`data-reference-kind="workspace"`，resolve API 真实解析工作区文件）在场；
   - 点击文件引用触发 `projectOpenWorkspaceFile`（真实交互）；
   - 无横向溢出（列宽克制）、消息区布局和谐（文字少/默认收敛）；
   - ActionCard：SimpleChat 路径未传 `actions` prop，无挂载面——如实记录，不伪造 DOM；
   - 截图 `ui-767-copilot-ui.webp`。
4. 台账回写：UI-767 `in_progress` → `verified`（标准原话 + 逐条判据 + 证据路径）；`ui:audit:triage` 重算；`ui:audit:check` PASS。

## 2. 阶段拆分（P0–P3）

| 阶段 | 交付 | 验收 |
| --- | --- | --- |
| P0 启动登记 | plan + DOC-REGISTRY active + README + AUDIT-LOG + roadmap + handoff + 基线快照 `acceptance/ui-767-packaged-acceptance-2026-12-17/` | `docs:check` 绿 |
| P1 实机验收 | 打包态离屏实例（外部后端 :3001 隔离数据 + 打包实例 9225）+ 数据态 + flow `.agents/skills/petri-dev-infra/dev-verify/flows/ui-767-copilot-ui.cjs` + 证据 | flow 断言全 PASS；截图落盘 |
| P2 台账回写 | UI-767 翻 verified（判据/证据/标准原话）+ `ui:audit:triage` 重算 + `ui:audit:check` | `ui:audit:check` PASS |
| P3 收口 | HK-01 测试 `test/ui-767-packaged-acceptance.test.mjs` + `closeout` + 六件套回写 + commit/push | closeout 全绿（既有报告级红如实登记） |

## 3. 风险与边界

- 观感项按用户偏好 canonical 逐条判据（实机截图 + pass/fail），不代签无偏好标准项；若发现呈现面缺陷，按「只改呈现面」纪律修复并复验（迭代上限 3 轮）。
- 测试窗口离屏纪律：`PETRI_TEST_INSTANCE=1` 离屏摆位（不设 `PETRI_TEST_ONSCREEN`）；截图有界超时，失败如实记 `screenshot_unavailable`。
- 不改产品代码（纯验收）；零新依赖；打包态边界内证据，不外推发布/GA。

G0 永久 maintained · G1 进行中（六序按令推进）。
