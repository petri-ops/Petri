import { useCallback, useRef } from 'react';
import { getApiPrefix, getToken } from '@/lib/authClient';
import { getBridge } from '@/lib/desktopBridge';
import type { ActiveWorkspaceFile } from './types';

/**
 * 工作区文件保存链（local IPC / ssh REST write-through + D3 mtime 冲突基线）。
 * 自 WorkspaceFilePreview.tsx 抽出（LARGE-FILE-OPT W2B，纯结构抽取行为不变）。
 */
export function useWorkspaceFileSave({
  file,
  projectId,
  text,
  setSaveError,
  setTextSaved,
}: {
  file: ActiveWorkspaceFile | null;
  projectId?: string;
  text: string;
  setSaveError: (message: string) => void;
  setTextSaved: (value: string) => void;
}) {
  // BLOCK-67 D3 — 远程 mtime 基线（打开时来自树条目，保存成功后滚动为最新）
  const savedMtimeRef = useRef<number | null>(null);

  const handleSaveCurrent = useCallback(async () => {
    if (!file) return;
    try {
      // BLOCK-67：ssh 项目无本地 workspaceDir —— 保存走 REST PUT 直写远程（write-through，
      // 冲突/断线诚实呈现，不本地暂存）；local 项目沿用既有 IPC 通道（零回归）。
      // D3 冲突检测：expectedMtimeMs = 打开时的树基线（file.modifiedAt），保存成功后
      // 滚动为服务端返回的最新 mtime（后续连续保存不再误判自身写入）。
      if (file.workspaceKind === 'ssh') {
        if (!projectId) return;
        const baseline = savedMtimeRef.current ?? file.modifiedAt;
        const resp = await fetch(
          `${getApiPrefix()}/workspaces/${projectId}/file?path=${encodeURIComponent(file.path)}`,
          {
            method: 'PUT',
            headers: { 'content-type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
            body: JSON.stringify({
              content: text,
              ...(typeof baseline === 'number' ? { expectedMtimeMs: baseline } : {}),
            }),
          }
        );
        if (!resp.ok) {
          const data = (await resp.json().catch(() => null)) as { error?: unknown } | null;
          setSaveError(typeof data?.error === 'string' && data.error ? data.error : `保存失败（HTTP ${resp.status}）`);
          return;
        }
        const data = (await resp.json().catch(() => null)) as { stat?: { mtimeMs?: number } } | null;
        savedMtimeRef.current = data?.stat?.mtimeMs ?? null;
        setSaveError('');
        setTextSaved(text);
        return;
      }
      if (file.workspaceDir) {
        const wbridge = getBridge('workspace');
        if (!wbridge) return;
        const resp = await wbridge.writeTextFile(file.workspaceDir, file.path, text);
        if (!resp.ok) return;
      }
      setSaveError('');
      setTextSaved(text);
    } catch {
      setSaveError('保存失败：远程连接异常');
    }
  }, [file, projectId, text, setSaveError, setTextSaved]);

  return { savedMtimeRef, handleSaveCurrent };
}
