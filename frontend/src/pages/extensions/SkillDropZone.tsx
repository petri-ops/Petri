// ============================================================
// SkillDropZone — UI-848 `.skill` 技能包与技能目录拖放安装条。
// 仅复用 preload 既有 webUtils.getPathForFile 与 skills:import-path 入口，零新依赖。
// ============================================================
import React, { useCallback, useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import { getBridge } from '@/lib/desktopBridge';
import styles from './SkillDropZone.module.css';

function resolveDroppedPath(file: File): string {
  const filesBridge = getBridge('files') as { pathForFile?: (f: File) => string } | null;
  const fromPreload = filesBridge?.pathForFile?.(file);
  if (typeof fromPreload === 'string' && fromPreload.trim()) return fromPreload.trim();
  const legacyPath = (file as File & { path?: string }).path;
  return typeof legacyPath === 'string' ? legacyPath.trim() : '';
}

export function SkillDropZone({
  disabled = false,
  onInstalled,
  onNotice,
}: {
  disabled?: boolean;
  onInstalled: (skillId: string) => void | Promise<void>;
  onNotice: (message: string) => void;
}): React.ReactElement {
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (disabled || busy) return;
    setDragOver(true);
  }, [busy, disabled]);

  const handleDragLeave = useCallback(() => {
    setDragOver(false);
  }, []);

  const handleDrop = useCallback(async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    if (disabled || busy) return;
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    const localPath = resolveDroppedPath(file);
    if (!localPath) {
      onNotice('拖放失败：未能读取本地文件路径，请改用「导入本地技能目录」');
      return;
    }
    const skillsBridge = getBridge('skills');
    if (!skillsBridge?.importPath) {
      onNotice('拖放失败：桌面桥不可用');
      return;
    }
    setBusy(true);
    try {
      const result = await skillsBridge.importPath(localPath);
      if (result.ok) {
        const id = result.skillId ?? '';
        onNotice(`已导入技能 ${id}`);
        await onInstalled(id);
      } else {
        onNotice(`导入失败：${result.message ?? result.error ?? '未知错误'}`);
      }
    } catch (err) {
      onNotice(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [busy, disabled, onInstalled, onNotice]);

  return (
    <div
      className={styles.dropZone}
      data-testid="skill-drop-zone"
      data-drag-over={dragOver ? 'true' : 'false'}
      data-disabled={disabled || busy ? 'true' : 'false'}
      aria-label="拖放 .skill 技能包或技能目录安装"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
    >
      <Icon name="download" size={14} />
      <span className={styles.dropText}>
        {busy ? '正在校验并安装技能…' : '拖放 .skill 技能包或含 skill.json 的目录到此处安装'}
      </span>
    </div>
  );
}
