import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const read = (name: string) => fs.readFileSync(path.join(DIR, name), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

describe('WorkingTreeReview style contract (UI-831)', () => {
  it('CodeReviewDrawer 零硬编码色值、零无限脉冲、入场动画受 reduced-motion 门控', () => {
    const raw = read('CodeReviewDrawer.module.css');
    const css = stripComments(raw);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(\s*\d/);
    expect(css).not.toMatch(/var\(--petri-accent/);
    expect(css).not.toMatch(/\binfinite\b/);
    expect(css).not.toMatch(/transition(?:-property)?\s*:\s*[^;]*\ball\b/);
    expect(css).not.toMatch(/transition[a-z-]*:\s*[^;]*\d*\.?\d+m?s/);
    expect(raw).toMatch(/html:not\(\[data-motion='reduced'\]\)\)\s+\.drawerBackdrop\s*\{[^}]*animation:\s*fadeIn\s+var\(--petri-duration-fast\)/);
    expect(raw).toMatch(/html:not\(\[data-motion='reduced'\]\)\)\s+\.drawerPanel\s*\{[^}]*animation:\s*slideIn\s+var\(--petri-duration-base\)/);
    expect(css).toContain('.drawerBtn:active:not(:disabled)');
  });

  it('ReviewMode 与 WorkingTreeReview 零 transition: all、零字面时长、浮层动画受控且有按压反馈', () => {
    for (const name of ['ReviewMode.css', 'WorkingTreeReview.css']) {
      const css = stripComments(read(name));
      expect(css, name).not.toMatch(/transition(?:-property)?\s*:\s*[^;]*\ball\b/);
      expect(css, name).not.toMatch(/transition[a-z-]*:\s*[^;]*\d*\.?\d+m?s/);
    }
    const reviewRaw = read('ReviewMode.css');
    expect(reviewRaw).toMatch(/html:not\(\[data-motion='reduced'\]\)\s+\.rvw-hover-preview\s*\{[^}]*animation:\s*rvw-menu-in\s+var\(--petri-duration-fast\)/);
    expect(reviewRaw).toMatch(/html:not\(\[data-motion='reduced'\]\)\s+\.rvw-overflow-menu\s*\{[^}]*animation:\s*rvw-menu-in\s+var\(--petri-duration-fast\)/);
    for (const sel of ['.wt-hunk-btn:active', '.rvw-view-switch-btn:active', '.rvw-acc-row:active', '.rvw-history-row:active']) {
      expect(reviewRaw).toContain(sel);
    }
    const wtRaw = read('WorkingTreeReview.css');
    expect(wtRaw).toContain('.wt-btn:active:not(:disabled)');
    expect(wtRaw).toContain('.wt-icon-btn:active:not(:disabled)');
  });
});
