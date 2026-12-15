/**
 * UI-751 / HK-01 — MD 预览目录面板窄栏自适应契约。
 *
 * 用户实机反馈（2026-12-03）：「这种界面变小的情况，目录应该是随着窗口变化的吧？
 * 位置字体状态不变，可以上下滑动展示？」——原实现 `.workspaceMdTocPanel` 宽度
 * `min(220px, 56%)`：宿主栏变窄时面板被压成 56%（~150px），CJK 条目省略号到不可读。
 * 口径（用户原话）：位置/字体/状态不变，宽度不随宿主栏缩水，长目录上下滚动展示。
 *
 * 契约钉（读 project-workspace.module.css 源码断言）：
 * ①面板固定宽 220px（禁止 min(...,56%) 型相对收缩）+ max-width 兜底防超宿主；
 * ②锚定语义不变（absolute + top/left/bottom 同值）——「位置不变」；
 * ③overflow auto 在场 + ::-webkit-scrollbar 可见化（css-theme 红线：覆盖式滚动条
 *   环境下不显式样式 = 长目录看起来像被截断）。
 *
 * 红阶段：宽度仍是 min(220px,56%)、无 scrollbar 样式 → 断言即红。
 */
import { describe, expect, it } from 'vitest';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCssLogical } from '../../styles/cssLogicalRead';

const here = dirname(fileURLToPath(import.meta.url));
const css = readCssLogical(resolve(here, '../project-workspace.module.css'));

function extractBlock(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} 定义应在场`).toBeGreaterThan(-1);
  const end = css.indexOf('}', start);
  return css.slice(start, end);
}

describe('UI-751 MD 目录面板窄栏契约', () => {
  it('面板固定宽 220px，禁相对收缩（min(...,56%) 退役），max-width 兜底不超宿主', () => {
    const block = extractBlock('.workspaceMdTocPanel');
    expect(block).toContain('width: 220px');
    expect(block).not.toMatch(/width:\s*min\(/);
    expect(block).toContain('max-width: calc(100% - 24px)');
  });

  it('锚定语义不变：absolute + top 42 / left 10 / bottom 14（位置不动的口径钉）', () => {
    const block = extractBlock('.workspaceMdTocPanel');
    expect(block).toContain('position: absolute');
    expect(block).toContain('top: 42px');
    expect(block).toContain('left: 10px');
    expect(block).toContain('bottom: 14px');
  });

  it('长目录滚动可见：overflow auto 在场 + ::-webkit-scrollbar 显式样式（面板块内）', () => {
    const block = extractBlock('.workspaceMdTocPanel');
    expect(block).toMatch(/overflow:\s*auto/);
    // scrollbar 块必须紧跟面板定义（同文件、面板之后 400 字符内），否则覆盖式
    // 滚动条环境下滚动条不可见 → 长目录看似截断（css-theme 视觉验收红线 3）
    const start = css.indexOf('.workspaceMdTocPanel {');
    const after = css.slice(start, start + 900);
    expect(after).toMatch(/\.workspaceMdTocPanel::-webkit-scrollbar\b/);
    expect(after).toMatch(/::-webkit-scrollbar-thumb\b/);
  });

  it('条目形态不变：字号/省略号/层级缩进保持（「字体状态不变」口径钉）', () => {
    const item = extractBlock('.workspaceMdTocItem');
    expect(item).toMatch(/font-size:\s*var\(--petri-font-size-sm/);
    expect(item).toMatch(/text-overflow:\s*ellipsis/);
    expect(item).toMatch(/white-space:\s*nowrap/);
  });

  it('条目禁止 flex 收缩（纵向 flex 容器内 shrink 默认值会把全部条目压扁、overflow 永不触发）', () => {
    const item = extractBlock('.workspaceMdTocItem');
    expect(item).toMatch(/flex-shrink:\s*0/);
  });
});
