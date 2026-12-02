// Shared file-preview helpers used by both the workspace file tree and
// ResultView. Extracted from ProjectWorkspace during UI-146 (T85 增量4) to break
// the CenterPanel -> project-workspace cycle without duplicating logic.
import { getApiPrefix } from '@/lib/authClient';

export function fileExtension(name?: string): string {
  const idx = name?.lastIndexOf('.') ?? -1;
  return idx >= 0 && name ? name.slice(idx + 1).toLowerCase() : '';
}


export function isTextFile(name?: string): boolean {
  return [
    'txt', 'md', 'markdown', 'csv', 'tsv', 'tab', 'json', 'jsonl', 'log',
    'r', 'py', 'sh', 'bash', 'zsh',
    'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx',
    'css', 'scss', 'html', 'htm', 'xml',
    'yaml', 'yml', 'toml', 'ini', 'conf', 'sql',
    'sam', 'bed', 'gtf', 'gff', 'vcf', 'fasta', 'fa', 'fastq', 'fq',
  ].includes(fileExtension(name));
}

export function isMarkdownFile(name?: string): boolean {
  return ['md', 'markdown'].includes(fileExtension(name));
}

export function workspaceFileUrlFor(projectId: string, relativePath: string): string {
  return `${getApiPrefix()}/workspaces/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(relativePath)}`;
}

export type ResolvedMarkdownTarget =
  | { kind: 'passthrough'; url: string }
  | { kind: 'workspace'; path: string; name: string }
  | { kind: 'blocked'; reason: string };

const PASSTHROUGH_HTTP_RE = /^https?:\/\//i;
const PASSTHROUGH_DATA_RE = /^data:/i;
const PASSTHROUGH_BLOB_RE = /^blob:/i;
const PASSTHROUGH_MAILTO_RE = /^mailto:/i;
const SCHEME_PREFIX_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const ENCODED_TRAVERSAL_RE = /%(?:2e|2f|5c|00)/i;

function normalizeBaseDirSegments(currentFilePath: string): string[] {
  const dirSegments = String(currentFilePath || '')
    .replace(/\\/g, '/')
    .split('/')
    .slice(0, -1);
  const stack: string[] = [];
  for (const segment of dirSegments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (stack.length > 0) stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack;
}

/**
 * Resolve a Markdown relative link or image target against `currentFilePath` within a workspace.
 * Passes through `http(s)://`, `data:`, `blob:`, `#`, and optional `mailto:`; rejects protocol-relative
 * URLs, unsafe schemes, encoded traversal, and any `..` sequence escaping the workspace root.
 */
export function resolveMarkdownRelativeTarget(
  rawTarget: string | null | undefined,
  currentFilePath: string,
  options?: { allowHash?: boolean; allowMailto?: boolean; allowInlineData?: boolean },
): ResolvedMarkdownTarget {
  const trimmed = typeof rawTarget === 'string' ? rawTarget.trim() : '';
  if (!trimmed) return { kind: 'blocked', reason: 'empty' };

  if (trimmed.startsWith('#')) {
    return options?.allowHash === false
      ? { kind: 'blocked', reason: 'hash_not_allowed' }
      : { kind: 'passthrough', url: trimmed };
  }
  if (PASSTHROUGH_HTTP_RE.test(trimmed)) {
    return { kind: 'passthrough', url: trimmed };
  }
  if (PASSTHROUGH_DATA_RE.test(trimmed) || PASSTHROUGH_BLOB_RE.test(trimmed)) {
    return options?.allowInlineData === false
      ? { kind: 'blocked', reason: 'inline_data_not_allowed' }
      : { kind: 'passthrough', url: trimmed };
  }
  if (PASSTHROUGH_MAILTO_RE.test(trimmed)) {
    return options?.allowMailto === true
      ? { kind: 'passthrough', url: trimmed }
      : { kind: 'blocked', reason: 'mailto_not_allowed' };
  }
  if (trimmed.startsWith('//')) {
    return { kind: 'blocked', reason: 'protocol_relative' };
  }
  if (SCHEME_PREFIX_RE.test(trimmed)) {
    return { kind: 'blocked', reason: 'unsupported_scheme' };
  }

  const pathPart = trimmed.split('#', 1)[0].split('?', 1)[0];
  if (!pathPart) return { kind: 'blocked', reason: 'empty_path' };
  if (pathPart.includes('\0')) return { kind: 'blocked', reason: 'null_byte' };

  let decoded = pathPart;
  try {
    decoded = decodeURIComponent(pathPart);
  } catch {
    if (ENCODED_TRAVERSAL_RE.test(pathPart)) {
      return { kind: 'blocked', reason: 'malformed_encoding' };
    }
  }
  if (decoded.includes('\0') || ENCODED_TRAVERSAL_RE.test(decoded)) {
    return { kind: 'blocked', reason: 'encoded_traversal' };
  }

  const normalizedInput = decoded.replace(/\\/g, '/');
  const stack = normalizedInput.startsWith('/') ? [] : normalizeBaseDirSegments(currentFilePath);
  for (const segment of normalizedInput.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (stack.length === 0) {
        return { kind: 'blocked', reason: 'escapes_workspace_root' };
      }
      stack.pop();
      continue;
    }
    stack.push(segment);
  }

  if (stack.length === 0) return { kind: 'blocked', reason: 'empty_target' };
  return {
    kind: 'workspace',
    path: stack.join('/'),
    name: stack[stack.length - 1],
  };
}

export function extractProjectIdFromWorkspaceFileUrl(url?: string | null): string {
  if (!url) return '';
  const match = /\/workspaces\/([^/]+)\/file(?:$|\?)/.exec(url);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function extractWorkspacePathFromUrl(url?: string | null): string {
  if (!url || !/\/workspaces\/[^/]+\/file(?:$|\?)/.test(url)) return '';
  try {
    return new URL(url, 'http://localhost').searchParams.get('path') || '';
  } catch {
    return '';
  }
}

export function resolveWorkspaceMarkdownImageSrc(
  rawSrc: string | null | undefined,
  currentFilePath: string,
  projectId?: string | null,
): { kind: 'ok'; url: string } | { kind: 'blocked'; reason: string } {
  const resolved = resolveMarkdownRelativeTarget(rawSrc, currentFilePath, {
    allowMailto: false,
    allowInlineData: true,
  });
  if (resolved.kind === 'blocked') return resolved;
  if (resolved.kind === 'passthrough') return { kind: 'ok', url: resolved.url };
  if (!projectId) return { kind: 'blocked', reason: 'missing_project_id' };
  return { kind: 'ok', url: workspaceFileUrlFor(projectId, resolved.path) };
}

export function formatPreviewText(name: string, text: string): string {
  if (fileExtension(name) === 'json') {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }
  return text;
}
