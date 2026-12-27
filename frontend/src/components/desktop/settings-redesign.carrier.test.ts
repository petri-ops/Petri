/**
 * UI-752 / HK-01 — settings-redesign 样式必须以纯 CSS 承载（生产构建防摇树）。
 *
 * 用户实机抓真（2026-12-05）：同一份 bundle，dev 设置页 nav=264px（BLOCK-521 W2
 * B 方案生效），装包 nav=176px（退回 desktop.css 基础形态）——CDP 量测 + PrintWindow
 * 截图双证。根因=settings-redesign.module.css 为纯副作用导入（App.tsx）且**零局部
 * 类**（82 条规则全部 `[role='dialog'][aria-label='设置'] ... :global(...)` 形态），
 * vite8/rolldown 生产构建将「无导出的 CSS module」整文件 tree-shake（产物 grep 证
 * 据：role= 选择器 0 条、82 条规则全部缺失）；dev 不摇树所以永远「开发栈效果好」。
 *
 * 契约钉（防复发三钉）：
 * ①设计规则必须住在纯 CSS 文件 settings-redesign.css（副作用导入不可摇）；
 * ②纯 CSS 内禁止 :global() 伪函数（普通 CSS 里是未知伪类，整条规则会被浏览器丢弃）；
 * ③module 形态退役（文件不存在），App.tsx 导入指向纯 CSS。
 *
 * 红阶段：settings-redesign.css 不存在、App.tsx 仍导入 .module.css → 断言即红。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const plainCssPath = resolve(root, 'frontend/src/components/desktop/settings-redesign.css');
const insetCssPath = resolve(root, 'frontend/src/components/desktop/settings-inset-groups.css');
const moduleCssPath = resolve(root, 'frontend/src/components/desktop/settings-redesign.module.css');
const appTsx = readFileSync(resolve(root, 'frontend/src/App.tsx'), 'utf8');

describe('UI-752 settings-redesign 纯 CSS 承载契约', () => {
  it('纯 CSS 文件在场且保留关键规则（nav 264 / 折叠组 / 拖宽把手；UI-815 去重复脚注）', () => {
    expect(existsSync(plainCssPath), 'settings-redesign.css 应存在（纯 CSS）').toBe(true);
    const css = readFileSync(plainCssPath, 'utf8');
    expect(css).toMatch(/\[role='dialog'\]\[aria-label='设置'\] \.petri-settings-nav \{/);
    expect(css).toContain('width: 264px');
    expect(css).toContain('__group-toggle');
    expect(css).not.toContain('__footnote');
    expect(css).toContain('settings-resize-handle');
  });

  it('纯 CSS 内禁止 :global()（未知伪类会被浏览器整条丢弃）', () => {
    const css = readFileSync(plainCssPath, 'utf8');
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toContain(':global(');
  });

  it('App.tsx 导入指向纯 CSS；module 形态退役（文件删除）', () => {
    expect(appTsx).toContain("import '@/components/desktop/settings-redesign.css'");
    expect(appTsx).toContain("import '@/components/desktop/settings-inset-groups.css'");
    expect(appTsx).not.toContain('settings-redesign.module.css');
    expect(existsSync(moduleCssPath), 'module 文件应删除（防再走可摇树通道）').toBe(false);
  });

  it('关键规则计数守恒：UI-846 纯 CSS（主体 + 内嵌分组伴随表）合计顶层规则数 = 126 条（一条不丢）', () => {
    expect(existsSync(insetCssPath), 'settings-inset-groups.css 应存在（纯 CSS）').toBe(true);
    const css = [readFileSync(plainCssPath, 'utf8'), readFileSync(insetCssPath, 'utf8')].join('\n');
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const count = (stripped.match(/[^{}]+\{[^{}]*\}/g) || []).length;
    expect(count, 'UI-846 纯 CSS 规则计数').toBe(126);
  });
});
