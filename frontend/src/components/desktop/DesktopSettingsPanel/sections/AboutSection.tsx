// ============================================================
// DesktopSettingsPanel — 关于分区（UI-753）
//
// 用户裁决「放到关于」（2026-12-05）：版本检查与升级入口从「数据与维护」
// 底部折叠条（UI-704）迁出，升为 core 独立分区——品牌字标 + 当前版本号
// （构建期注入 __PETRI_VERSION__）+ UpdateChecker（检查/下载/打开安装包）。
// 样式复用全局 petri-settings-* 类，零新 CSS module。
// ============================================================

import React from 'react';
import { BRAND } from '@/lib/brand';
import { UpdateChecker } from './UpdateChecker';

declare const __PETRI_VERSION__: string | undefined;

export function AboutSection(): React.ReactElement {
  const version = typeof __PETRI_VERSION__ === 'string' ? __PETRI_VERSION__ : '';
  return (
    <section className="petri-settings-section">
      <div className="petri-settings-section__heading">
        <h3>关于</h3>
        <p>应用版本与更新；检查并升级到最新发布版。</p>
      </div>
      <div className="petri-settings-content" data-testid="about-section">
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
            本地主权 · 全链可审计 · 证据自证；更新包经 GitHub Releases 发布并校验。
          </p>
        </div>
        <UpdateChecker />
      </div>
    </section>
  );
}
