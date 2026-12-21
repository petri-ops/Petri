#!/usr/bin/env node
'use strict';

/**
 * UI 债清零实机判据（PHASE2-UI-DEBT · 2026-12-21）— 离屏 CDP 9223。
 *
 * 覆盖：
 *  - UI-723 首屏重依赖懒加载（首屏资源不含 three / Model3DScene / OrchestrationGraph / xyflow）
 *  - UI-719 断点档位 4 档（520/768/960/1200 无横向溢出、页面可用）
 *  - UI-725 背景水印可替换（外观分区：三态 + 内置图样六选一 + 透明度）
 *  - UI-513 跨端偏好同步失败可见化（拦截 /api/user/prefs → 失败横幅 role=status 出现；恢复后清条）
 *  - UI-534 MCP 服务货架（空态可达；带 server 的 policy 控件当前无配置服务不可达，如实记录）
 *
 * 纪律：只连 CDP 9223 已运行测试实例；不改产品源码；证据落 acceptance/ui-debt-clearance-2026-12-21/。
 */
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../lib.cjs');

const ROOT = lib.findRepoRoot(__dirname) || process.cwd();
const EVIDENCE_DIR = path.join(ROOT, 'acceptance', 'ui-debt-clearance-2026-12-21');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = {
  id: 'ui-debt-live',
  description: 'CDP 9223 离屏实机验收 UI 债（UI-723 / UI-719 / UI-725 / UI-513 / UI-534）',
  evidenceDir: EVIDENCE_DIR,

  async run(ctx) {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    const client = await lib.connectTestTarget({ timeoutMs: ctx.timeoutMs ?? 15_000 });
    const evalJson = async (expression, timeout = 6_000) => JSON.parse(await lib.evalJs(client, expression, timeout));
    const waitFor = async (expression, timeout = 10_000, interval = 250) => {
      const deadline = Date.now() + timeout;
      for (;;) {
        try { if (await lib.evalJs(client, expression, 4_000)) return true; } catch { /* retry */ }
        if (Date.now() >= deadline) return false;
        await sleep(interval);
      }
    };
    const go = async (route) => {
      await lib.evalJs(client, `(() => { history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
      await sleep(250);
      await lib.evalJs(client, `(() => { history.pushState({}, '', ${JSON.stringify(route)}); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
      await sleep(600);
    };
    const shot = async (filename) => {
      try { await lib.screenshotPng(client, EVIDENCE_DIR, filename, { timeoutMs: 8_000 }); return filename; }
      catch { return null; }
    };
    const criteria = [];
    const check = (id, name, pass, detail) => {
      criteria.push({ id, name, status: pass ? 'pass' : 'fail', detail: String(detail).slice(0, 300) });
      ctx.assert(`${id} ${name}`, pass, String(detail).slice(0, 300));
    };

    try {
      // 清掉可能残留的 crash-notice（仅本地态）
      await lib.evalJs(client, `(() => { const b = document.querySelector('[data-testid="crash-notice-dismiss"]'); if (b) b.click(); return !!b; })()`, 4_000).catch(() => null);

      // ── UI-723 首屏重依赖懒加载（初始加载资源清单） ─────────────────────
      const res = await evalJson(`JSON.stringify((() => {
        const names = performance.getEntriesByType('resource').map((e) => e.name);
        return {
          count: names.length,
          heavy: names.filter((n) => /three|Model3DScene|OrchestrationGraph|xyflow/i.test(n)),
          text: (document.body.innerText || '').slice(0, 120),
        };
      })())`);
      check('UI-723', '首屏资源不含 three/3D/编排重依赖', res.heavy.length === 0 && res.count > 0, `resources=${res.count} heavy=${JSON.stringify(res.heavy)}`);
      check('UI-723', '首屏渲染可用', /工作台|新建任务/.test(res.text), res.text.replace(/\n/g, ' '));
      await go('/');
      await shot('ui-723-first-paint.png');

      // ── UI-719 断点档位 4 档（无横向溢出） ───────────────────────────
      for (const width of [520, 768, 960, 1200]) {
        await client.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
        await sleep(500);
        const info = await evalJson(`JSON.stringify((() => ({
          innerWidth: window.innerWidth,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          text: (document.body.innerText || '').slice(0, 60),
        }))())`);
        check('UI-719', `断点 ${width} 无横向溢出`, info.overflow <= 1, `requested=${width} inner=${info.innerWidth} overflow=${info.overflow}px`);
      }
      await client.send('Emulation.clearDeviceMetricsOverride');
      await sleep(300);

      // ── UI-725 背景水印可替换（设置 → 外观） ─────────────────────────
      await go('/settings');
      const dialogReady = await waitFor(`!!document.querySelector('[role="dialog"][aria-label="设置"]')`, 8_000);
      check('UI-725', '设置对话框就绪', dialogReady, `dialog=${dialogReady}`);
      await lib.evalJs(client, `(() => { const b = [...document.querySelectorAll('.petri-settings-nav__item')].find((x) => (x.textContent || '').includes('外观')); if (b) b.click(); return !!b; })()`, 5_000);
      await sleep(700);
      const wm = await evalJson(`JSON.stringify((() => {
        const content = document.querySelector('[class*=petri-settings-content]');
        const text = (content && content.innerText) || '';
        return {
          hasLabel: text.includes('背景水印'),
          hasModes: ['无', '内置水墨', '自定义图片'].every((s) => text.includes(s)),
          hasGallery: text.includes('内置图样') && ['远山', '竹', '梅', '鲤', '松', '莲'].every((s) => text.includes(s)),
          selects: content ? content.querySelectorAll('select').length : 0,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      })())`);
      check('UI-725', '背景水印三态 + 内置图样六选一在场', wm.hasLabel && wm.hasModes && wm.hasGallery && wm.selects >= 2, JSON.stringify(wm));
      await shot('ui-725-watermark.png');

      // ── UI-513 跨端偏好同步失败可见化（拦截 /api/user/prefs） ─────────
      await client.send('Network.enable').catch(() => null);
      const original = await evalJson(`JSON.stringify((() => {
        const inp = document.querySelector('#font-scale-input');
        return { value: inp ? inp.value : null };
      })())`);
      await client.send('Network.setBlockedURLs', { urls: ['*user/prefs*'] });
      await lib.evalJs(client, `(() => {
        const inp = document.querySelector('#font-scale-input');
        if (!inp) return false;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(inp, String(Number(inp.value) + 5));
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`, 5_000);
      const bannerShown = await waitFor(`!!document.querySelector('[data-testid="prefs-sync-failed-banner"]')`, 10_000);
      const bannerInfo = await evalJson(`JSON.stringify((() => {
        const el = document.querySelector('[data-testid="prefs-sync-failed-banner"]');
        return { role: el ? el.getAttribute('role') : null, text: el ? (el.innerText || '').slice(0, 120) : '' };
      })())`);
      check('UI-513', '同步失败横幅出现（role=status）', bannerShown && bannerInfo.role === 'status' && /服务端同步失败/.test(bannerInfo.text), JSON.stringify(bannerInfo));
      await shot('ui-513-prefs-sync-failed.png');
      // 恢复：解除拦截 + 还原字号 → 重试成功 → 横幅清除
      await client.send('Network.setBlockedURLs', { urls: [] });
      await lib.evalJs(client, `(() => {
        const inp = document.querySelector('#font-scale-input');
        if (!inp) return false;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(inp, ${JSON.stringify(String(original.value))});
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`, 5_000);
      const bannerCleared = await waitFor(`!document.querySelector('[data-testid="prefs-sync-failed-banner"]')`, 12_000);
      check('UI-513', '恢复后失败横幅清除', bannerCleared, `bannerCleared=${bannerCleared}`);

      // ── UI-534 MCP 服务货架（空态可达；policy 控件需已配置 server） ────
      await go('/extensions?tab=mcp');
      const mcp = await evalJson(`JSON.stringify((() => {
        const shelf = document.querySelector('[data-testid="mcp-shelf"]');
        const text = (shelf && shelf.innerText) || '';
        return {
          shelf: !!shelf,
          empty: !!document.querySelector('[data-testid="mcp-empty"]'),
          cards: document.querySelectorAll('[data-testid^="mcp-card-"]').length,
          hasAdd: !!document.querySelector('[data-testid="mcp-add-toggle"]'),
        };
      })())`);
      check('UI-534', 'MCP 服务货架可达（空态）', mcp.shelf && mcp.hasAdd && (mcp.empty || mcp.cards > 0), JSON.stringify(mcp));
      await shot('ui-534-mcp-shelf.png');

      fs.writeFileSync(path.join(EVIDENCE_DIR, 'ui-debt-live-criteria.json'), JSON.stringify({ at: new Date().toISOString(), criteria, notes: { ui534: mcp } }, null, 2));
    } catch (error) {
      fs.writeFileSync(path.join(EVIDENCE_DIR, 'ui-debt-live-criteria.json'), JSON.stringify({ at: new Date().toISOString(), criteria, error: String(error && error.message || error) }, null, 2));
      throw error;
    }
  },
};
