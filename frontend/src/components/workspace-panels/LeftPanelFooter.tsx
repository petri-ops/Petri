import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icons/Icon';
import { MobileSyncPanel } from '@/components/desktop/DesktopSettingsPanel/sections/MobileSync';
import { FederationPanel } from '@/components/desktop/DesktopSettingsPanel/sections/Federation';
import styles from '@/pages/project-workspace.module.css';
import type { LeftPanelContext } from './leftPanelTypes';

/**
 * UI-354 修订 1（用户裁决：位置在左侧栏最下方）→ BLOCK-85 UI 收敛（用户裁决
 * 「协作节点和手机连接是不是应该合并到一起呢 放到 联邦？」）——底部一行两个
 * 入口：[联邦]（手机接入 + 协作成员两区）+ [设置]。弹层 portal 挂
 * body 防遮挡；设置走既有 handleShowSettings。
 * UI-590（用户裁决 2026-10-27「去掉文字，只用图标；联邦图标换成手机；两图标右对齐」）：
 * 纯图标钮（smartphone/settings，语义由 title/aria-label 承载），行右对齐。
 */
export function LeftSidebarFooter({ ctx }: { ctx: LeftPanelContext }): React.ReactElement {
  const [federationOpen, setFederationOpen] = useState(false);
  const [federationTab, setFederationTab] = useState<'devices' | 'peers'>('devices');
  return (
    <div className={styles.leftPanelFooter}>
      <div className={styles.leftFooterRow}>
        <button
          type="button"
          className={styles.leftQuickAction}
          onClick={() => setFederationOpen((value) => !value)}
          title="联邦（手机连接 · 协作成员）"
          aria-label="联邦"
          aria-expanded={federationOpen}
          data-testid="sidebar-federation"
        >
          <Icon name="smartphone" size={15} />
        </button>
        {/* UI-362 — 指挥中心入口已迁入右栏 tab 体系（项目绑定俯瞰，与结果/审阅
            同级；用户裁决「应该像右侧边栏中的结果文件审阅一样」）。UI-361 曾短暂
            落位于此，全局独立窗仍由 Ctrl/Cmd+Shift+C 承载。 */}
        {/* UI-365 — 设置入口独立页化（/settings）：设备级能力不绑项目，
            工作态高亮随 settings 模式退役一并移除 */}
        <button
          type="button"
          className={styles.leftQuickAction}
          onClick={ctx.handleShowSettings}
          title="设置"
          aria-label="设置"
          data-testid="sidebar-settings"
        >
          <Icon name="settings" size={15} />
        </button>
      </div>
      {federationOpen && createPortal(
        <>
          <button
            type="button"
            className={styles.sidebarMobileOverlay}
            onClick={() => setFederationOpen(false)}
            aria-label="关闭联邦面板"
          />
          <div className={styles.sidebarMobileCard} role="dialog" aria-label="联邦" data-testid="federation-popup">
            <div className={styles.sidebarMobileCardHeader}>
              <strong>联邦</strong>
              <button
                type="button"
                className={styles.leftFooterIconBtn}
                onClick={() => setFederationOpen(false)}
                aria-label="关闭"
              >
                <Icon name="x" size={14} />
              </button>
            </div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
              {([
                ['devices', '我的设备'],
                ['peers', '协作成员'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`${styles.leftQuickAction} ${federationTab === key ? styles.leftQuickActionActive : ''}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setFederationTab(key)}
                  aria-pressed={federationTab === key}
                  data-testid={`federation-tab-${key}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {federationTab === 'devices' && (
              <div data-testid="federation-section-devices">
                <MobileSyncPanel />
              </div>
            )}
            {federationTab === 'peers' && (
              <div data-testid="federation-section-peers">
                <FederationPanel />
              </div>
            )}
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}

