#!/usr/bin/env node
'use strict';

/**
 * UI-815 — Settings IA v3 纯粹化重构实机验收（离屏 CDP 9223）。
 *
 * 验收点：
 *  1) core 6 分区 + 高级折叠默认收起；单行清爽导航（无 <small>、无 __footnote）；
 *  2) 各核心与开发者分区渲染正常且无横向溢出（scrollWidth <= innerWidth + 1）；
 *  3) 历史深链 ?section=diagnostics / keymap / usage 正确归一并展开对应区；
 *  4) 采集亮暗双主题截图至 acceptance/ui-815-settings-ia-v3-2026-12-26/。
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const lib = require('../lib.cjs');

const ROOT = lib.findRepoRoot(__dirname) || process.cwd();
const EVIDENCE_DIR = path.join(ROOT, 'acceptance', 'ui-815-settings-ia-v3-2026-12-26');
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
      execFileSync('cwebp', ['-q', '82', png, '-o', webp], { stdio: 'ignore' });
      fs.unlinkSync(png);
      mapping[file] = webpName;
    } catch {
      mapping[file] = file;
    }
  }
  return mapping;
}

module.exports = {
  id: 'ui-815-settings-ia-v3',
  description: 'CDP 9223 离屏实机验收 UI-815 设置页 IA v3（明暗双主题 + 深链归一 + 零溢出）',
  evidenceDir: EVIDENCE_DIR,

  async run(ctx) {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    const client = await lib.connectTestTarget({ timeoutMs: ctx.timeoutMs ?? 20_000 });
    const evalJson = async (expression, timeout = 8_000) =>
      JSON.parse(await lib.evalJs(client, expression, timeout));
    const waitFor = async (expression, timeout = 10_000, interval = 250) => {
      const deadline = Date.now() + timeout;
      for (;;) {
        try { if (await lib.evalJs(client, expression, 4_000)) return true; } catch { /* retry */ }
        if (Date.now() >= deadline) return false;
        await sleep(interval);
      }
    };
    const setTheme = async (theme) => {
      await lib.evalJs(client, `(() => {
        document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)});
        return document.documentElement.getAttribute('data-theme');
      })()`, 5_000);
      await sleep(250);
    };
    const go = async (route) => {
      await lib.evalJs(client, `(() => { history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
      await sleep(220);
      await lib.evalJs(client, `(() => { history.pushState({}, '', ${JSON.stringify(route)}); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
      for (let i = 0; i < 48; i += 1) {
        const st = await evalJson(`JSON.stringify({
          loading: (document.body.innerText || '').includes('正在加载页面…'),
          ready: !!document.querySelector('[role="dialog"][aria-label="设置"]'),
        })`, 4_000);
        if (!st.loading && st.ready) break;
        await sleep(250);
      }
      await sleep(300);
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

    const pageErrors = [];
    try {
      await lib.evalJs(client, `(() => {
        window.__ui815Errors = [];
        window.addEventListener('error', (e) => window.__ui815Errors.push(String(e.message || e)));
        window.addEventListener('unhandledrejection', (e) => window.__ui815Errors.push(String(e.reason || e)));
        const b = document.querySelector('[data-testid="crash-notice-dismiss"]');
        if (b) b.click();
        return true;
      })()`, 5_000);

      // ── 1. 默认态（外观与桌面，亮色 + 暗色）──
      await go('/settings');
      const initialTheme = await lib.evalJs(client, `document.documentElement.getAttribute('data-theme') || 'light'`, 4_000);
      await setTheme('light');
      const base = await evalJson(`JSON.stringify((() => {
        const navBtns = [...document.querySelectorAll('.petri-settings-nav__item')];
        const toggle = document.querySelector('.petri-settings-nav__group-toggle');
        const footnote = document.querySelector('.petri-settings-nav__footnote');
        const smalls = navBtns.filter((b) => !!b.querySelector('small')).length;
        const active = document.querySelector('.petri-settings-nav__item.active strong')?.textContent || '';
        const h3s = [...document.querySelectorAll('.petri-settings-section__heading h3')].map((e) => e.textContent || '');
        const sidebarW = Math.round(document.querySelector('.petri-settings-sidebar')?.getBoundingClientRect().width || 0);
        return {
          items: navBtns.map((b) => b.querySelector('strong')?.textContent || ''),
          smalls,
          hasFootnote: !!footnote,
          advExpanded: toggle?.getAttribute('aria-expanded') || null,
          active,
          h3s,
          sidebarW,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      })())`);
      check('core_6_nav_items', JSON.stringify(base.items) === JSON.stringify(['外观与桌面', '模型', '语音', 'Agent 与记忆', '数据与用量', '关于']), JSON.stringify(base.items));
      check('single_line_nav_no_small_or_footnote', base.smalls === 0 && !base.hasFootnote, `smalls=${base.smalls} footnote=${base.hasFootnote}`);
      check('advanced_collapsed_by_default', base.advExpanded === 'false', `expanded=${base.advExpanded}`);
      check('appearance_default_and_no_overflow', base.active === '外观与桌面' && base.overflow <= 1 && base.sidebarW >= 240, JSON.stringify(base));
      await shot('ui-815-appearance-light.png');

      await setTheme('dark');
      await shot('ui-815-appearance-dark.png');

      // ── 2. 模型 ──
      await go('/settings?section=models');
      const models = await evalJson(`JSON.stringify({
        active: document.querySelector('.petri-settings-nav__item.active strong')?.textContent || '',
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        hasHeading: (document.body.innerText || '').includes('API Endpoint'),
      })`);
      check('models_section_ok', models.active === '模型' && models.hasHeading && models.overflow <= 1, JSON.stringify(models));
      await shot('ui-815-models-dark.png');

      // ── 3. Agent 与记忆（MemoryPanel 主屏可见）──
      await setTheme('light');
      await go('/settings?section=decisions');
      await waitFor(`(document.body.innerText || '').includes('Agent 与记忆')`, 6_000);
      const gov = await evalJson(`JSON.stringify({
        active: document.querySelector('.petri-settings-nav__item.active strong')?.textContent || '',
        hasGov: (document.body.innerText || '').includes('工具审批与策略'),
        hasAuditTabs: !!document.querySelector('[data-testid="audit-tabs"]'),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      })`);
      check('decisions_gov_section_ok', gov.active === 'Agent 与记忆' && gov.hasGov && !gov.hasAuditTabs && gov.overflow <= 1, JSON.stringify(gov));
      await shot('ui-815-agent-memory-light.png');

      // ── 4. 数据与用量 ──
      await go('/settings?section=maintenance');
      const maint = await evalJson(`JSON.stringify({
        active: document.querySelector('.petri-settings-nav__item.active strong')?.textContent || '',
        hasSovereignty: !!document.querySelector('[data-testid="local-sovereignty-note"]'),
        hasBackup: (document.body.innerText || '').includes('配置备份与导入'),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      })`);
      check('maintenance_section_ok', maint.active === '数据与用量' && maint.hasSovereignty && maint.hasBackup && maint.overflow <= 1, JSON.stringify(maint));
      await shot('ui-815-maintenance-light.png');

      // ── 5. 开发者与诊断 + 历史深链 diagnostics 自动展开 ──
      await setTheme('dark');
      await go('/settings?section=diagnostics');
      const diag = await evalJson(`JSON.stringify({
        active: document.querySelector('.petri-settings-nav__item.active strong')?.textContent || '',
        advExpanded: document.querySelector('.petri-settings-nav__group-toggle')?.getAttribute('aria-expanded') || null,
        diagOpen: !!document.querySelector('[data-testid="diagnostics-fold"]')?.open,
        hasNoLegacyText: !(document.body.innerText || '').includes('原「联网与代理」并入本区'),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      })`);
      check('legacy_diagnostics_deeplink_ok', diag.active === '开发者与诊断' && diag.advExpanded === 'true' && diag.diagOpen && diag.hasNoLegacyText && diag.overflow <= 1, JSON.stringify(diag));
      await shot('ui-815-developer-dark.png');

      // ── 6. 历史深链 keymap / usage 归一 ──
      await go('/settings?section=keymap');
      const km = await lib.evalJs(client, `document.querySelector('.petri-settings-nav__item.active strong')?.textContent || ''`, 4_000);
      check('legacy_keymap_deeplink_ok', km === '外观与桌面', `active=${km}`);

      await go('/settings?section=usage');
      const us = await lib.evalJs(client, `document.querySelector('.petri-settings-nav__item.active strong')?.textContent || ''`, 4_000);
      check('legacy_usage_deeplink_ok', us === '数据与用量', `active=${us}`);

      const errs = await evalJson(`JSON.stringify(window.__ui815Errors || [])`, 4_000);
      pageErrors.push(...errs);
      check('zero_page_errors', pageErrors.length === 0, JSON.stringify(pageErrors));

      await setTheme(initialTheme);
      const mapping = compactScreenshots();
      for (const s of shots) {
        if (mapping[s.name]) s.path = rel(path.join(EVIDENCE_DIR, mapping[s.name]));
      }
      const summary = {
        generatedAt: new Date().toISOString(),
        platform: process.platform,
        item: 'UI-815',
        status: criteria.some((c) => c.status === 'fail') ? 'fail' : 'pass',
        criteria,
        screenshots: shots,
      };
      fs.writeFileSync(path.join(EVIDENCE_DIR, 'ui-815-criteria.json'), JSON.stringify(summary, null, 2) + '\n');
      return summary.status === 'pass';
    } finally {
      try { client.close && client.close(); } catch { /* ignore */ }
    }
  },
};
