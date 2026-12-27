/**
 * RightFileTreeToolbar.tsx — 文件区顶栏：面包屑 + 刷新/隐藏文件/树开关/下载/定位/关闭。
 * 自 RightFileTree.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取零视觉改动）。
 */

import * as React from 'react';
import { Icon } from '@/components/icons/Icon';
import { SshStatusDot } from '@/components/workspace-panels/SshStatusDot';
import type { Project } from '@/lib/project-types';
import styles from '../project-workspace.module.css';
import type { ActiveWorkspaceFile } from './types';

export type RightFileScope = 'all' | 'generated';

interface ToolbarProps {
  project: Project;
  activeFile: ActiveWorkspaceFile | null;
  fileScope: RightFileScope;
  onChangeFileScope: (scope: RightFileScope) => void;
  workspaceRootName: string;
  breadcrumbSegments: string[];
  onRevealBreadcrumbDirectory: (index: number) => void;
  onRootClick: () => void;
  onRefresh: () => void;
  showHidden: boolean;
  onToggleShowHidden: () => void;
  treeOpen: boolean;
  onToggleTreeOpen: () => void;
  onDownload: () => void;
  onShowInFolder: () => void;
  onCloseActive: () => void;
  showInFolderNotice: string;
}

export function RightFileTreeToolbar({
  project,
  activeFile,
  fileScope,
  onChangeFileScope,
  workspaceRootName,
  breadcrumbSegments,
  onRevealBreadcrumbDirectory,
  onRootClick,
  onRefresh,
  showHidden,
  onToggleShowHidden,
  treeOpen,
  onToggleTreeOpen,
  onDownload,
  onShowInFolder,
  onCloseActive,
  showInFolderNotice,
}: ToolbarProps) {
  return (
    <>
      <div className={styles.workspaceFilesToolbar}>
        <div
          className={styles.workspaceFilesScopeSwitch}
          role="tablist"
          aria-label="文件视图范围"
          data-testid="files-scope-switch"
        >
          <button
            type="button"
            role="tab"
            aria-selected={fileScope === 'all'}
            className={`${styles.workspaceFilesScopeOption}${fileScope === 'all' ? ` ${styles.workspaceFilesScopeOptionActive}` : ''}`}
            onClick={() => onChangeFileScope('all')}
            data-testid="files-scope-all"
          >
            全部
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={fileScope === 'generated'}
            className={`${styles.workspaceFilesScopeOption}${fileScope === 'generated' ? ` ${styles.workspaceFilesScopeOptionActive}` : ''}`}
            onClick={() => onChangeFileScope('generated')}
            data-testid="files-scope-generated"
          >
            本次生成
          </button>
        </div>
        {fileScope === 'all' ? (
          <>
            <div className={styles.workspaceBreadcrumb} title={activeFile?.path || project.workspacePath || project.name}>
              <button
                type="button"
                className={styles.workspaceBreadcrumbSegment}
                onClick={onRootClick}
              >
                {workspaceRootName}
              </button>
              {breadcrumbSegments.map((segment, index) => {
                const isFile = index === breadcrumbSegments.length - 1;
                return (
                  <React.Fragment key={`${segment}-${index}`}>
                    <Icon name="chevron-right" size={12} className={styles.workspaceBreadcrumbSeparator} />
                    {isFile ? (
                      <span className={styles.workspaceBreadcrumbFile}>{segment}</span>
                    ) : (
                      <button
                        type="button"
                        className={styles.workspaceBreadcrumbSegment}
                        onClick={() => onRevealBreadcrumbDirectory(index)}
                      >
                        {segment}
                      </button>
                    )}
                  </React.Fragment>
                );
              })}
              {!activeFile && <span className={styles.workspaceBreadcrumbEmpty}>选择文件预览</span>}
            </div>
            {/* UI-397 — 远程连接呼吸灯（仅 SSH 项目）：绿=在线 黄=连接中 红=断联，点击手动重试 */}
            {project.workspaceKind === 'ssh' && <SshStatusDot projectId={project.id} withLabel />}
            {/* UI-327 加映 — 手动刷新（ssh 项目取消轮询后，外部变更靠此按钮 / agent 写档事件刷新） */}
            <button
              type="button"
              className={styles.workspaceTreeToggle}
              onClick={onRefresh}
              title="刷新文件树"
              aria-label="刷新文件树"
              data-testid="file-tree-refresh"
            >
              <Icon name="repeat" size={13} />
            </button>
            {/* BLOCK-73 / UI-322 — 「显示隐藏文件」开关（方案 A）：默认关；ssh 项目禁用（node-agent 过滤在 BLOCK-67 面内） */}
            <button
              type="button"
              className={styles.workspaceTreeToggle}
              onClick={onToggleShowHidden}
              aria-pressed={showHidden}
              data-testid="file-tree-show-hidden"
              disabled={project.workspaceKind === 'ssh'}
              title={
                project.workspaceKind === 'ssh'
                  ? '远程项目暂不支持显示隐藏文件（待 BLOCK-67 后续协调）'
                  : showHidden
                    ? '隐藏文件当前可见（点击隐藏）'
                    : '显示隐藏文件'
              }
            >
              <Icon name={showHidden ? 'eye' : 'eye-off'} size={13} />
            </button>
            <button
              className={styles.workspaceTreeToggle}
              onClick={onToggleTreeOpen}
              title={treeOpen ? '收起文件树' : '展开文件树'}
            >
              <Icon name={treeOpen ? 'chevron-down' : 'chevron-right'} size={13} />
              <Icon name="folder" size={14} />
            </button>
            {activeFile && (
              <button
                type="button"
                className={styles.workspaceTreeToggle}
                onClick={onDownload}
                title="下载到本地"
                aria-label="下载到本地"
                data-testid="file-download"
              >
                <Icon name="download" size={13} />
              </button>
            )}
            {activeFile && (
              <button
                type="button"
                className={styles.workspaceTreeToggle}
                onClick={onShowInFolder}
                title="在文件管理器中显示"
                aria-label="在文件管理器中显示"
                data-testid="file-show-in-folder"
              >
                <Icon name="folder" size={13} />
              </button>
            )}
            {activeFile && (
              <button
                type="button"
                className={styles.workspaceTreeToggle}
                onClick={onCloseActive}
                title="关闭当前文件"
                aria-label="关闭当前文件"
              >
                <Icon name="x" size={13} />
              </button>
            )}
          </>
        ) : null}
      </div>
      {fileScope === 'all' && showInFolderNotice ? (
        <div className={styles.workspaceTreeNotice} role="status" data-testid="file-show-in-folder-status">
          {showInFolderNotice}
        </div>
      ) : null}
    </>
  );
}
