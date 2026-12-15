// HK-01 static contract — W11-02/UI-727 composer 键盘焦点环统一 token 环。
// 偏好标准（owner 2026-12-10「按照你的建议推进下去」采纳推荐候选）：
//   全站可交互件键盘焦点环统一 2px accent token 环 + offset 2px；标题栏 chrome 区提亮变体豁免。
// 本契约锁定 composer 域（simple-chat.css）收编面：真 <button> 交互件全部 :focus-visible token 环。
// 纯 Node 静态断言（零依赖），与 harness-b4b5-contract.test.mjs 同构。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readCssLogical } from '../scripts/lib/css-logical-read.mjs';

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend', 'src');
const read = (rel) => readCssLogical(path.join(srcRoot, rel));

const chatCss = read('components/copilot/simple-chat.css');
// 实现面语料 = copilot 域全部 tsx（sc-* 类消费方含 SimpleChat.tsx 与 SimpleChat/ 子组件）。
const copilotDir = path.join(srcRoot, 'components', 'copilot');
const copilotTsx = fs
  .readdirSync(copilotDir, { recursive: true })
  .filter((f) => String(f).endsWith('.tsx'))
  .map((f) => fs.readFileSync(path.join(copilotDir, f), 'utf8'))
  .join('\n');

// W11-02 R3（owner 2026-12-10 裁决「行」登记 ≥3:1 硬线）：环色从纯 accent 换
// --petri-focus-ring 派生 token（亮 accent88/black12、暗 accent60/white40，custom.css 亮暗双套）。
const FOCUS_RULE = 'outline: 2px solid var(--petri-focus-ring)';
// composer 域真 <button> 交互件（现读 2026-12-10；sc-example-card 既有环不在本组、单断言）。
// sc-knowledge-toggle 兼 mic 复用；sc-access-option(span)/sc-loading-older(div) 非键盘可达，不在判据。
const COMPOSER_BUTTON_CLASSES = [
  'sc-prompt-enhance-inline',
  'sc-access-btn',
  'sc-model-btn',
  'sc-knowledge-toggle',
  'sc-send-cta',
  'sc-model-option',
  'sc-jump-bottom',
  'sc-attachment-remove',
  'sc-attachment-preview-btn',
  'sc-plan-approval-btn',
  // 第一轮实机探针抓真（2026-12-10）：Tab 第 7 停点 = ContextBudgetBar 上下文用量圆钮
  // （内联样式族 W9-09 冻结基线，不迁移只补类），UA 默认环 → 收编 token 环。
  'sc-context-budget-btn',
];

describe('W11-02 composer keyboard focus ring (HK-01 static contract)', () => {
  it('composer 真 button 交互件全部有 :focus-visible', () => {
    for (const cls of COMPOSER_BUTTON_CLASSES) {
      assert.match(
        chatCss,
        new RegExp(`\\.${cls.replace(/[-]/g, '\\-')}:focus-visible`),
        `.${cls}:focus-visible missing in simple-chat.css`,
      );
    }
  });

  it('焦点环统一 token 形态（2px accent + offset 2px），禁 UA 默认环漏收编', () => {
    // 每个类的 :focus-visible 规则体内必须用 token 环（允许分组选择器：类名后到下一个 { 之间
    // 可为其它选择器；{ 不可出现在选择器列表，故首个 { 即本规则体起点）。
    for (const cls of COMPOSER_BUTTON_CLASSES) {
      const re = new RegExp(
        `\\.${cls.replace(/[-]/g, '\\-')}:focus-visible[^{]*\\{([^}]*)\\}`,
      );
      const m = chatCss.match(re);
      assert.ok(m, `.${cls}:focus-visible rule missing`);
      assert.ok(
        m[1].includes(FOCUS_RULE),
        `.${cls}:focus-visible must use "${FOCUS_RULE}", got: ${m[1].trim().slice(0, 120)}`,
      );
      assert.match(m[1], /outline-offset:\s*2px/, `.${cls}:focus-visible outline-offset missing`);
    }
  });

  it('收编面与实现面一致：类在 copilot 域 tsx 真实使用（防棘轮化石）', () => {
    for (const cls of COMPOSER_BUTTON_CLASSES) {
      assert.ok(
        copilotTsx.includes(cls),
        `${cls} must still be referenced by copilot tsx (delete from contract if retired)`,
      );
    }
  });

  it('sc-example-card 既有 token 环不被回归（B4 既有面守恒）', () => {
    const re = /\.sc-example-card:focus-visible\s*\{([^}]*)\}/;
    const m = chatCss.match(re);
    assert.ok(m, '.sc-example-card:focus-visible rule missing');
    assert.ok(m[1].includes(FOCUS_RULE), 'example card ring must stay token-based');
  });
});
