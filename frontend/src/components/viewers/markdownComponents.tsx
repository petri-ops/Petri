import React from 'react';
import type ReactMarkdown from 'react-markdown';
import {
  extractWorkspacePathFromUrl,
  resolveMarkdownRelativeTarget,
  resolveWorkspaceMarkdownImageSrc,
  workspaceFileUrlFor,
  type ResolvedMarkdownTarget,
} from '@/lib/previewFileUtils';

type MarkdownImageResolution =
  | { kind: 'ok'; url: string }
  | { kind: 'blocked'; reason: string };

interface CreateMarkdownHostComponentsOptions {
  currentFilePath?: string | null;
  projectId?: string | null;
  onOpenWorkspaceFile?: (target: { path: string; name: string; url: string }) => void;
  onOpenImage?: (src: string) => void;
  resolveImageSrc?: (rawSrc: string | null | undefined) => MarkdownImageResolution;
}

interface ResultMarkdownHostOptions {
  selectedArtifactName: string;
  selectedArtifactUrl: string;
  viewedOutputPath?: string | null;
  projectId?: string | null;
  artifacts: Array<{ name: string; url?: string }>;
  hasJob: boolean;
  buildUrl: (name: string) => string;
  resolveArtifactUrl: (declaredUrl: string | null | undefined, fallbackUrl: string) => string;
  onOpenImage?: (src: string) => void;
}

function resolveResultMarkdownImageSrc(
  rawSrc: string | null | undefined,
  opts: ResultMarkdownHostOptions,
): MarkdownImageResolution {
  const workspacePath = opts.viewedOutputPath || extractWorkspacePathFromUrl(opts.selectedArtifactUrl);
  if (workspacePath && opts.projectId) {
    return resolveWorkspaceMarkdownImageSrc(rawSrc, workspacePath, opts.projectId);
  }
  const resolved = resolveMarkdownRelativeTarget(rawSrc, opts.selectedArtifactName, {
    allowMailto: false,
    allowInlineData: true,
  });
  if (resolved.kind === 'blocked') return resolved;
  if (resolved.kind === 'passthrough') return { kind: 'ok', url: resolved.url };
  const matched = opts.artifacts.find((item) => item.name === resolved.path);
  if (matched) {
    return { kind: 'ok', url: opts.resolveArtifactUrl(matched.url, opts.buildUrl(matched.name)) };
  }
  if (!resolved.path.includes('/') && opts.hasJob) {
    return { kind: 'ok', url: opts.buildUrl(resolved.path) };
  }
  return { kind: 'blocked', reason: 'unmapped_result_relative_path' };
}

export function createResultMarkdownComponents(
  opts: ResultMarkdownHostOptions,
): React.ComponentProps<typeof ReactMarkdown>['components'] {
  const currentFilePath = opts.viewedOutputPath || extractWorkspacePathFromUrl(opts.selectedArtifactUrl) || opts.selectedArtifactName;
  return createMarkdownHostComponents({
    currentFilePath,
    projectId: opts.projectId,
    onOpenImage: opts.onOpenImage,
    resolveImageSrc: (src) => resolveResultMarkdownImageSrc(src, opts),
  });
}

/**
 * Build `react-markdown` `components` overrides (`img` and `a`) for workspace/result Markdown hosts:
 * - Resolves relative `img` and `a` paths safely within the workspace root (normalizing `.` / `..` / leading `/`).
 * - Blocks path traversal escaping the workspace root and unsafe URI schemes.
 * - Preserves `http(s)://`, `data:`, `blob:`, `#`, and `mailto:` (for links).
 * - Adds responsive sizing and click-to-lightbox zoom on images.
 */
export function createMarkdownHostComponents({
  currentFilePath,
  projectId,
  onOpenWorkspaceFile,
  onOpenImage,
  resolveImageSrc,
}: CreateMarkdownHostComponentsOptions): React.ComponentProps<typeof ReactMarkdown>['components'] {
  const basePath = currentFilePath || '';

  return {
    img: ({ src, alt, style, onClick, ...props }) => {
      const resolved = resolveImageSrc
        ? resolveImageSrc(src)
        : resolveWorkspaceMarkdownImageSrc(src, basePath, projectId);
      if (resolved.kind === 'blocked') {
        return (
          <span
            role="img"
            aria-label={alt || '已拦截非法图片路径'}
            title="图片路径越界或不受支持，已安全拦截"
            data-testid="md-image-blocked"
          >
            {alt ? `[图片已拦截: ${alt}]` : '[图片路径越界，已拦截]'}
          </span>
        );
      }
      return (
        <img
          {...props}
          src={resolved.url}
          alt={alt ?? ''}
          style={{
            maxWidth: '100%',
            height: 'auto',
            cursor: onOpenImage ? 'pointer' : undefined,
            ...style,
          }}
          onClick={(e) => {
            onClick?.(e);
            if (!onOpenImage || e.defaultPrevented) return;
            if (e.currentTarget.closest('a')) return;
            onOpenImage(resolved.url);
          }}
        />
      );
    },
    a: ({ href, children, ...props }) => {
      if (!href) return <a {...props} href={href}>{children}</a>;
      const resolved: ResolvedMarkdownTarget = resolveMarkdownRelativeTarget(href, basePath, {
        allowHash: true,
        allowMailto: true,
        allowInlineData: false,
      });
      if (resolved.kind === 'blocked') {
        return (
          <span title="链接路径越界或不受支持，已安全拦截" data-testid="md-link-blocked">
            {children}
          </span>
        );
      }
      if (resolved.kind === 'passthrough') {
        if (resolved.url.startsWith('#')) {
          return <a {...props} href={resolved.url}>{children}</a>;
        }
        return (
          <a {...props} href={resolved.url} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        );
      }
      if (!onOpenWorkspaceFile || !projectId) {
        return (
          <a
            {...props}
            href="#"
            onClick={(e) => {
              e.preventDefault();
            }}
          >
            {children}
          </a>
        );
      }
      const url = workspaceFileUrlFor(projectId, resolved.path);
      return (
        <a
          {...props}
          href="#"
          onClick={(e) => {
            e.preventDefault();
            onOpenWorkspaceFile({ path: resolved.path, name: resolved.name, url });
          }}
          style={{ color: 'var(--petri-code-function)', textDecoration: 'underline', cursor: 'pointer' }}
        >
          {children}
        </a>
      );
    },
  };
}
