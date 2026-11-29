import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * BLOCK-521 W2 · owner 裁决「设置页 = 方案 B」契约：
 * 去整页外框 + 外观/语音轻量底色卡 + 分区标题左对齐加权。
 * 不动 IA 骨架、分区顺序、控件语义——只钉呈现面 class 与 token。
 */
const css = readFileSync(resolve(__dirname, 'settings-redesign.module.css'), 'utf8');
const appearance = readFileSync(
  resolve(__dirname, 'DesktopSettingsPanel/sections/AppearanceSection.tsx'),
  'utf8',
);
const speech = readFileSync(
  resolve(__dirname, 'DesktopSettingsPanel/sections/ChannelPreferencePanel.tsx'),
  'utf8',
);

describe('BLOCK-521 W2 设置页 B 方案', () => {
  it('整页外框已去：.petri-settings-content 不含 1px 外框 / radius / 整页 margin', () => {
    const start = css.indexOf('.petri-settings-content) {');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('}', start));
    expect(block).not.toMatch(/border:\s*1px\s+solid/);
    expect(block).not.toMatch(/border-radius:/);
    expect(block).not.toMatch(/margin:\s*8px/);
  });

  it('外观与语音两分区均挂 --soft modifier（不改 IA/控件语义）', () => {
    expect(appearance).toContain('petri-settings-section--soft');
    expect(speech).toContain('petri-settings-section--soft');
  });

  it('--soft 规则用 --petri-bg-subtle 轻量底色 + border-card 语义边', () => {
    const start = css.indexOf('.petri-settings-section--soft)');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('}', start));
    expect(block).toContain('var(--petri-bg-subtle)');
    expect(block).toMatch(/var\(--petri-border-card\)/);
  });

  it('标题左对齐加权：font-weight 700（不新增字号、不新增 accent）', () => {
    const start = css.indexOf('.petri-settings-section--soft)');
    expect(start).toBeGreaterThan(-1);
    const tail = css.slice(start);
    const heading = tail.indexOf('h3');
    expect(heading).toBeGreaterThan(-1);
    expect(tail.slice(heading, heading + 300)).toMatch(/font-weight:\s*700/);
  });
});
