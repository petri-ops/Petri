import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CopilotMarkdown } from './copilotMarkdown';
import { __resetFileReferenceCache, type ResolveResponse } from '@/lib/chat-file-references';
import { petriEvents } from '@/lib/events';

describe('CopilotMarkdown file references', () => {
  beforeEach(() => {
    __resetFileReferenceCache();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    __resetFileReferenceCache();
  });

  it('turns a verified inline-code filename into a direct-open link', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({
        ok: true,
        results: [{
          reference: 'report.html',
          resolved: {
            kind: 'artifact',
            jobId: 'job-1',
            artifactName: 'report.html',
            projectId: 'proj-1',
          },
        }],
      } satisfies ResolveResponse),
    } as Response));
    vi.stubGlobal('fetch', fetchMock);
    const onFileReferenceClick = vi.fn();

    render(
      <CopilotMarkdown
        text="查看 `report.html`"
        resolveContext={{ projectId: 'proj-1', activeJobId: 'job-1' }}
        onFileReferenceClick={onFileReferenceClick}
      />,
    );

    const link = await screen.findByRole('link', { name: 'report.html' });
    expect(link.className).toContain('cp-file-ref-code');
    fireEvent.click(link);
    expect(onFileReferenceClick).toHaveBeenCalledTimes(1);
    const refArg = onFileReferenceClick.mock.calls[0]?.[0] as {
      raw: string;
      kind: string;
      resolved: { jobId: string; artifactName: string };
    };
    expect(refArg.raw).toBe('report.html');
    expect(refArg.kind).toBe('artifact');
    expect(refArg.resolved).toMatchObject({ jobId: 'job-1', artifactName: 'report.html' });
  });

  it('auto-links a verified source filename in assistant prose', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({
        ok: true,
        results: [{
          reference: 'model-registry.ts',
          resolved: {
            kind: 'workspace',
            projectId: 'proj-1',
            relativePath: 'frontend/src/model-registry.ts',
            name: 'model-registry.ts',
          },
        }],
      } satisfies ResolveResponse),
    } as Response));
    vi.stubGlobal('fetch', fetchMock);
    const onFileReferenceClick = vi.fn();

    render(
      <CopilotMarkdown
        text="已更新 model-registry.ts，请点击查看。"
        resolveContext={{ projectId: 'proj-1' }}
        onFileReferenceClick={onFileReferenceClick}
      />,
    );

    const link = await screen.findByRole('link', { name: 'model-registry.ts' });
    fireEvent.click(link);
    expect(onFileReferenceClick).toHaveBeenCalledTimes(1);
    const refArg = onFileReferenceClick.mock.calls[0]?.[0] as {
      raw: string;
      kind: string;
      resolved: { relativePath: string };
    };
    expect(refArg.raw).toBe('model-registry.ts');
    expect(refArg.kind).toBe('workspace');
    expect(refArg.resolved).toMatchObject({ relativePath: 'frontend/src/model-registry.ts' });
  });

  it('auto-links a verified path with spaces in prose', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({
        ok: true,
        results: [{
          reference: 'results/final report.html',
          resolved: {
            kind: 'workspace',
            projectId: 'proj-1',
            relativePath: 'results/final report.html',
            name: 'final report.html',
          },
        }],
      } satisfies ResolveResponse),
    } as Response));
    vi.stubGlobal('fetch', fetchMock);
    const onFileReferenceClick = vi.fn();

    render(
      <CopilotMarkdown
        text={'打开 "results/final report.html" 查看报告。'}
        resolveContext={{ projectId: 'proj-1' }}
        onFileReferenceClick={onFileReferenceClick}
      />,
    );

    const link = await screen.findByRole('link', { name: 'final report.html' });
    expect(link.getAttribute('title')).toBe('results/final report.html');
    fireEvent.click(link);
    expect(onFileReferenceClick).toHaveBeenCalledTimes(1);
    const refArg = onFileReferenceClick.mock.calls[0]?.[0] as {
      raw: string;
      resolved: { relativePath: string };
    };
    expect(refArg.raw).toBe('results/final report.html');
    expect(refArg.resolved).toMatchObject({ relativePath: 'results/final report.html' });
  });

  it('displays basename only for path file references while preserving full path in title and custom prose labels', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({
        ok: true,
        results: [
          {
            reference: 'frontend/src/robot.js',
            resolved: {
              kind: 'workspace',
              projectId: 'proj-1',
              relativePath: 'frontend/src/robot.js',
              name: 'robot.js',
            },
          },
          {
            reference: 'docs/ci.md',
            resolved: {
              kind: 'workspace',
              projectId: 'proj-1',
              relativePath: 'docs/ci.md',
              name: 'ci.md',
            },
          },
        ],
      } satisfies ResolveResponse),
    } as Response));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CopilotMarkdown
        text={'已更新 `frontend/src/robot.js`，详见 [CI/CD 说明](docs/ci.md)。'}
        resolveContext={{ projectId: 'proj-1' }}
      />,
    );

    const robotLink = await screen.findByRole('link', { name: 'robot.js' });
    expect(robotLink.getAttribute('title')).toBe('frontend/src/robot.js');
    const customLink = await screen.findByRole('link', { name: 'CI/CD 说明' });
    expect(customLink.getAttribute('title')).toBe('docs/ci.md');
  });

  it('auto-links a verified binary data file inside a table cell', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({
        ok: true,
        results: [{
          reference: 'Fig5_intermediate.RData',
          resolved: {
            kind: 'workspace',
            projectId: 'proj-1',
            relativePath: 'data/Fig5_intermediate.RData',
            name: 'Fig5_intermediate.RData',
          },
        }],
      } satisfies ResolveResponse),
    } as Response));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CopilotMarkdown
        text={'| 文件 | 类型 |\n| --- | --- |\n| Fig5_intermediate.RData | R 工作区数据 |'}
        resolveContext={{ projectId: 'proj-1' }}
      />,
    );

    expect(await screen.findByRole('link', { name: 'Fig5_intermediate.RData' })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('leaves unresolved inline code inert', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ ok: true, results: [] } satisfies ResolveResponse),
    } as Response));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CopilotMarkdown
        text={'运行 `read.csv("missing.csv")`，结果是 `missing.csv`'}
        resolveContext={{ projectId: 'proj-1', activeJobId: 'job-1' }}
      />,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('link', { name: 'missing.csv' })).toBeNull();
    expect(screen.getAllByText(/missing\.csv/)).toHaveLength(2);
  });

  it('reruns the resolver when resolveNonce changes', async () => {
    __resetFileReferenceCache();
    const fetchMock = vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({
        ok: true,
        results: [{
          reference: 'report.html',
          resolved: {
            kind: 'artifact',
            jobId: 'job-1',
            artifactName: 'report.html',
            projectId: 'proj-1',
          },
        }],
      } satisfies ResolveResponse),
    } as Response));
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(
      <CopilotMarkdown
        text={'查看 `report.html`'}
        resolveContext={{ projectId: 'proj-1', activeJobId: 'job-1' }}
        resolveNonce={0}
      />,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    __resetFileReferenceCache();
    rerender(
      <CopilotMarkdown
        text={'查看 `report.html`'}
        resolveContext={{ projectId: 'proj-1', activeJobId: 'job-1' }}
        resolveNonce={1}
      />,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('link', { name: 'report.html' })).toBeTruthy();
  });

  it('delegates fenced code highlighting to the host renderer', () => {
    const highlightCode = vi.fn((code: string, language?: string) => (
      <code data-language={language}>{code}</code>
    ));
    render(
      <CopilotMarkdown
        text={'```python\nprint("hello")\n```'}
        highlightCode={highlightCode}
      />,
    );

    expect(highlightCode).toHaveBeenCalledWith('print("hello")', 'python');
    expect(screen.getByText('print("hello")').getAttribute('data-language')).toBe('python');
    expect(screen.getByRole('button', { name: '复制代码' })).toBeTruthy();
    expect(screen.getByText('python').closest('.cp-code-head')).not.toBeNull();
  });

  it('renders text and tree fences without a language header', () => {
    const { container } = render(
      <CopilotMarkdown text={'```text\nsrc/\n  index.ts\n```'} />,
    );

    expect(screen.queryByText('text')).toBeNull();
    expect(container.querySelector('.cp-code-head')).toBeNull();
    expect(container.querySelector('.cp-code-block-plain')).not.toBeNull();
    expect(container.querySelector('.cp-code-plain-action button')).not.toBeNull();
  });

  it('renders status marks neutrally and provides table copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(
      <CopilotMarkdown
        text={'## 结果\n\n| 文件 | 状态 |\n| --- | --- |\n| Fig1 | ✅ 完成 |\n| Fig8 | ❌ 未完成 |'}
      />,
    );

    expect(screen.getByLabelText('✅').textContent).toBe('✓');
    expect(screen.getByLabelText('❌').textContent).toBe('×');
    const copyButton = screen.getByRole('button', { name: '复制' });
    expect(screen.queryByText('表格')).toBeNull();
    expect(copyButton.closest('.cp-table-figure')).not.toBeNull();
    expect(copyButton.closest('table')).toBeNull();
    expect(copyButton.closest('.cp-table-tools')).not.toBeNull();
    fireEvent.click(copyButton);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('文件\t状态\nFig1\t✅ 完成\nFig8\t❌ 未完成'));
    expect(screen.getByRole('button', { name: '已复制' })).toBeTruthy();
  });
});

describe('CopilotMarkdown internal browser link routing (UI-826)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('routes workspace http(s) link clicks to petriEvents.browserOpen', () => {
    const received: Array<{ url: string }> = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ url: string }>).detail);
    };
    window.addEventListener(petriEvents.browserOpen, listener);

    render(
      <CopilotMarkdown
        text="查看 [GitHub](https://github.com/petri-ops/petri)"
        resolveContext={{ projectId: 'proj-1' }}
      />,
    );

    const link = screen.getByRole('link', { name: 'GitHub' });
    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    const notPrevented = link.dispatchEvent(clickEvent);
    window.removeEventListener(petriEvents.browserOpen, listener);

    expect(notPrevented).toBe(false);
    expect(received).toEqual([{ url: 'https://github.com/petri-ops/petri' }]);
  });

  it('leaves Cmd/Ctrl+click on external links for the system browser', () => {
    const received: Array<{ url: string }> = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ url: string }>).detail);
    };
    window.addEventListener(petriEvents.browserOpen, listener);

    render(
      <CopilotMarkdown
        text="查看 [Docs](https://petri.dev/docs)"
        resolveContext={{ projectId: 'proj-1' }}
      />,
    );

    const link = screen.getByRole('link', { name: 'Docs' });
    const metaNotPrevented = link.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true }),
    );
    const ctrlNotPrevented = link.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true }),
    );
    window.removeEventListener(petriEvents.browserOpen, listener);

    expect(metaNotPrevented).toBe(true);
    expect(ctrlNotPrevented).toBe(true);
    expect(received).toEqual([]);
  });

  it('does not dispatch browserOpen outside a workspace context', () => {
    window.history.replaceState({}, '', '/settings');
    const received: Array<{ url: string }> = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ url: string }>).detail);
    };
    window.addEventListener(petriEvents.browserOpen, listener);

    render(
      <CopilotMarkdown
        text="查看 [Docs](https://petri.dev/docs)"
        resolveContext={null}
      />,
    );

    const link = screen.getByRole('link', { name: 'Docs' });
    const notPrevented = link.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }),
    );
    window.removeEventListener(petriEvents.browserOpen, listener);

    expect(notPrevented).toBe(true);
    expect(received).toEqual([]);
  });

  it('lets explicit onLinkClick take precedence without double-dispatching browserOpen', () => {
    const onLinkClick = vi.fn();
    const received: Array<{ url: string }> = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ url: string }>).detail);
    };
    window.addEventListener(petriEvents.browserOpen, listener);

    render(
      <CopilotMarkdown
        text="查看 [Docs](https://petri.dev/docs)"
        resolveContext={{ projectId: 'proj-1' }}
        onLinkClick={onLinkClick}
      />,
    );

    const link = screen.getByRole('link', { name: 'Docs' });
    fireEvent.click(link);
    window.removeEventListener(petriEvents.browserOpen, listener);

    expect(onLinkClick).toHaveBeenCalledTimes(1);
    expect(received).toEqual([]);
  });
});

describe('CopilotMarkdown table long-path capsule (UI-833)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('collapses long filesystem paths in tables to single-line capsules, expands on click/Enter, skips non-path code, and preserves full path TSV copy', async () => {
    const longPath = '/Users/zhangdiandian/Documents/1.WorkDir/Petri/.petri-dev-user-data/data/generated/generate-image/image-1795771344592-1.png';
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    render(
      <CopilotMarkdown
        text={`| 产物 | 路径 | 模型 |\n| --- | --- | --- |\n| 图 | \`${longPath}\` | \`seedream / doubao-seedream-4-0-260415\` |`}
      />,
    );

    const capsule = screen.getByRole('button', { name: /image-1795771344592-1\.png/ });
    expect(capsule.getAttribute('data-path-capsule')).toBe('true');
    expect(capsule.getAttribute('aria-expanded')).toBe('false');
    expect(capsule.textContent).toBe('image-1795771344592-1.png');
    expect(capsule.getAttribute('title')).toContain(longPath);

    // Non-path model string must stay untouched
    const modelCode = screen.getByText('seedream / doubao-seedream-4-0-260415');
    expect(modelCode.getAttribute('data-path-capsule')).toBeNull();

    // Table copy still copies the full original path from AST
    fireEvent.click(screen.getByRole('button', { name: '复制' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`产物\t路径\t模型\n图\t\`${longPath}\`\t\`seedream / doubao-seedream-4-0-260415\``));

    // Click expands to full path, Enter collapses back
    fireEvent.click(capsule);
    expect(capsule.getAttribute('aria-expanded')).toBe('true');
    expect(capsule.textContent).toBe(longPath);
    fireEvent.keyDown(capsule, { key: 'Enter' });
    expect(capsule.getAttribute('aria-expanded')).toBe('false');
    expect(capsule.textContent).toBe('image-1795771344592-1.png');
  });

  it('middle-truncates very long filenames to keep extension visible and rebalance table columns', () => {
    const longVideoPath = '/Users/zhangdiandian/Documents/1.WorkDir/Petri/.petri-dev-user-data/data/generated/generate-video/video-cgt-20261127172309-f8cax-1795771490094.mp4';
    render(
      <CopilotMarkdown
        text={`| 产物 | 路径 |\n| --- | --- |\n| 视频 | \`${longVideoPath}\` |`}
      />,
    );
    const capsule = screen.getByRole('button', { name: /video-cgt-2026…490094\.mp4/ });
    expect(capsule.textContent).toBe('video-cgt-2026…490094.mp4');
    expect(capsule.getAttribute('title')).toContain(longVideoPath);
    fireEvent.click(capsule);
    expect(capsule.textContent).toBe(longVideoPath);
  });
});
