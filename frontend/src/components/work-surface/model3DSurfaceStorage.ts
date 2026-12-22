/**
 * model3DSurfaceStorage.ts — Model3DSurface 常量 + 上次打开/最新场景发现（localStorage/工作区树）。
 * 自 Model3DSurface.tsx 抽出（LARGE-FILE-OPT W2B，纯结构抽取行为不变）。
 */

import { getApiPrefix, getToken } from '@/lib/authClient';
import { readStorage, writeStorage } from '@/lib/safeStorage'; // W9-11
import type { Scene3DConstraintKind } from '@/lib/scene3d';

export type ViewAngle = 'iso' | 'front' | 'top' | 'side' | 'camera';
export const VIEWS: Array<{ id: ViewAngle; label: string }> = [
  { id: 'iso', label: '等轴' },
  { id: 'front', label: '前' },
  { id: 'top', label: '顶' },
  { id: 'side', label: '侧' },
];
// 仅当场景声明了 camera 才出现「机位」按钮（未声明时不提供假机位选项）。
export const DECLARED_CAMERA_VIEW = { id: 'camera' as const, label: '机位' };
export const CONSTRAINT_KIND_LABEL: Record<Scene3DConstraintKind, string> = { align: '对齐', distance: '间距', angle: '转角', mate: '贴合' };
// 逐节点资产观察（外部 mesh / 基础色贴图）走告警区而非错误条；前缀集中一处，新增资产类别不再漏配。
export const ASSET_NOTICE_PREFIXES = ['mesh_reference_', 'texture_reference_'];

export interface Model3DInitialOpen {
  scenePath?: string;
  meshPath?: string;
  jobId?: string;
  label?: string;
  nonce: number;
}

const LAST_OPEN_KEY_PREFIX = 'petri.model3d.lastOpen.';

function lastOpenKey(projectId: string): string {
  return `${LAST_OPEN_KEY_PREFIX}${projectId}`;
}

export function readLastOpen(projectId: string): { scenePath?: string; meshPath?: string } | null {
  try {
    const raw = readStorage(lastOpenKey(projectId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as { scenePath?: unknown; meshPath?: unknown };
    const scenePath = typeof record.scenePath === 'string' && record.scenePath ? record.scenePath : undefined;
    const meshPath = typeof record.meshPath === 'string' && record.meshPath ? record.meshPath : undefined;
    return scenePath || meshPath ? { scenePath, meshPath } : null;
  } catch {
    return null;
  }
}

export function saveLastOpen(projectId: string, value: { scenePath?: string; meshPath?: string }): void {
  try { writeStorage(lastOpenKey(projectId), JSON.stringify(value)); } catch { /* storage unavailable */ }
}

/** 项目 model3d/ 下最新的 SceneSpec（只读发现；找不到就保持空态，不猜别处）。 */
export async function discoverLatestScene(projectId: string): Promise<string | null> {
  try {
    const token = getToken();
    const resp = await fetch(`${getApiPrefix()}/workspaces/${encodeURIComponent(projectId)}/tree?prefix=model3d%2F`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const data: unknown = await resp.json();
    const record = data && typeof data === 'object' ? data as Record<string, unknown> : {};
    const entries = Array.isArray(record.entries) ? record.entries as Array<Record<string, unknown>> : [];
    const scenes = entries.filter((entry) => entry && entry.type === 'file'
      && typeof entry.name === 'string' && entry.name.toLowerCase().endsWith('.scene3d.json'));
    scenes.sort((a, b) => Number(b.modifiedAt || 0) - Number(a.modifiedAt || 0));
    const newest = scenes[0];
    return newest ? `model3d/${String(newest.name)}` : null;
  } catch {
    return null;
  }
}
