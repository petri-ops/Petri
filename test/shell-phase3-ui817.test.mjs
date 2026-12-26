/**
 * UI-817 / HK-01 — Phase 3 冗余清零 + 异常提示根治 + 主壳层纯粹化契约（红绿先行）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

test('UI-817-1: 5 项 owner 裁决冗余模块已物理删除且宿主不再引用', () => {
  for (const rel of [
    'frontend/src/components/desktop/DesktopSettingsPanel/VisionRoleBinding.tsx',
    'frontend/src/components/desktop/DesktopSettingsPanel/sections/RemoteTargets.tsx',
    'frontend/src/components/desktop/DesktopSettingsPanel/sections/DecisionConfigPanel.tsx',
    'frontend/src/components/desktop/DesktopSettingsPanel/sections/DecisionUsagePanel.tsx',
    'frontend/src/components/desktop/DesktopSettingsPanel/sections/UpdateChecker.tsx',
  ]) {
    assert.equal(exists(rel), false, `冗余模块应已删除：${rel}`);
  }
  const dev = read('frontend/src/components/desktop/DesktopSettingsPanel/sections/DeveloperSection.tsx');
  for (const banned of ['RemoteTargets', 'DecisionConfigPanel', 'DecisionUsagePanel', 'telemetry']) {
    assert.ok(!dev.includes(banned), `DeveloperSection 不得再引用 ${banned}`);
  }
  const about = read('frontend/src/components/desktop/DesktopSettingsPanel/sections/AboutSection.tsx');
  assert.ok(!about.includes('UpdateChecker'), 'AboutSection 不得再引用 UpdateChecker');
});

test('UI-817-2: CrashNoticeBanner 文案消除误解、支持同会话记忆与「不再提示」', () => {
  const src = read('frontend/src/components/desktop/CrashNoticeBanner.tsx');
  assert.ok(!src.includes('本地记录，未上传'), '不得再出现易误解文案「本地记录，未上传」');
  assert.match(src, /data-testid="crash-notice-never"/, '须提供「不再提示」按钮');
  assert.match(src, /sessionStorage/, '须使用 sessionStorage 记住同会话已关闭状态');
  assert.match(src, /crashNotice:\s*false/, '「不再提示」须写入 crashNotice: false 偏好');
});

test('UI-817-3: LeftPanel 移除每行联邦地球标与冗余「工作台」可见大标题', () => {
  const src = read('frontend/src/components/workspace-panels/LeftPanel.tsx');
  assert.ok(!src.includes('fed-conv-toggle'), '项目行不得再挂 fed-conv-toggle 地球按钮');
  assert.ok(!src.includes('leftQuickSectionLabel'), 'QuickActions 不得再渲染孤立的「工作台」分组标题');
  assert.match(src, /aria-label="工作台"/, 'QuickActions 容器须保留无障碍 aria-label');
});

test('UI-817-4: TitleBar / ColumnizedTitleBar 去重复媒体查询且暗色块双选择器', () => {
  const titleBarCss = read('frontend/src/components/desktop/TitleBar.module.css');
  const mqCount = (titleBarCss.match(/@media\s*\(max-width:\s*1200px\)/g) || []).length;
  assert.equal(mqCount, 1, `TitleBar.module.css @media (max-width: 1200px) 应合并为 1 处（实得 ${mqCount}）`);
  assert.match(titleBarCss, /html\[data-theme='dark'\]\s*\.titleBar,\s*\[data-theme='dark'\]\s*\.titleBar/);

  const colCss = read('frontend/src/components/desktop/titlebar/ColumnizedTitleBar.module.css');
  assert.match(colCss, /html\[data-theme='dark'\]\s*\.columnHeader,\s*\[data-theme='dark'\]\s*\.columnHeader/);
});

test('UI-817-5: Welcome 收编「打开项目管理」进顶行，App 去重复边界与裸色遮罩', () => {
  const welcome = read('frontend/src/pages/welcome.tsx');
  const topRowStart = welcome.indexOf('className={styles.composerTopRow}');
  const chatMountStart = welcome.indexOf('className={styles.chatMount}');
  const projectsEntryIdx = welcome.indexOf('data-testid="projects-entry"');
  assert.ok(topRowStart > 0 && chatMountStart > topRowStart && projectsEntryIdx > topRowStart && projectsEntryIdx < chatMountStart, 'projects-entry 须收编至 composerTopRow 内');

  const app = read('frontend/src/App.tsx');
  assert.doesNotMatch(app, /<RouteErrorBoundary surface="app">\s*<RouteErrorBoundary>/, 'isWindowSurface 不得双层嵌套 RouteErrorBoundary');
  assert.ok(!app.includes('rgba(24,24,27,0.4)'), 'App 移动抽屉遮罩不得写裸 rgba 色值');
  assert.ok(!app.includes("transition: 'margin-left 0.25s ease'"), 'App main 过渡须走 duration/ease token');
});
