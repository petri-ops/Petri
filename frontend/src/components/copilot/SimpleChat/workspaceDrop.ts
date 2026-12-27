// ============================================================
// workspaceDrop.ts — UI-839 工作区文件/目录拖拽识别与短链上下文构建
//
// 职责：
//   1. 识别文件树内部 MIME（与 FileTreeItem 的 TREE_DRAG_MIME 保持同值，
//      避免 components/copilot 反向依赖 pages/）；
//   2. 将 OS 拖入的本地绝对路径匹配到当前项目 workspacePath，命中时
//      转为工作区相对路径短链上下文（不再上传重复副本到 .chat-attachments/）；
//   3. 兼容 POSIX 与 Windows 盘符大小写，严格目录边界校验，拒绝 `..`。
// ============================================================
import { isImagePath, workspaceFileUrl } from './attachmentInline';
import { imageContextItem, type ComposerContextItem } from './contextItems';
import { makeImageReference } from './imageReferences';

/** 与 FileTreeItem.tsx 导出的 TREE_DRAG_MIME 同值（避免反向跨层依赖）。 */
export const WORKSPACE_TREE_DRAG_MIME = 'application/x-petri-tree-item';

export interface TreeDragPayload {
  path: string;
  name: string;
  type: 'file' | 'dir';
}

function normalizeSlashes(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+/g, '/');
}

function stripTrailingSlash(value: string): string {
  if (value === '/') return value;
  if (/^[A-Za-z]:\/$/.test(value)) return value;
  return value.replace(/\/+$/, '');
}

/**
 * 若 rawPath 位于 workspacePath 内，返回归一化 POSIX 相对路径；否则返回 null。
 * - 拒绝空值、null 字节、目录自身、以及包含 `.` / `..` 段的路径；
 * - Windows 盘符前缀（如 `C:/...`）按大小写不敏感匹配边界；
 * - POSIX 路径按大小写敏感匹配，且严格校验 `/` 边界（`/ws2/a` 不命中 `/ws`）。
 */
export function resolveWorkspaceRelativePath(
  rawPath: string | null | undefined,
  workspacePath: string | null | undefined,
): string | null {
  if (!rawPath || !workspacePath) return null;
  if (rawPath.includes('\0') || workspacePath.includes('\0')) return null;

  const normRoot = stripTrailingSlash(normalizeSlashes(workspacePath.trim()));
  const normRaw = stripTrailingSlash(normalizeSlashes(rawPath.trim()));
  if (!normRoot || !normRaw) return null;

  const isWinRoot = /^[A-Za-z]:(\/|$)/.test(normRoot);
  const rootPrefix = normRoot.endsWith('/') ? normRoot : `${normRoot}/`;
  const cmpRoot = isWinRoot ? rootPrefix.toLowerCase() : rootPrefix;
  const cmpRaw = isWinRoot ? normRaw.toLowerCase() : normRaw;
  if (!cmpRaw.startsWith(cmpRoot)) return null;

  const relative = normRaw.slice(rootPrefix.length);
  if (!relative) return null;
  const segments = relative.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) return null;
  return relative;
}

/** 从 DataTransfer 读取文件树拖拽载荷（损坏或非树拖拽时返回 null）。 */
export function readTreeDragItem(
  dataTransfer: Pick<DataTransfer, 'types' | 'getData'> | null | undefined,
): TreeDragPayload | null {
  if (!dataTransfer?.types?.includes(WORKSPACE_TREE_DRAG_MIME)) return null;
  const raw = dataTransfer.getData(WORKSPACE_TREE_DRAG_MIME);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<TreeDragPayload>;
    if (typeof parsed.path !== 'string' || !parsed.path.trim()) return null;
    const rel = normalizeSlashes(parsed.path.trim()).replace(/^\/+|\/+$/g, '');
    if (!rel || rel.split('/').some((seg) => !seg || seg === '.' || seg === '..')) return null;
    const type = parsed.type === 'dir' ? 'dir' : 'file';
    const name = typeof parsed.name === 'string' && parsed.name.trim()
      ? parsed.name.trim()
      : (rel.split('/').pop() || rel);
    return { path: rel, name, type };
  } catch {
    return null;
  }
}

/** 把工作区文件/目录拖拽转化为短链上下文条目（不上传附件副本）。 */
export function buildDroppedWorkspaceContextItem(input: {
  projectId: string;
  relativePath: string;
  name?: string;
  type?: 'file' | 'dir';
}): ComposerContextItem {
  const rel = normalizeSlashes(input.relativePath.trim()).replace(/^\/+|\/+$/g, '');
  const name = input.name?.trim() || rel.split('/').pop() || rel;
  const lastSlash = rel.lastIndexOf('/');
  const parentDir = lastSlash >= 0 ? rel.slice(0, lastSlash) : '';
  const type = input.type === 'dir' ? 'dir' : 'file';

  if (type === 'dir') {
    return {
      id: `ctx-folder-${rel}`,
      kind: 'folder',
      group: 'reference',
      label: `${name}/`,
      source: parentDir || '文件夹',
      lines: [`【引用文件夹 ${rel}/】`],
      dedupeKey: `folder|${rel}`,
      payload: { path: rel, type: 'dir' },
    };
  }

  if (isImagePath(rel)) {
    const ref = makeImageReference({
      projectId: input.projectId,
      kind: 'workspace-file',
      name,
      path: rel,
      url: workspaceFileUrl(input.projectId, rel),
    });
    if (ref) return imageContextItem(ref);
  }

  return {
    id: `ctx-file-${rel}`,
    kind: 'file',
    group: 'reference',
    label: name,
    source: parentDir || '文件',
    lines: ['【引用文件】', `> path：${rel}`],
    dedupeKey: `file|${rel}`,
    payload: { path: rel, type: 'file' },
  };
}
