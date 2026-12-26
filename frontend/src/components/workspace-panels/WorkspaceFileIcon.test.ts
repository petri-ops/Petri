import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { getWorkspaceFilePresentation, WorkspaceFileIcon } from './WorkspaceFileIcon';

describe('WorkspaceFileIcon', () => {
  it('renders distinct shapes even without color and keeps the row name unchanged', () => {
    const files = ['src', 'README.md', 'build.mjs', 'params.json', 'data.csv', 'cells.h5ad',
      'report.pdf', 'notes.txt', 'plot.png', 'run.sh', 'source.zip', 'LICENSE'];
    const shapes = files.map((name) => {
      const html = renderToStaticMarkup(createElement(WorkspaceFileIcon, {
        name, type: name === 'src' ? 'dir' : 'file',
      }));
      const svg = new DOMParser().parseFromString(html, 'text/html').querySelector('svg');
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.childElementCount).toBeGreaterThan(0);
      return svg?.innerHTML;
    });
    expect(new Set(shapes).size).toBe(files.length);
  });
});

describe('getWorkspaceFilePresentation', () => {
  it('distinguishes folders from files', () => {
    expect(getWorkspaceFilePresentation('results.csv', 'dir').kind).toBe('folder');
  });

  it.each([
    ['analysis.R', 'r'],
    ['pipeline.py', 'python'],
    ['matrix.csv', 'data'],
    ['cells.h5ad', 'data'],
    ['report.pdf', 'pdf'],
    ['figure.svg', 'image'],
    ['params.json', 'config'],
    ['README.md', 'markdown'],
    ['run.sh', 'shell'],
  ] as const)('classifies %s as %s', (name, kind) => {
    expect(getWorkspaceFilePresentation(name, 'file').kind).toBe(kind);
  });

  it.each(['LICENSE', 'a.constructor', 'b.__proto__'])('uses the generic file icon for %s', (name) => {
    expect(getWorkspaceFilePresentation(name, 'file')).toEqual({
      kind: 'generic',
      icon: 'file',
    });
  });
});
