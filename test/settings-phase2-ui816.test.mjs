/**
 * UI-816 / HK-01 — Phase 2 设置页质感跃升与模型卡片化契约（红绿先行）。
 *
 * 锁定：
 *  1) 水印混合模式：亮色 multiply / 暗色 screen（排除 custom），消除整屏灰雾；
 *  2) 模型渠道卡片化：EndpointCard.tsx + EndpointCards.module.css 替代 8 列拥挤横表；
 *  3) 桌面行为开关统一走 .petri-toggle 拨动开关（无裸 checkbox）；
 *  4) MotionControl 移除内联样式走统一 Controls.module.css；
 *  5) settings-redesign.css 自定义 range 滑块与 select 下拉质感。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const PANEL = 'frontend/src/components/desktop/DesktopSettingsPanel.tsx';
const CARD = 'frontend/src/components/desktop/DesktopSettingsPanel/EndpointCard.tsx';
const CARD_CSS = 'frontend/src/components/desktop/DesktopSettingsPanel/EndpointCards.module.css';
const WATERMARK_CSS = 'frontend/src/styles/watermark-ai.css';
const BEHAVIOR = 'frontend/src/components/desktop/DesktopSettingsPanel/sections/DesktopBehaviorPanel.tsx';
const MOTION = 'frontend/src/components/desktop/DesktopSettingsPanel/sections/MotionControl.tsx';
const REDESIGN = 'frontend/src/components/desktop/settings-redesign.css';

test('UI-816-1: 水印混合模式根治整屏灰雾（亮色 multiply / 暗色 screen）', () => {
  const css = read(WATERMARK_CSS);
  assert.match(css, /mix-blend-mode:\s*multiply/);
  assert.match(css, /mix-blend-mode:\s*screen/);
  assert.match(css, /:not\(\[data-watermark-mode='custom'\]\)/);
});

test('UI-816-2: 模型渠道由 8 列横表升级为独立 EndpointCard 卡片组件与 CSS Modules', () => {
  assert.ok(exists(CARD), 'EndpointCard.tsx 应存在');
  assert.ok(exists(CARD_CSS), 'EndpointCards.module.css 应存在');
  const panel = read(PANEL);
  assert.match(panel, /<EndpointCard\b/);
  assert.doesNotMatch(panel, /petri-endpoint-list-header/);
  assert.doesNotMatch(panel, /petri-endpoint-card__grid/);
  assert.match(panel, /petri-model-list/);
  const card = read(CARD);
  assert.match(card, /<EndpointRowDetail\b/);
  assert.match(card, /aria-expanded/);
});

test('UI-816-3: 模型区保存栏带脏态提示', () => {
  const panel = read(PANEL);
  assert.match(panel, /有未保存更改/);
  assert.match(panel, /保存更改/);
});

test('UI-816-4: 桌面行为开关使用 .petri-toggle 拨动开关，MotionControl 移除内联样式', () => {
  const behavior = read(BEHAVIOR);
  const toggles = (behavior.match(/className="petri-toggle"/g) || []).length;
  assert.ok(toggles >= 2, `DesktopBehaviorPanel 应有 >=2 处 petri-toggle，实际 ${toggles}`);
  const motion = read(MOTION);
  assert.doesNotMatch(motion, /style=\{\{/);
  assert.match(motion, /trailing/);
});

test('UI-816-5: settings-redesign.css 自定义 range 滑块与 select 箭头', () => {
  const css = read(REDESIGN);
  assert.match(css, /input\[type='range'\]/);
  assert.match(css, /::-webkit-slider-thumb/);
  assert.match(css, /appearance:\s*none/);
});
