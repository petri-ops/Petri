/**
 * WorkspaceMarkdownToc.tsx — UI-400-6 Markdown 预览目录（左上角开关 + 目录面板）。
 * 自 WorkspaceFilePreview.tsx 抽出（LARGE-FILE-OPT W2B，纯结构抽取零视觉改动）。
 */

import { Icon } from '@/components/icons/Icon';
import styles from '../project-workspace.module.css';

interface WorkspaceMarkdownTocProps {
  open: boolean;
  items: Array<{ level: 1 | 2 | 3; text: string }>;
  onToggle: () => void;
  onJump: (index: number) => void;
  hideToggle?: boolean;
}

export function WorkspaceMarkdownToc({ open, items, onToggle, onJump, hideToggle = false }: WorkspaceMarkdownTocProps) {
  return (
    <>
      {!hideToggle && (
        <button
          type="button"
          className={styles.workspaceMdTocToggle}
          onClick={onToggle}
          aria-pressed={open}
          aria-label="文档目录"
          title={open ? '隐藏目录' : '展开目录'}
          data-testid="md-toc-toggle"
        >
          <Icon name="panel-left" size={14} />
        </button>
      )}
      {open && (
        <nav className={`${styles.workspaceMdTocPanel}${hideToggle ? ` ${styles.workspaceMdTocPanelHosted}` : ''}`} aria-label="文档目录">
          {items.map((item, index) => (
            <button
              key={`${item.text}-${index}`}
              type="button"
              className={styles.workspaceMdTocItem}
              data-level={item.level}
              title={item.text}
              onClick={() => onJump(index)}
            >
              {item.text}
            </button>
          ))}
        </nav>
      )}
    </>
  );
}
