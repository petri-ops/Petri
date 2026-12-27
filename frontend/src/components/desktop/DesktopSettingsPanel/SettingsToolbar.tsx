import { Icon } from '@/components/icons/Icon';
import { getBridge, isDesktop } from '@/lib/desktopBridge';
import styles from './sections/SettingsQuickwins.module.css';

/**
 * SettingsToolbar — 设置面板顶部的搜索与「按区重置」条（BLOCK-201 W2 / P0-3）。
 * UI-848（M4）— 在桌面主窗内增加「独立窗口」轻按钮弹出 /window/settings。
 *
 * 两条诚实边界：
 *  · 搜索是**分区级过滤**（匹配分区名/描述/同义词），不做字段级跳转；
 *  · 「恢复默认」只在当前分区确有注册表承载时出现（`resetFamiliesFor` 决定），
 *    且动作只清覆盖层、不动对话/项目/结果/凭据——按钮文案与确认框都这么说。
 */
interface Props {
  query: string;
  onQueryChange: (query: string) => void;
  resultCount: number;
  totalCount: number;
  resetLabel?: string;
  onReset?: () => void;
  busy?: boolean;
}

export function SettingsToolbar({
  query,
  onQueryChange,
  resultCount,
  totalCount,
  resetLabel,
  onReset,
  busy = false,
}: Props): React.ReactElement {
  const canPopOut = typeof window !== 'undefined'
    && isDesktop()
    && !window.location.pathname.startsWith('/window/');

  const handlePopOut = (): void => {
    const section = new URLSearchParams(window.location.search).get('section') || '';
    void getBridge('windowManager')?.popOut(
      'settings',
      undefined,
      section ? { section } : undefined,
    );
  };

  return (
    <div className={styles.toolbar} data-testid="settings-toolbar">
      <input
        className={styles.searchInput}
        type="search"
        value={query}
        placeholder="搜索设置（分区名 / 描述 / 同义词）"
        aria-label="搜索设置分区"
        data-testid="settings-search-input"
        onChange={(event) => onQueryChange(event.target.value)}
      />
      <span className={styles.toolbarMeta} data-testid="settings-search-count">
        {query.trim() === '' ? `${totalCount} 个分区` : `命中 ${resultCount} / ${totalCount}`}
      </span>
      {onReset && resetLabel && (
        <button
          type="button"
          className="petri-btn petri-btn--ghost petri-btn--sm"
          disabled={busy}
          data-testid="settings-reset-section"
          onClick={onReset}
        >
          {busy ? '恢复中…' : resetLabel}
        </button>
      )}
      {canPopOut && (
        <button
          type="button"
          className="petri-btn petri-btn--ghost petri-btn--sm"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '5px',
            width: '100%',
            height: '28px',
            fontSize: '0.88em',
            color: 'var(--petri-text-secondary)',
            borderColor: 'var(--petri-divider)',
            borderRadius: 'var(--petri-radius-md)',
          }}
          data-testid="settings-popout-window"
          title="在独立窗口打开设置"
          aria-label="在独立窗口打开设置"
          onClick={handlePopOut}
        >
          <Icon name="arrow-up-right" size={13} />
          <span>在独立窗口打开</span>
        </button>
      )}
    </div>
  );
}
