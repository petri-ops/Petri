import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarkdownViewer } from './MarkdownViewer';
import { createMarkdownHostComponents, createResultMarkdownComponents } from './markdownComponents';

/**
 * BLOCK-142（成果面切片 E·renderer 补课）契约由 MarkdownViewer 承接；P2 增加 text 源与宿主注入用例。
 *
 * 契约（docs/block-142-artifact-plane-renderers-plan.md §1.1）：
 *   - props { url, name }：fetch 产物 URL 文本 → react-markdown 渲染；
 *   - remarkPlugins 仅 [remarkGfm]（GFM 表格/删除线），**不加 rehype-raw**——
 *     raw HTML 不渲染为元素（XSS 安全默认）；
 *   - 文本获取失败如实显示错误（role=alert）。
 */

function mockFetchText(body: string, ok = true): ReturnType<typeof vi.fn> {
  return vi.fn(() => Promise.resolve({ ok, status: ok ? 200 : 404, text: () => Promise.resolve(body) }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('MarkdownViewer（BLOCK-334 P2 唯一 Markdown viewer，承接 BLOCK-142 切片 E 契约）', () => {
  it('保留围栏代码的语法分类，行内代码保持原文', () => {
    const text = ['# 配置', '使用 `mode`', '', '```json', '{"mode":"fast","limit":3}', '```'].join('\n');
    const { container } = render(<MarkdownViewer source={{ kind: 'text', text }} name="config.md" />);
    expect(container.querySelector('pre .hljs-attr')?.textContent).toBe('"mode"');
    expect(container.querySelector('pre .hljs-string')?.textContent).toBe('"fast"');
    expect(container.querySelector('pre .hljs-number')?.textContent).toBe('3');
    expect(container.querySelector('p code')?.textContent).toBe('mode');
  });

  it('fetch 产物文本并渲染 GFM 表格（remark-gfm 生效）', async () => {
    vi.stubGlobal('fetch', mockFetchText([
      '| 基因 | log2FC |',
      '| --- | --- |',
      '| TP53 | 2.4 |',
      '',
      '~~待复核~~ 与 **显著**',
    ].join('\n')));
    const { container, getByTestId } = render(
      <MarkdownViewer source={{ kind: 'url', url: "http://mock/deg.md" }} name="deg.md" />,
    );
    await waitFor(() => expect(getByTestId('markdown-viewer')).toBeTruthy());
    const table = container.querySelector('table');
    expect(table).not.toBeNull();
    expect(table?.querySelectorAll('th')).toHaveLength(2);
    expect(table?.textContent).toContain('TP53');
    expect(table?.textContent).toContain('2.4');
    expect(container.textContent).toContain('待复核');
    expect(container.textContent).toContain('显著');
  });

  it('默认禁 raw HTML：内联 HTML 不渲染为元素（无 rehype-raw 的 XSS 安全默认）', async () => {
    vi.stubGlobal('fetch', mockFetchText(
      '前文\n\n<img src=x onerror="alert(1)">\n\n<script>window.pwned=1</script>\n\n后文',
    ));
    const { container, getByTestId } = render(
      <MarkdownViewer source={{ kind: 'url', url: "http://mock/evil.md" }} name="evil.md" />,
    );
    await waitFor(() => expect(getByTestId('markdown-viewer')).toBeTruthy());
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('[onerror]')).toBeNull();
    expect(container.textContent).toContain('后文');
  });

  it('url 变化时重新取数（产物切换）', async () => {
    const fetchMock = mockFetchText('# 第一份');
    vi.stubGlobal('fetch', fetchMock);
    const { rerender, getByTestId } = render(
      <MarkdownViewer source={{ kind: 'url', url: "http://mock/a.md" }} name="a.md" />,
    );
    await waitFor(() => expect(getByTestId('markdown-viewer')).toBeTruthy());
    rerender(<MarkdownViewer source={{ kind: 'url', url: "http://mock/b.md" }} name="b.md" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][0]).toBe('http://mock/b.md');
  });

  it('text 源直渲染（文件宿主已取文本，不二次取数）', () => {
    vi.stubGlobal('fetch', vi.fn());
    const fetchMock = fetch as ReturnType<typeof vi.fn>;
    render(
      <MarkdownViewer source={{ kind: 'text', text: '# 已取到的文本' }} name="note.md" />,
    );
    expect(screen.getByTestId('markdown-viewer').textContent).toContain('已取到的文本');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('宿主注入 className 与 components（TOC/链接宿主化通道）', () => {
    render(
      <MarkdownViewer
        source={{ kind: 'text', text: '[相对链接](./other.md)' }}
        name="note.md"
        className="host-class"
        components={{ a: ({ children }) => <a data-testid="host-link">{children}</a> }}
      />,
    );
    const body = screen.getByTestId('markdown-viewer');
    expect(body.className).toBe('host-class');
    expect(screen.getByTestId('host-link')).toBeTruthy();
  });

  it('fetch 失败如实显示错误（role=alert，不假渲染空壳）', async () => {
    vi.stubGlobal('fetch', mockFetchText('', false));
    const { getByTestId } = render(
      <MarkdownViewer source={{ kind: 'url', url: "http://mock/gone.md" }} name="gone.md" />,
    );
    await waitFor(() => expect(getByTestId('markdown-error')).toBeTruthy());
    expect(getByTestId('markdown-error').getAttribute('role')).toBe('alert');
  });

  it('保留 Markdown data: 与 blob: 图片 src，仍阻止 javascript: 链接', () => {
    const { container } = render(
      <MarkdownViewer
        source={{
          kind: 'text',
          text: [
            '![dataImg](data:image/png;base64,iVBORw0KGgo=)',
            '![blobImg](blob:http://localhost:3000/abc)',
            '[bad](javascript:alert(1))',
          ].join('\n\n'),
        }}
        name="img.md"
      />,
    );
    const imgs = Array.from(container.querySelectorAll('img'));
    expect(imgs.map((el) => el.getAttribute('src'))).toEqual([
      'data:image/png;base64,iVBORw0KGgo=',
      'blob:http://localhost:3000/abc',
    ]);
    const badLink = container.querySelector('a');
    expect(badLink?.getAttribute('href')).toBeNull();
  });

  it('ResultArtifactShell 复用 createResultMarkdownComponents：工具产物与工作区相对路径图片均安全解析并支持放大', () => {
    const onOpenImage = vi.fn();
    render(
      <MarkdownViewer
        source={{
          kind: 'text',
          text: [
            '![PCA](./pca.png)',
            '![Escape](../../../../etc/passwd)',
          ].join('\n\n'),
        }}
        name="report.md"
        components={createResultMarkdownComponents({
          selectedArtifactName: 'report.md',
          selectedArtifactUrl: 'http://localhost:3001/api/tools/file/job_1/report.md',
          projectId: 'p_x',
          artifacts: [{ name: 'report.md' }, { name: 'pca.png' }],
          hasJob: true,
          buildUrl: (name) => `http://localhost:3001/api/tools/file/job_1/${encodeURIComponent(name)}`,
          resolveArtifactUrl: (declared, fallback) => declared || fallback,
          onOpenImage,
        })}
      />,
    );
    const pcaImg = screen.getByAltText('PCA');
    expect(pcaImg.getAttribute('src')).toBe('http://localhost:3001/api/tools/file/job_1/pca.png');
    fireEvent.click(pcaImg);
    expect(onOpenImage).toHaveBeenCalledWith('http://localhost:3001/api/tools/file/job_1/pca.png');
    expect(screen.getByTestId('md-image-blocked')).toBeTruthy();
  });

  it('UI-825: 代码块带语言顶栏与一键复制，且 bash 命令/参数/操作符完整着色', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const text = [
      '```bash',
      'npm install',
      'cd frontend && npm run dev # 启动',
      '```',
    ].join('\n');
    const { container } = render(<MarkdownViewer source={{ kind: 'text', text }} name="README.md" />);
    expect(screen.getByTestId('md-code-lang').textContent).toBe('bash');
    const copyBtn = screen.getByTestId('md-code-copy');
    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('npm install\ncd frontend && npm run dev # 启动'));
    // bash 命令词、操作符与注释均被着色（不再只有 cd 变色、npm/&& 全黑）
    const tokens = Array.from(container.querySelectorAll('pre [class*="hljs-"]')).map((el) => ({
      cls: el.className,
      text: el.textContent,
    }));
    expect(tokens.some((t) => t.text === 'npm')).toBe(true);
    expect(tokens.some((t) => t.text === '&&')).toBe(true);
    expect(tokens.some((t) => t.cls.includes('hljs-comment'))).toBe(true);
  });

  it('UI-825: 表格带卡片容器、复制为 Markdown 与宽窄模式切换', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const text = [
      '| 层 | 技术 | 入口 |',
      '| --- | --- | --- |',
      '| 桌面壳 | Electron | `src/main.js` |',
      '| 前端 | React 18 | `frontend/src/` |',
    ].join('\n');
    render(<MarkdownViewer source={{ kind: 'text', text }} name="README.md" />);
    const card = screen.getByTestId('md-table-card');
    expect(card.getAttribute('data-width-mode')).toBe('full');

    fireEvent.click(screen.getByTestId('md-table-more'));
    fireEvent.click(screen.getByTestId('md-table-copy'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith([
      '| 层 | 技术 | 入口 |',
      '| --- | --- | --- |',
      '| 桌面壳 | Electron | src/main.js |',
      '| 前端 | React 18 | frontend/src/ |',
    ].join('\n')));

    fireEvent.click(screen.getByTestId('md-table-more'));
    fireEvent.click(screen.getByTestId('md-table-toggle-width'));
    expect(card.getAttribute('data-width-mode')).toBe('compact');
  });

  it('UI-825: 外链带图标并默认走内置浏览器（Cmd/Ctrl 走系统），工作区文件链带文件图标', () => {
    const onOpenExternalUrl = vi.fn();
    const onOpenWorkspaceFile = vi.fn();
    render(
      <MarkdownViewer
        source={{
          kind: 'text',
          text: '[GitHub Releases](https://github.com/petri-ops/petri/releases) · [AGENTS.md](./AGENTS.md) · [MIT](./LICENSE)',
        }}
        name="README.md"
        components={createMarkdownHostComponents({
          currentFilePath: 'README.md',
          projectId: 'p1',
          onOpenExternalUrl,
          onOpenWorkspaceFile,
        })}
      />,
    );
    const ghLink = screen.getByRole('link', { name: /GitHub Releases/ });
    expect(screen.getByTestId('md-link-site-github')).toBeTruthy();
    expect(screen.getByTestId('md-link-external-icon')).toBeTruthy();

    fireEvent.click(ghLink);
    expect(onOpenExternalUrl).toHaveBeenCalledTimes(1);
    expect(onOpenExternalUrl).toHaveBeenCalledWith('https://github.com/petri-ops/petri/releases');

    fireEvent.click(ghLink, { metaKey: true });
    expect(onOpenExternalUrl).toHaveBeenCalledTimes(1);

    const agentsLink = screen.getByRole('link', { name: /AGENTS\.md/ });
    expect(agentsLink.querySelector('[data-testid="md-link-file-icon"]')).toBeTruthy();
    fireEvent.click(agentsLink);
    expect(onOpenWorkspaceFile).toHaveBeenCalledWith(expect.objectContaining({ path: 'AGENTS.md' }));
  });
});
