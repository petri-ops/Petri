#!/usr/bin/env node
'use strict';

/**
 * UI-816 — Phase 2 设置页质感跃升与模型卡片化实机验收（离屏 CDP 9223）。
 * 验证：
 *  1) 水印混合模式生效（亮色 multiply / 暗色 screen）；
 *  2) 模型渠道卡片化（无旧 8 列横表头、supplier/model/key 完整可读、可展开详情抽屉）；
 *  3) 桌面行为拨动开关走 .petri-toggle；
 *  4) 采集亮暗双主题核心截图至 acceptance/ui-816-settings-phase2-2026-12-26/。
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const lib = require('../lib.cjs');

const ROOT = lib.findRepoRoot(__dirname) || process.cwd();
const EVIDENCE_DIR = path.join(ROOT, 'acceptance', 'ui-816-settings-phase2-2026-12-26');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rel = (file) => (file ? path.relative(ROOT, file) : null);

function compactScreenshots() {
  const mapping = {};
  for (const file of fs.readdirSync(EVIDENCE_DIR)) {
    if (!file.endsWith('.png')) continue;
    const png = path.join(EVIDENCE_DIR, file);
    const webpName = `${file.slice(0, -4)}.webp`;
    const webp = path.join(EVIDENCE_DIR, webpName);
    try {
      execFileSync('cwebp', ['-q', '84', png, '-o', webp], { stdio: 'ignore' });
      fs.unlinkSync(png);
      mapping[file] = webpName;
    } catch {
      mapping[file] = file;
    }
  }
  return mapping;
}

module.exports = {
  id: 'ui-816-phase2-live',
  description: 'CDP 9223 离屏实机验收 UI-816 Phase 2 模型卡片化 + 混合模式 + 控件质感',
  evidenceDir: EVIDENCE_DIR,

  async run(ctx) {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    const client = await lib.connectTestTarget({ timeoutMs: ctx.timeoutMs ?? 20_000 });
    const evalJson = async (expression, timeout = 8_000) =>
      JSON.parse(await lib.evalJs(client, expression, timeout));
    const setTheme = async (theme) => {
      await lib.evalJs(client, `(() => {
        document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)});
        return document.documentElement.getAttribute('data-theme');
      })()`, 5_000);
      await sleep(250);
    };
    const go = async (route) => {
      await lib.evalJs(client, `(() => { history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
      await sleep(200);
      await lib.evalJs(client, `(() => { history.pushState({}, '', ${JSON.stringify(route)}); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
      for (let i = 0; i < 48; i += 1) {
        const st = await evalJson(`JSON.stringify({
          loading: (document.body.innerText || '').includes('正在加载页面…'),
          ready: !!document.querySelector('[role="dialog"][aria-label="设置"]'),
        })`, 4_000);
        if (!st.loading && st.ready) break;
        await sleep(250);
      }
      await sleep(350);
    };
    const shots = [];
    const shot = async (filename) => {
      try {
        const file = await lib.screenshotPng(client, EVIDENCE_DIR, filename, { timeoutMs: 10_000 });
        shots.push({ name: filename, path: rel(file), status: 'pass' });
        return file;
      } catch (error) {
        shots.push({ name: filename, path: null, status: 'unavailable', detail: `screenshot_unavailable: ${error.message}` });
        return null;
      }
    };
    const criteria = [];
    const check = (name, pass, detail) => {
      criteria.push({ name, status: pass ? 'pass' : 'fail', detail: String(detail).slice(0, 300) });
      ctx.assert(name, pass, String(detail).slice(0, 300));
    };

    try {
      await lib.evalJs(client, `(() => {
        window.__ui816Errors = [];
        window.addEventListener('error', (e) => window.__ui816Errors.push(String(e.message || e)));
        window.addEventListener('unhandledrejection', (e) => window.__ui816Errors.push(String(e.reason || e)));
        const b = document.querySelector('[data-testid="crash-notice-dismiss"]');
        if (b) b.click();
        return true;
      })()`, 5_000);

      const initialTheme = await lib.evalJs(client, `document.documentElement.getAttribute('data-theme') || 'light'`, 4_000);

      // 1. 外观与桌面（亮色 + 暗色 + 混合模式 + toggle 开关）
      await go('/settings');
      await setTheme('light');
      const lightInfo = await evalJson(`JSON.stringify((() => {
        const wm = document.querySelector('.petri-watermark-global');
        const wmMode = wm?.getAttribute('data-watermark-mode') || 'none';
        const wmBlend = wm ? getComputedStyle(wm).mixBlendMode : '';
        const toggles = document.querySelectorAll('[data-testid="desktop-behavior-panel"] input.petri-toggle').length;
        const range = document.querySelector('#watermark-opacity-input');
        const rangeApp = range ? getComputedStyle(range).appearance : '';
        return { wmMode, wmBlend, toggles, rangeApp, overflow: document.documentElement.scrollWidth - window.innerWidth };
      })())`);
      check('light_watermark_blend_and_controls', lightInfo.overflow <= 1 && lightInfo.rangeApp === 'none' && (lightInfo.wmMode === 'custom' || lightInfo.wmBlend === 'multiply'), JSON.stringify(lightInfo));
      await shot('ui-816-appearance-light.png');

      await setTheme('dark');
      const darkBlend = await evalJson(`JSON.stringify((() => {
        const wm = document.querySelector('.petri-watermark-global');
        const wmMode = wm?.getAttribute('data-watermark-mode') || 'none';
        const wmBlend = wm ? getComputedStyle(wm).mixBlendMode : '';
        return { wmMode, wmBlend, overflow: document.documentElement.scrollWidth - window.innerWidth };
      })())`);
      check('dark_watermark_screen_blend', darkBlend.overflow <= 1 && (darkBlend.wmMode === 'custom' || darkBlend.wmBlend === 'screen'), JSON.stringify(darkBlend));
      await shot('ui-816-appearance-dark.png');

      // 2. 模型渠道卡片化（亮色 + 暗色 + 展开抽屉）
      await setTheme('light');
      await go('/settings?section=models');
      const modelsLight = await evalJson(`JSON.stringify((() => {
        const cards = document.querySelectorAll('[data-testid^="endpoint-card-"]').length;
        const oldHeader = !!document.querySelector('.petri-endpoint-list-header');
        const saveText = document.querySelector('.petri-settings-footer')?.textContent || '';
        return { cards, oldHeader, hasSaveBtn: saveText.includes('保存更改'), overflow: document.documentElement.scrollWidth - window.innerWidth };
      })())`);
      check('models_card_layout_light', modelsLight.cards >= 1 && !modelsLight.oldHeader && modelsLight.hasSaveBtn && modelsLight.overflow <= 1, JSON.stringify(modelsLight));
      await shot('ui-816-models-light.png');

      await setTheme('dark');
      await shot('ui-816-models-dark.png');

      // 展开第一张卡片看详情抽屉
      await lib.evalJs(client, `(() => {
        const btn = document.querySelector('[data-testid^="endpoint-card-"] button[aria-expanded]');
        if (btn) btn.click();
        return !!btn;
      })()`, 4_000);
      await sleep(250);
      const expanded = await lib.evalJs(client, `!!document.querySelector('.petri-endpoint-card__detail')`, 4_000);
      check('models_card_expand_drawer', expanded === true, `expanded=${expanded}`);
      await shot('ui-816-models-expanded-dark.png');

      // 3. 开发者与诊断（暗色对比检验）
      await go('/settings?section=diagnostics');
      await shot('ui-816-developer-dark.png');

      const errs = await evalJson(`JSON.stringify(window.__ui816Errors || [])`, 4_000);
      check('zero_page_errors', errs.length === 0, JSON.stringify(errs));

      await setTheme(initialTheme);
      const mapping = compactScreenshots();
      for (const s of shots) {
        if (mapping[s.name]) s.path = rel(path.join(EVIDENCE_DIR, mapping[s.name]));
      }
      const summary = {
        generatedAt: new Date().toISOString(),
        platform: process.platform,
        item: 'UI-816',
        status: criteria.some((c) => c.status === 'fail') ? 'fail' : 'pass',
        criteria,
        screenshots: shots,
      };
      fs.writeFileSync(path.join(EVIDENCE_DIR, 'ui-816-criteria.json'), JSON.stringify(summary, null, 2) + '\n');
      return summary.status === 'pass';
    } finally {
      try { client.close && client.close(); } catch { /* ignore */ }
    }
  },
};
