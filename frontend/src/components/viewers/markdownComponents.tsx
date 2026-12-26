import React from 'react';
import type ReactMarkdown from 'react-markdown';
import { Icon } from '@/components/icons/Icon';
import { WorkspaceFileIcon } from '@/components/workspace-panels/WorkspaceFileIcon';
import {
  extractWorkspacePathFromUrl,
  resolveMarkdownRelativeTarget,
  resolveWorkspaceMarkdownImageSrc,
  workspaceFileUrlFor,
  type ResolvedMarkdownTarget,
} from '@/lib/previewFileUtils';
import styles from './MarkdownViewer.module.css';

function isGitHubHost(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname === 'github.com' || parsed.hostname.endsWith('.github.com');
  } catch {
    return false;
  }
}

function isLicenseFileName(name: string): boolean {
  return /^(?:license|copying)(?:\.[a-z0-9]+)?$/i.test(name.trim());
}

function GitHubMarkGlyph(): React.ReactElement {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      className={styles.mdLinkSiteIcon}
      data-testid="md-link-site-github"
    >
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

type MarkdownImageResolution =
  | { kind: 'ok'; url: string }
  | { kind: 'blocked'; reason: string };

interface CreateMarkdownHostComponentsOptions {
  currentFilePath?: string | null;
  projectId?: string | null;
  onOpenWorkspaceFile?: (target: { path: string; name: string; url: string }) => void;
  onOpenExternalUrl?: (url: string) => void;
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
  onOpenExternalUrl?: (url: string) => void;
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
    onOpenExternalUrl: opts.onOpenExternalUrl,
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
  onOpenExternalUrl,
  onOpenImage,
  resolveImageSrc,
}: CreateMarkdownHostComponentsOptions): React.ComponentProps<typeof ReactMarkdown>['components'] {
  const basePath = currentFilePath || '';

  return {
    img: ({ src, alt, style, onClick, node: _node, ...props }) => {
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
    a: ({ href, children, node: _node, onClick, ...props }) => {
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
        const isHttp = /^https?:\/\//i.test(resolved.url);
        const showGitHub = isHttp && isGitHubHost(resolved.url);
        return (
          <a
            {...props}
            href={resolved.url}
            target="_blank"
            rel="noopener noreferrer"
            className={isHttp ? styles.mdLinkExternal : undefined}
            title={isHttp && onOpenExternalUrl ? `${resolved.url}（点击在内置浏览器打开 · Cmd/Ctrl+点击用系统浏览器）` : props.title}
            onClick={(e) => {
              onClick?.(e);
              if (!isHttp || !onOpenExternalUrl || e.defaultPrevented) return;
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              onOpenExternalUrl(resolved.url);
            }}
          >
            {showGitHub ? <GitHubMarkGlyph /> : null}
            <span>{children}</span>
            {isHttp ? (
              <span className={styles.mdLinkExternalIcon} data-testid="md-link-external-icon" aria-hidden="true">
                <Icon name="arrow-up-right" size={12} />
              </span>
            ) : null}
          </a>
        );
      }
      const fileIcon = isLicenseFileName(resolved.name)
        ? <Icon name="shield" size={13} />
        : <WorkspaceFileIcon name={resolved.name} type="file" />;
      if (!onOpenWorkspaceFile || !projectId) {
        return (
          <a
            {...props}
            href="#"
            className={styles.mdLinkWorkspace}
            onClick={(e) => {
              e.preventDefault();
            }}
          >
            <span className={styles.mdLinkFileIcon} data-testid="md-link-file-icon" aria-hidden="true">
              {fileIcon}
            </span>
            <span>{children}</span>
          </a>
        );
      }
      const url = workspaceFileUrlFor(projectId, resolved.path);
      return (
        <a
          {...props}
          href="#"
          className={styles.mdLinkWorkspace}
          onClick={(e) => {
            e.preventDefault();
            onOpenWorkspaceFile({ path: resolved.path, name: resolved.name, url });
          }}
        >
          <span className={styles.mdLinkFileIcon} data-testid="md-link-file-icon" aria-hidden="true">
            {fileIcon}
          </span>
          <span>{children}</span>
        </a>
      );
    },
  };
}
