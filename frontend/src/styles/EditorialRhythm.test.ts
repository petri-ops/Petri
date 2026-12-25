// A3 排版留白 — HK-01 红绿先行消费测试。
// 三纪律（东方排版语境）：①标题更宽字距 + 更重字重 ②技术/英文标签横排小字注脚
// ③落印位（标题下方极小标记）+ 内容占比留白纪律。
// 红线：不新增 accent 引用（ratchet 只减不增）；落印位用中性 token；不改 ratchet 基线。
// UI-752：设置页视觉语言改由纯 CSS settings-redesign.css 承载（CSS module 零局部类会被
// 生产构建整文件摇树）；本测试随之读纯 CSS，选择器不再带 :global(...) 包裹。
// 观感零代签：静态测试只证明结构，不声明视觉通过。

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WELCOME_CSS = path.join(ROOT, 'pages', 'welcome.module.css');
const SETTINGS_CSS = path.join(ROOT, 'components', 'desktop', 'settings-redesign.css');
const read = (p: string) => fs.readFileSync(p, 'utf8');
const block = (css: string, selector: string) =>
  css.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';

describe('A3 editorial rhythm (欢迎页 + 设置页)', () => {
  it('welcome greeting uses wider tracking with heavy weight (竖排标题重量转译)', () => {
    const g = block(read(WELCOME_CSS), '.greeting');
    expect(g).toMatch(/font-weight:\s*700/);
    expect(g, 'greeting must have letter-spacing').toMatch(/letter-spacing:\s*[\d.]+em/);
    const ls = Number(g.match(/letter-spacing:\s*([\d.]+)em/)?.[1] ?? 0);
    expect(ls, 'tracking must be wider than body (>=0.03em)').toBeGreaterThanOrEqual(0.03);
  });

  it('welcome subtitle is the horizontal footnote role (英/技术标签位)', () => {
    const s = block(read(WELCOME_CSS), '.welcomeSub');
    expect(s).toMatch(/letter-spacing:\s*[\d.]+em/);
    expect(s).toMatch(/--petri-text-secondary|--petri-text-tertiary/);
  });

  it('settings visible section heading tracking widened (>=0.03em), neutral seal present', () => {
    const css = read(SETTINGS_CSS);
    // 锚定行首的通用分区标题规则：BLOCK-521 W2 另有更具体的
    // `.petri-settings-section--soft > .petri-settings-section__heading h3`（字重 700），
    // 不锚定会先命中它。
    const title = css.match(/^\[role='dialog'\]\[aria-label='设置'\] \.petri-settings-section__heading h3\s*\{([^}]*)\}/m)?.[1] ?? '';
    expect(title, 'visible section heading rule must exist').not.toBe('');
    expect(title).toMatch(/font-weight:\s*600/);
    const ls = Number(title.match(/letter-spacing:\s*([\d.]+)em/)?.[1] ?? 0);
    expect(ls, 'visible heading tracking must widen (was 0.01em)').toBeGreaterThanOrEqual(0.03);
    // 2026-12-25 用户裁决：移除设置页标题下方装饰性落印小方点。
    expect(css, 'decorative seal dot removed from visible heading').not.toContain('.petri-settings-section__heading::after');
    expect(css, 'decorative seal dot removed from hidden panel title').not.toContain('.petri-settings-seal::after');
  });

  it('settings headings introduce no accent token (ratchet only-tighten)', () => {
    const css = read(SETTINGS_CSS);
    const title = css.match(/^\[role='dialog'\]\[aria-label='设置'\] \.petri-settings-section__heading h3\s*\{([^}]*)\}/m)?.[1] ?? '';
    expect(title).not.toMatch(/--petri-accent/);
  });

  it('no new bare-color literals in the touched CSS blocks', () => {
    for (const file of [WELCOME_CSS, SETTINGS_CSS]) {
      const css = read(file);
      const touched = block(css, '.greeting') + block(css, '.welcomeSub');
      expect(touched).not.toMatch(/#[0-9a-fA-F]{3,8}|rgba?\(/);
    }
  });
});
