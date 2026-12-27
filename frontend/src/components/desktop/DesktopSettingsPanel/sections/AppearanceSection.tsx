/**
 * AppearanceSection — 外观分区（BLOCK-424 信息架构拆分 / BLOCK-425 排版重构）。
 *
 * 原本混在「常规」里：外观主题 / 界面字号 / 主题色 / 动效 + 桌面行为 + 外部导入
 * 六件事挤在一个分区，既是左栏显空的根因（分类粒度太粗），也让「外观」这个
 * 最高频的设置埋在低频项后面。拆出后「常规」只剩配置迁移，默认落点改为本分区。
 *
 * BLOCK-425：每项收敛为「图标 + 名称 + 一句说明 + 控件」，去掉两行长 hint。
 * 复用既有控件与 `useTheme()`，零新增状态、零新增依赖。
 */
import React from 'react';
import { useTheme, FONT_SCALE_MIN, FONT_SCALE_MAX } from '@/themes/ThemeProvider';
import { ACCENT_OPTIONS } from '@/themes/accents';
import { ThemeControl } from '../../ThemeControl';
import { AccentControl } from '../../AccentControl';
import { SettingsField } from '../SettingsField';
import { MotionControl } from './MotionControl';
import { WatermarkControl } from './WatermarkControl';
import styles from './Controls.module.css';

export function AppearanceSection(): React.ReactElement {
  const { fontScale, setFontScale, accent } = useTheme();
  const activeOption = ACCENT_OPTIONS.find((option) => option.id === accent);
  const activeAccentLabel = activeOption
    ? (activeOption.legacy ? `${activeOption.label}（旧版）` : activeOption.label)
    : '';

  return (
    <section className="petri-settings-section petri-settings-section--soft">
      <div className="petri-settings-section__heading">
        <h3>外观</h3>
        <p>主题、字号、主题色、水印与动效。</p>
      </div>
      <div className="petri-settings-group">
        <SettingsField icon="sun" label="外观主题" trailing hint="跟随系统，或固定日间 / 夜间">
          <ThemeControl menuPlacement="bottom" />
        </SettingsField>

        <SettingsField
          icon="list-details"
          label="界面字号"
          htmlFor="font-scale-input"
          trailing
          hint="缩放文字大小（80–140%）"
        >
          <input
            id="font-scale-input"
            type="number"
            min={Math.round(FONT_SCALE_MIN * 100)}
            max={Math.round(FONT_SCALE_MAX * 100)}
            step={5}
            value={Math.round(fontScale * 100)}
            onChange={(e) => {
              const pct = Number(e.target.value);
              if (Number.isFinite(pct)) setFontScale(pct / 100);
            }}
            className={styles.textControl}
            style={{ width: 78, textAlign: 'right' }}
          />
          <span style={{ color: 'var(--petri-text-secondary)', fontSize: 'var(--petri-font-size-sm, 12px)' }}>%</span>
        </SettingsField>

        <SettingsField icon="sparkles" label="主题色" meta={activeAccentLabel} hint="明亮科技与东方纸墨五套预设">
          <AccentControl />
        </SettingsField>

        <SettingsField
          icon="image"
          label="背景水印"
          htmlFor="watermark-mode-input"
          hint="无 / 内置水墨 / 自定义图片；透明度 0–30%"
        >
          <WatermarkControl />
        </SettingsField>

        <MotionControl />
      </div>
    </section>
  );
}
