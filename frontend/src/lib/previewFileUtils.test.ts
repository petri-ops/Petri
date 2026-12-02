import { describe, expect, it } from 'vitest';
import {
  extractProjectIdFromWorkspaceFileUrl,
  extractWorkspacePathFromUrl,
  resolveMarkdownRelativeTarget,
  resolveWorkspaceMarkdownImageSrc,
} from './previewFileUtils';

describe('previewFileUtils Markdown relative path resolution', () => {
  it('resolves ./a.png and nested relative paths within workspace', () => {
    expect(resolveMarkdownRelativeTarget('./a.png', 'check.md')).toEqual({
      kind: 'workspace',
      path: 'a.png',
      name: 'a.png',
    });
    expect(resolveMarkdownRelativeTarget('./a.png', 'reports/deg.md')).toEqual({
      kind: 'workspace',
      path: 'reports/a.png',
      name: 'a.png',
    });
    expect(resolveMarkdownRelativeTarget('../results/figures/pca.png', 'reports/deg.md')).toEqual({
      kind: 'workspace',
      path: 'results/figures/pca.png',
      name: 'pca.png',
    });
    expect(resolveMarkdownRelativeTarget('figures//sub/./volcano.png#zoom=1', 'reports/deg.md')).toEqual({
      kind: 'workspace',
      path: 'reports/figures/sub/volcano.png',
      name: 'volcano.png',
    });
  });

  it('normalizes leading / relative to workspace root and decodes URI segments once', () => {
    expect(resolveMarkdownRelativeTarget('/results/figures/pca.png', 'reports/nested/deg.md')).toEqual({
      kind: 'workspace',
      path: 'results/figures/pca.png',
      name: 'pca.png',
    });
    expect(resolveWorkspaceMarkdownImageSrc('figures/my%20plot.png', 'reports/deg.md', 'proj 1')).toEqual({
      kind: 'ok',
      url: 'http://localhost:3001/api/workspaces/proj%201/file?path=reports%2Ffigures%2Fmy%20plot.png',
    });
  });

  it('passes through http(s)://, data:, blob:, # and optional mailto:', () => {
    expect(resolveMarkdownRelativeTarget('https://example.com/pca.png', 'reports/deg.md')).toEqual({
      kind: 'passthrough',
      url: 'https://example.com/pca.png',
    });
    expect(resolveMarkdownRelativeTarget('http://example.com/pca.png', 'reports/deg.md')).toEqual({
      kind: 'passthrough',
      url: 'http://example.com/pca.png',
    });
    expect(resolveMarkdownRelativeTarget('data:image/png;base64,iVBORw0KGgo=', 'reports/deg.md')).toEqual({
      kind: 'passthrough',
      url: 'data:image/png;base64,iVBORw0KGgo=',
    });
    expect(resolveMarkdownRelativeTarget('blob:http://localhost:3000/123', 'reports/deg.md')).toEqual({
      kind: 'passthrough',
      url: 'blob:http://localhost:3000/123',
    });
    expect(resolveMarkdownRelativeTarget('#section-1', 'reports/deg.md')).toEqual({
      kind: 'passthrough',
      url: '#section-1',
    });
    expect(resolveMarkdownRelativeTarget('mailto:user@example.com', 'reports/deg.md', { allowMailto: true })).toEqual({
      kind: 'passthrough',
      url: 'mailto:user@example.com',
    });
  });

  it('blocks traversal escaping workspace root, encoded traversal, and unsafe schemes', () => {
    expect(resolveMarkdownRelativeTarget('../etc/passwd', 'deg.md').kind).toBe('blocked');
    const blockedTargets = [
      '../../../../etc/passwd',
      '../../etc/passwd',
      '/../etc/passwd',
      '../../reports/../../etc/passwd',
      '..\\..\\etc\\passwd',
      '%2e%2e/%2e%2e/etc/passwd',
      '%252e%252e/etc/passwd',
      'a/b/%00c.png',
      'javascript:alert(1)',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      '//evil.example.com/payload.png',
      '',
    ];
    for (const target of blockedTargets) {
      expect(resolveMarkdownRelativeTarget(target, 'reports/deg.md').kind).toBe('blocked');
      expect(resolveWorkspaceMarkdownImageSrc(target, 'reports/deg.md', 'p_x').kind).toBe('blocked');
    }
  });

  it('extracts projectId and path from workspace file URLs', () => {
    const url = 'http://localhost:3001/api/workspaces/proj%20x/file?path=reports%2Fdeg.md&workspaceRevision=2';
    expect(extractProjectIdFromWorkspaceFileUrl(url)).toBe('proj x');
    expect(extractWorkspacePathFromUrl(url)).toBe('reports/deg.md');
  });
});
