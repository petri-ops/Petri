// ============================================================
// BLOCK-49 加映三 — 主题色（强调色）系统。
//
// 在 light/dark（明暗维度）之上增加独立的「主题色」维度：
// 用户选择强调色（teal 默认 / 蓝 / 紫 / 玫红 / 琥珀），ThemeProvider 将
// data-accent 注入 html；custom.css 里每档 [data-accent='…'] 覆盖
// accent token（light/dark 双套），其余 token 不动。
// ============================================================

import { readCachedAccent, type AccentId } from './prefCache';

export type { AccentId };

export type AccentGroup = 'tech' | 'eastern';

export interface AccentOption {
  id: AccentId;
  label: string;
  /** 面板色板圆点用的 hex（light 基准）。 */
  swatch: string;
  /** 面板分组：明亮科技 / 东方纸墨。 */
  group: AccentGroup;
  /** 旧版纯强调色档：仅保留持久化兼容与文案回显，不再陈列在默认色板中。 */
  legacy?: boolean;
}

export const ACCENT_OPTIONS: ReadonlyArray<AccentOption & { id: AccentId }> = [
  // UI-834 明亮科技默认档：晴曜·冷瓷（porcelain-cobalt）。
  { id: 'porcelain-cobalt', label: '晴曜·冷瓷（默认）', swatch: '#0b6bcb', group: 'tech' },
  // 历史纯色档（回落默认海军蓝骨架，保留迁移兼容、默认色板不陈列）。
  { id: 'teal', label: '青碧', swatch: '#0d9488', group: 'tech', legacy: true },
  { id: 'blue', label: '远蓝', swatch: '#2563eb', group: 'tech', legacy: true },
  { id: 'violet', label: '紫罗兰', swatch: '#7c3aed', group: 'tech', legacy: true },
  { id: 'rose', label: '玫红', swatch: '#e11d48', group: 'tech', legacy: true },
  { id: 'amber', label: '琥珀', swatch: '#d97706', group: 'tech', legacy: true },
  // V5 东方纸墨和声（复用同一 [data-accent] + [data-surface] 管道，随时可切回）。
  { id: 'paper-vermilion', label: '宣纸·朱砂', swatch: '#b5482f', group: 'eastern' },
  { id: 'celadon-ink', label: '青瓷·墨', swatch: '#0f766e', group: 'eastern' },
  { id: 'ultramarine-brass', label: '群青·铜', swatch: '#a87c42', group: 'eastern' },
  { id: 'indigo-mist', label: '靛·雾', swatch: '#6e9ca0', group: 'eastern' },
];

/** UI-834 精简色板：仅展示带完整骨架+点睛的 5 套代表性方案。 */
export const CURATED_ACCENT_OPTIONS: ReadonlyArray<AccentOption & { id: AccentId }> = ACCENT_OPTIONS.filter(
  (option) => !option.legacy,
);

// BLOCK-203 W4a P7 — 缓存键、枚举与读取全部迁到 `prefCache`（真值在服务端 user-prefs.json）；
// 本文件只保留"当前实现认哪个 id"的选项表与 DOM 应用逻辑。
export function readAccent(): AccentId {
  return readCachedAccent();
}

/** 正交骨架维度：porcelain-cobalt 与四套东方和声联切骨架；经典 5 档维持默认海军蓝骨架（返回 null）。 */
export type SurfaceId = 'porcelain' | 'paper' | 'celadon' | 'ultramarine' | 'mist';

export function surfaceForAccent(accent: AccentId): SurfaceId | null {
  switch (accent) {
    case 'porcelain-cobalt': return 'porcelain';
    case 'paper-vermilion': return 'paper';
    case 'celadon-ink': return 'celadon';
    case 'ultramarine-brass': return 'ultramarine';
    case 'indigo-mist': return 'mist';
    default: return null;
  }
}

export function applyAccent(accent: AccentId): void {
  const html = document.documentElement;
  if (accent === 'teal') html.removeAttribute('data-accent');
  else html.setAttribute('data-accent', accent);
  // 骨架随档联切（正交 CSS 维度；不新增持久化偏好，避免第二真相源）。
  const surface = surfaceForAccent(accent);
  if (surface) html.setAttribute('data-surface', surface);
  else html.removeAttribute('data-surface');
}

