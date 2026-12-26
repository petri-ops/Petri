/**
 * UI-753 / HK-01 — 设置页「关于」分区：版本检查与升级按钮入口（用户裁决「放到关于」）。
 *
 * 背景：UI-704 把手动更新检查折进「数据与维护」底部折叠条（用户实机找两轮没找到，
 * 2026-12-05 实机复现确认藏得过深）。用户裁决：放到「关于」——新增 core 分区
 * `about`（版本、更新与升级），UpdateChecker 从维护区迁入，当前版本号经 vite
 * define `__PETRI_VERSION__`（package.json 版本，构建期注入，零 updater IPC 触碰
 * ——BLOCK-522 并行线正在 updater 面迭代，零触碰）。
 *
 * 红阶段：about 分区/AboutSection/define 均不存在 → 断言即红。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const panelDir = here;
const read = (p: string) => readFileSync(resolve(panelDir, p), 'utf8');

describe('UI-753 设置页「关于」分区', () => {
  it('types：about 为 core 分区（版本、更新与升级）', () => {
    const types = read('types.ts');
    expect(types).toContain("| 'about'");
    expect(types).toMatch(/id: 'about', label: '关于', description: '版本与本地主权信息', icon: 'info', tier: 'core'/);
  });

  it('SettingsNav：系统组收录 about（UI-815 IA v3：usage 并入 maintenance）', () => {
    const nav = read('SettingsNav.tsx');
    expect(nav).toMatch(/\{ label: '系统', ids: \['maintenance', 'about'\] \}/);
  });

  it('AboutSection 在场：品牌字标 + 当前版本；UpdateChecker 已按 UI-817 裁决退役', () => {
    expect(existsSync(resolve(panelDir, 'sections/AboutSection.tsx')), 'AboutSection.tsx 应存在').toBe(true);
    const src = read('sections/AboutSection.tsx');
    expect(src).not.toContain('UpdateChecker');
    expect(src).toContain('__PETRI_VERSION__');
    expect(src).toContain('APP_NAME');
  });

  it('面板接线：activeSection === about 渲染 AboutSection', () => {
    const panel = read('../DesktopSettingsPanel.tsx');
    expect(panel).toContain("activeSection === 'about' && <AboutSection />");
    expect(panel).toContain("sections/AboutSection'");
  });

  it('维护区退役更新入口：不再含 UpdateChecker / 手动检查更新折叠条', () => {
    const maintenance = read('MaintenanceSection.tsx');
    expect(maintenance).not.toContain('UpdateChecker');
    expect(maintenance).not.toContain('手动检查更新');
  });

  it('搜索索引：settingsSearch SETTINGS_SEARCH_INDEX 含 about（第三份分区真源，漏加=nav 过滤掉）', () => {
    const idx = readFileSync(resolve(panelDir, '../../../lib/settingsSearch.ts'), 'utf8');
    expect(idx).toMatch(/id: 'about',/);
    expect(idx).toContain("label: '关于',");
  });

  it('构建期版本注入：vite define __PETRI_VERSION__（读 package.json，零 updater IPC 触碰）', () => {
    const cfg = readFileSync(resolve(panelDir, '../../../../vite.config.ts'), 'utf8');
    expect(cfg).toContain('__PETRI_VERSION__');
    expect(cfg).toContain('package.json');
  });
});
