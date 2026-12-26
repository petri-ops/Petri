import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  HighlightedCode,
  codeLanguageForFile,
  isCodeHighlightReady,
  normalizeCodeLanguage,
  whenCodeHighlightReady,
} from './CodeHighlight';

afterEach(cleanup);

beforeAll(async () => {
  // BLOCK-106 P1：highlight.js 改为按需加载（不再进首屏关键 chunk），语言注册表
  // 只有就位后才可判定；所有严格语言断言必须先等就绪。
  expect(await whenCodeHighlightReady()).toBe(true);
});

describe('CodeHighlight', () => {
  it('maps common workspace script extensions', () => {
    expect(codeLanguageForFile('analysis.py')).toBe('python');
    expect(codeLanguageForFile('analysis.R')).toBe('r');
    expect(codeLanguageForFile('scripts/install.sh')).toBe('bash');
    expect(codeLanguageForFile('config.yaml')).toBe('yaml');
    expect(codeLanguageForFile('notes.txt')).toBeNull();
  });

  it('normalizes fenced aliases and rejects unknown languages', () => {
    expect(normalizeCodeLanguage('py')).toBe('python');
    expect(normalizeCodeLanguage('shell')).toBe('bash');
    expect(normalizeCodeLanguage('language-ts')).toBe('typescript');
    expect(normalizeCodeLanguage('tree')).toBeNull();
    // BLOCK-154 波次 1：core+宽清单按需注册。原 BLOCK-106「覆盖不退化」初衷保留——
    // 科学计算/生物信息面语言必须在列（红绿先行锚：清单外语言须诚实降级纯文本）。
    expect(normalizeCodeLanguage('latex')).toBe('latex');
    expect(normalizeCodeLanguage('julia')).toBe('julia');
    expect(normalizeCodeLanguage('dockerfile')).toBe('dockerfile');
    expect(normalizeCodeLanguage('go')).toBe('go');
    expect(normalizeCodeLanguage('elixir')).toBeNull();
  });

  it('highlights known code without interpreting source as markup', () => {
    const { container } = render(
      <pre>
        <HighlightedCode code={'value = "<script>"'} language="python" />
      </pre>,
    );
    expect(container.querySelector('code.hljs.language-python')).not.toBeNull();
    expect(container.textContent).toContain('<script>');
    expect(container.querySelector('script')).toBeNull();
  });

  it('enhances bash highlighting for commands, flags, args, operators, and escapes markup', () => {
    const { container } = render(
      <pre>
        <HighlightedCode
          code={'npm install && cd frontend --watch <script> # comment'}
          language="bash"
        />
      </pre>,
    );
    const builtIns = Array.from(container.querySelectorAll('.hljs-built_in')).map((el) => el.textContent);
    const keywords = Array.from(container.querySelectorAll('.hljs-keyword')).map((el) => el.textContent);
    const attrs = Array.from(container.querySelectorAll('.hljs-attr')).map((el) => el.textContent);
    const strings = Array.from(container.querySelectorAll('.hljs-string')).map((el) => el.textContent);
    const comments = Array.from(container.querySelectorAll('.hljs-comment')).map((el) => el.textContent);

    expect(builtIns).toContain('npm');
    expect(builtIns).toContain('cd');
    expect(keywords).toContain('&&');
    expect(attrs).toContain('--watch');
    expect(strings).toContain('install');
    expect(strings).toContain('frontend');
    expect(comments.join('')).toContain('# comment');
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>');
  });

  it('未就位时诚实降级：不猜语言、渲染纯文本，就位后升级上色', async () => {
    // 独立模块实例（resetModules）以复现「chunk 尚未到货」的启动窗口
    vi.resetModules();
    const fresh = await import('./CodeHighlight');
    expect(fresh.isCodeHighlightReady()).toBe(false);
    expect(fresh.normalizeCodeLanguage('py')).toBeNull();
    const { container } = render(
      <pre>
        <fresh.HighlightedCode code="value = 1" language="python" />
      </pre>,
    );
    expect(container.querySelector('code.hljs')).toBeNull();
    expect(container.textContent).toContain('value = 1');

    expect(await fresh.whenCodeHighlightReady()).toBe(true);
    await waitFor(() => expect(fresh.normalizeCodeLanguage('py')).toBe('python'));
    expect(isCodeHighlightReady()).toBe(true);
  });
});
