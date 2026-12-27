---
capability: milestone-4-ecosystem-closeout
status: completed
goal: 补齐生态收口 4 项真缺口（插件生命周期 Hook、.skill 拖放安装、设置独立弹出窗、自动化 heartbeat 与 failed_runs_only），复用既有 MCP App 沙箱域，0 新依赖。
acceptance:
  - 插件声明式/动态生命周期钩子与路径穿越/超时隔离测试、.skill 归档与目录安全安装测试、设置独立窗路由/白名单与组件测试、heartbeat 固定节奏与 failed_runs_only/silent 端到端测试、UI-848 离屏 Electron :9223 截图证据、影响面与全套静态/治理门禁。
reopen: 若扩展插件 Hook 至工具级拦截或支持外部远程签名源安装 `.skill`，须另行评审。
---
# 里程碑 4 · 生态收口（生命周期钩子、.skill 拖放、设置独立窗与心跳自动化）

M4-ECOSYSTEM-CLOSEOUT-2026-12-27 · completed · P2

2026-12-27 用户发令「开工。」。承接[交接 §5](./handoff-2026-12-27.md)与只读评估结论（MCP App 受控沙箱域已在位，跳过不重复造轮），单包串行。未知 `CLAUDE-2.md` 不触碰。G0 永久 maintained · G1 进行中（六序按令推进）。

## 范围与验收

1. **插件生命周期 Hook（`TurnEnded` / `Interrupt`）**：
   - 新建 `server/domain/plugin-lifecycle-hooks.js`，支持声明式 `plugin.json` `hooks` 与编程式注册、真实路径包含校验、子进程 env 脱敏（复用 `libs/libcore/child-env-sanitizer.js`）、有界超时（默认 3s / 上限 10s）与本地有界审计环。
   - 接线 `server/plugin-loader.js`（装载后自动同步声明式钩子）与 `server/agent-runner.js`（任务终态派发 `Interrupt` / `TurnEnded`，失败不破坏主终态）。
2. **`.skill` 拖放安装**：
   - 新建 `server/helpers/skills/skill-archive-install.js`，保留目录直通 `installSkillFromDir`，新增 `.skill` 归档安全解包（零依赖系统 `tar`，逐条拦截绝对路径与 `..` 穿越，条目上限 500，解包后自动清理临时目录）。
   - 接线 `src/main.js` `skills:import-path`；前端新建 `frontend/src/pages/extensions/SkillDropZone.tsx` + `SkillDropZone.module.css` 挂入 `extensions/index.tsx`（走 preload `webUtils.getPathForFile`）。
3. **设置独立弹出窗（`/window/settings`）**：
   - 在 `src/main/_window-manager.js` 注册 `settings` 单例窗，在 `src/ipc/window-manager.js` `POP_OUT_QUERY_KEYS` 增补 `"section"`。
   - 新建 `frontend/src/pages/window/SettingsWindowPage.tsx`（包 `<BackendStatusProvider>` 与 `<WindowShell>`），挂入 `frontend/src/App.tsx` `/window/settings`；在 `SettingsToolbar.tsx` 增补「独立窗口」轻按钮（不改 `DesktopSettingsPanel.tsx` 行数）。
4. **自动化 `heartbeat` 与 `failed_runs_only` 低打扰策略**：
   - 扩展 `server/helpers/automation-store.js`（additive `schedule_mode` / `notify_policy` 列，`heartbeat` 固定间隔不叠加指数退避，提供 `setScheduleNotifyPolicy`）。
   - 扩展 `server/helpers/automation/automation-runner.js`（`shouldNotifyScheduleRun` 控制提醒写入与失败触达）与 `server/routes/automation.js`（透传参数并暴露 `POST /api/schedules/:id/notify-policy`）。
5. **先测后验与零代签**：
   - 新增 HK-01 后端测试 `test/m4-ecosystem-closeout.test.mjs` 与前端组件测 `SkillDropZone.test.tsx` / `SettingsWindowPage.test.tsx`，登记 `test/impact-map.json`。
   - 离屏 Electron `:9223` 实拍 `UI-848` 截图落 `acceptance/m4-ecosystem-closeout-2026-12-27/`；2026-12-27 经 owner 实机验收原话「行。」翻 `UI-848` 为 `verified`（dev Electron 边界内，提交 `a7f8bc670`），本包正式收口 `completed`（0 新依赖、0 棘轮放宽，单包串行槽位已空出）。

## 一进一出与边界

- 明确排除：MCP App 受控沙箱域（`src/main/gen-ui/scheme.js`、`csp.js`、`McpAppCard.tsx` 已在位，不重建）。
- 0 新依赖；0 棘轮放宽；不改 7 个独立仓与 `vendor/`；`DesktopSettingsPanel.tsx` 行数不变；`server/helpers/` 顶层文件数冻结 59。
