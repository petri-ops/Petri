// ============================================================
// DesktopSettingsPanel — 关于分区（UI-753 / UI-817）
//
// 品牌字标 + 当前版本号（构建期注入 __PETRI_VERSION__）+ 本地主权说明。
// 设置页手动检查更新入口已按 owner 裁决退役（新版本推送统一走顶栏 UpdatePill）。
// ============================================================

import React from 'react';
import { BRAND } from '@/lib/brand';

declare const __PETRI_VERSION__: string | undefined;

export function AboutSection(): React.ReactElement {
  const version = typeof __PETRI_VERSION__ === 'string' ? __PETRI_VERSION__ : '';
  return (
    <section className="petri-settings-section petri-settings-section--soft">
      <div className="petri-settings-section__heading">
        <h3>关于</h3>
        <p>应用版本与本地主权信息。</p>
      </div>
      <div data-testid="about-section">
        <div className="petri-field">
          <div className="petri-field__head">
            <span className="petri-field__label">{BRAND.APP_NAME} Desktop</span>
          </div>
          <div className="petri-field__main">
            <span className="petri-field__text">
              {version ? `当前版本 v${version}` : '当前版本未知'}
            </span>
          </div>
          <p className="petri-field__hint">
            本地主权 · 全链可审计 · 证据自证。
          </p>
        </div>
      </div>
    </section>
  );
}
