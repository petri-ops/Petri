// BLOCK-92 HOST-REFACTOR-F3 — 项目工作台视图（原 home.tsx 内联 JSX + 排序纯 helper 原样外迁，零行为变化）。
import React from 'react';
import { Icon } from '@/components/icons/Icon';
import type { Project } from '@/lib/project-types';
import styles from '../home.module.css';

interface WorkbenchViewProps {
  projects: Project[];
  banner: React.ReactNode;
  overlay: React.ReactNode;
  createControls: React.ReactNode;
  newProjectLabel: string;
  navigate: (to: string) => void | Promise<void>;
}

export function WorkbenchView({
  projects,
  banner,
  overlay,
  createControls,
  newProjectLabel,
  navigate,
}: WorkbenchViewProps): React.ReactElement {
  const sorted = [...projects].sort((a, b) => {
    const bt = new Date(b.updatedAt || b.createdAt || 0).getTime();
    const at = new Date(a.updatedAt || a.createdAt || 0).getTime();
    return bt - at;
  });
  return (
    <section className={styles.workbench} aria-label="项目工作台">
      {banner}
      {overlay}
      <div className={styles.workbenchHeader}>
        <div className={styles.workbenchIcon}><Icon name="layers" size={24} /></div>
        <h1>项目管理</h1>
        <p className={styles.workbenchLead}>选择项目继续，或创建新项目（BLOCK-80 起本页为管理面，新建任务请用左栏入口）。</p>
      </div>
      <div className={styles.workbenchBody}>
        <div className={styles.workbenchSectionLabel}>项目 · {sorted.length}</div>
        <div className={styles.workbenchGrid}>
          {sorted.map((project) => (
            <button
              key={project.id}
              type="button"
              className={styles.workbenchCard}
              onClick={() => void navigate(`/project/${project.id}`)}
              title={project.workspaceKind === 'ssh' ? `${project.sshHost}:${project.remotePath}` : project.workspacePath || project.name}
            >
              <span className={styles.workbenchCardIcon}><Icon name={project.workspaceKind === 'ssh' ? 'cpu' : 'folder'} size={16} /></span>
              <span className={styles.workbenchCardMain}>
                <span className={styles.workbenchCardName}>
                  {project.name}
                  {project.workspaceKind === 'ssh' && (
                    <span
                      data-testid="ssh-host-badge"
                      title={`SSH 远程项目 · ${project.sshHost}`}
                      style={{
                        marginLeft: 6, fontSize: 'var(--petri-font-size-xs, 11px)', padding: '1px 6px', borderRadius: 8,
                        border: '1px solid currentColor', opacity: 0.75, verticalAlign: 'middle',
                      }}
                    >
                      SSH·{project.sshHost}
                    </span>
                  )}
                </span>
                <span className={styles.workbenchCardPath}>
                  {project.workspaceKind === 'ssh'
                    ? `${project.sshHost}:${project.remotePath}`
                    : project.workspacePath || '未设置工作目录 · 可在项目内更改'}
                </span>
              </span>
              <span className={styles.workbenchCardDate}>
                {new Date(project.updatedAt || project.createdAt || 0)
                  .toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}
              </span>
            </button>
          ))}
        </div>
        <div className={styles.workbenchSectionLabel}>{newProjectLabel}</div>
        <div className={styles.workbenchCreate}>
          {createControls}
        </div>
      </div>
    </section>
  );
}
