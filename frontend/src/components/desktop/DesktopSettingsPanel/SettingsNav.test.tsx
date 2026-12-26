import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsNav } from './SettingsNav';
import { normalizeInitialSection, SETTINGS_SECTIONS, type SettingsSection } from './types';

afterEach(cleanup);

const allSectionIds = new Set<SettingsSection>(SETTINGS_SECTIONS.map((item) => item.id));

function renderNav(activeSection: SettingsSection = 'appearance') {
  const onSelect = vi.fn();
  render(
    <SettingsNav
      visibleSectionIds={allSectionIds}
      activeSection={activeSection}
      onSelect={onSelect}
    />,
  );
  return { onSelect };
}

describe('UI-815 设置页 IA v3 — 左栏 core 6 组 + 高级折叠', () => {
  it('core 6 组：appearance/models/speech/decisions/maintenance/about 常驻左栏', () => {
    const coreIds = SETTINGS_SECTIONS.filter((item) => item.tier === 'core').map((item) => item.id);
    expect(coreIds).toEqual(['appearance', 'models', 'speech', 'decisions', 'maintenance', 'about']);
  });

  it('IA v3 合并：desktop/keymap/usage/network/diagnostics/experimental 不再独立占导航，单行无副标题', () => {
    renderNav('appearance');
    const navButtons = screen.getAllByRole('button').filter((b) => b.className.includes('petri-settings-nav__item'));
    expect(navButtons.length).toBe(6);
    expect(navButtons.every((b) => b.querySelector('small') === null)).toBe(true);
    expect(screen.queryByText('通知与桌面')).toBeNull();
    expect(screen.queryByText('用量与资源')).toBeNull();
    expect(screen.queryByText('快捷键')).toBeNull();
    expect(screen.queryByText('联网与代理')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /高级/ }));
    expect(screen.getByText('开发者与诊断')).toBeTruthy();
  });

  it('高级分组默认收起，手动展开后可见开发者与诊断', () => {
    renderNav('appearance');
    const toggle = screen.getByRole('button', { name: /高级/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByText('实验特性')).toBeNull();
    expect(screen.getByText('开发者与诊断')).toBeTruthy();
    expect(screen.queryByText('运行时与诊断')).toBeNull();
  });

  it('旧深链 diagnostics 归一到 compute（开发者与诊断，诊断折叠块自动展开）', () => {
    expect(normalizeInitialSection('diagnostics')).toBe('compute');
    renderNav('compute');
    expect(screen.getByText('开发者与诊断')).toBeTruthy();
    expect(screen.queryByText('运行时与诊断')).toBeNull();
  });

  it('深链归一：旧 id 全部映射到合入后的分区；非法值不产生未知分区', () => {
    expect(normalizeInitialSection('desktop')).toBe('appearance');
    expect(normalizeInitialSection('keymap')).toBe('appearance');
    expect(normalizeInitialSection('reasoning')).toBe('models');
    expect(normalizeInitialSection('usage')).toBe('maintenance');
    expect(normalizeInitialSection('general')).toBe('maintenance');
    expect(normalizeInitialSection('network')).toBe('compute');
    expect(normalizeInitialSection('diagnostics')).toBe('compute');
    expect(normalizeInitialSection('experimental')).toBe('compute');
    expect(normalizeInitialSection('models')).toBe('models');
    expect(normalizeInitialSection('made-up-section')).toBeUndefined();
    expect(normalizeInitialSection(undefined)).toBeUndefined();
  });

  it('配置迁移（原 general 分区）并入 maintenance：其 id 不再出现在导航列表', () => {
    expect(SETTINGS_SECTIONS.some((item) => item.id === 'general')).toBe(false);
    expect(SETTINGS_SECTIONS.some((item) => item.id === 'maintenance')).toBe(true);
  });
});
