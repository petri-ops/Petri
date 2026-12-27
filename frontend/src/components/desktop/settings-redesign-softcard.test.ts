import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * UI-846 · 设置页两平面 + 内嵌发丝分组列表契约（承接 BLOCK-521 W2，响应 owner 消除卡片堆叠裁决）：
 * 右栏纯画布（--petri-bg-surface）+ 组外小标题 + 单层 .petri-settings-group 发丝框，
 * 组内 details 退化为全宽发丝行，杜绝卡片叠卡片。
 */
const css = [
  readFileSync(resolve(__dirname, 'settings-redesign.css'), 'utf8'),
  readFileSync(resolve(__dirname, 'settings-inset-groups.css'), 'utf8'),
].join('\n');
const appearance = readFileSync(
  resolve(__dirname, 'DesktopSettingsPanel/sections/AppearanceSection.tsx'),
  'utf8',
);
const speech = readFileSync(
  resolve(__dirname, 'DesktopSettingsPanel/sections/ChannelPreferencePanel.tsx'),
  'utf8',
);

describe('UI-846 设置页两平面 + 内嵌发丝分组列表', () => {
  it('整页外框已去：.petri-settings-content 使用纯表面底色且不含外框 / radius / 整页 margin', () => {
    const start = css.indexOf('.petri-settings-content {');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('}', start));
    expect(block).toContain('var(--petri-bg-surface)');
    expect(block).not.toMatch(/border:\s*1px\s+solid/);
    expect(block).not.toMatch(/border-radius:/);
    expect(block).not.toMatch(/margin:\s*8px/);
  });

  it('外观与语音两分区均使用 --soft 语义外层与单层 .petri-settings-group 内嵌分组', () => {
    expect(appearance).toContain('petri-settings-section--soft');
    expect(appearance).toContain('petri-settings-group');
    expect(speech).toContain('petri-settings-section--soft');
    expect(speech).toContain('petri-settings-group');
  });

  it('.petri-settings-group 承担单层发丝框（亮 surface / 暗 subtle + border-card，零投影堆叠）', () => {
    const start = css.indexOf('.petri-settings-group {');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('}', start));
    expect(block).toContain('var(--petri-bg-surface)');
    expect(block).toMatch(/var\(--petri-border-card\)/);
    expect(block).not.toContain('box-shadow:');
    expect(css).toContain('.petri-settings-group .petri-settings-advanced-details');
  });

  it('子分组标题落在分组框之外：font-weight 600 + 宽字距（不新增 accent）', () => {
    const start = css.indexOf('.petri-settings-section__heading h3');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('}', start));
    expect(block).toMatch(/font-weight:\s*600/);
    expect(block).not.toContain('--petri-accent');
  });
});
