#!/usr/bin/env node
'use strict';

/**
 * UI-769 / UI-770 — FEATURE-SLIMMING-S4 实机观感预审（离屏 CDP 9223）。
 *
 * UI-769：设置分区合并 13→9（core 7 + advanced 2）、旧深链归一、默认收敛、无横向溢出。
 * UI-770：左栏快捷组只留「新建任务」；命令面板（Cmd+K）覆盖 4 主面外入口；路由深链仍可达。
 * 纪律：只连 CDP 9223 已运行测试实例；不改台账/文档/产品源码；证据落 acceptance/ui-769-770-2026-12-18/。
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const lib = require('../lib.cjs');

const ROOT = lib.findRepoRoot(__dirname) || process.cwd();
const EVIDENCE_DIR = path.join(ROOT, 'acceptance', 'ui-769-770-2026-12-18');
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
      execFileSync('cwebp', ['-q', '78', png, '-o', webp], { stdio: 'ignore' });
      fs.unlinkSync(png);
      mapping[file] = webpName;
    } catch {
      mapping[file] = file;
    }
  }
  return mapping;
}

module.exports = {
  id: 'ui-769-770',
  description: 'CDP 9223 离屏实机验收 UI-769 设置分区合并 + UI-770 入口收敛',
  evidenceDir: EVIDENCE_DIR,

  async run(ctx) {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    const client = await lib.connectTestTarget({ timeoutMs: ctx.timeoutMs ?? 15_000 });
    const evalJson = async (expression, timeout = 6_000) =>
      JSON.parse(await lib.evalJs(client, expression, timeout));
    const waitFor = async (expression, timeout = 8_000, interval = 250) => {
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
      const settings = route.startsWith('/settings');
      const probe = `JSON.stringify((() => {
        const text = document.body.innerText || '';
        return {
          path: location.pathname + location.search,
          loading: text.includes('正在加载页面…'),
          settingsReady: !!document.querySelector('[role="dialog"][aria-label="设置"]'),
        };
      })())`;
      let last = null;
      for (let i = 0; i < 48; i += 1) {
        last = await evalJson(probe, 4_000);
        if (!last.loading && (!settings || last.settingsReady)) break;
        await sleep(250);
      }
      return last;
    };
    const shots = [];
    const shot = async (filename) => {
      try {
        const file = await lib.screenshotPng(client, EVIDENCE_DIR, filename, { timeoutMs: 8_000 });
        shots.push({ name: filename, path: rel(file), status: 'pass' });
        return file;
      } catch (error) {
        shots.push({ name: filename, path: null, status: 'unavailable', detail: `screenshot_unavailable: ${error.message}` });
        return null;
      }
    };

    const criteria769 = [];
    const criteria770 = [];
    const check = (list, name, pass, detail) => {
      list.push({ name, status: pass ? 'pass' : 'fail', detail: String(detail).slice(0, 300) });
      ctx.assert(name, pass, String(detail).slice(0, 300));
    };

    try {
      // 清掉测试实例早前崩溃留下的内存态 crash-notice（仅 setDismissed 本地态，不改偏好/DB），保证截图干净。
      await lib.evalJs(client, `(() => { const b = document.querySelector('[data-testid="crash-notice-dismiss"]'); if (b) b.click(); return !!b; })()`, 4_000);
      await sleep(150);

      // ── UI-769 默认态：core 7 + 高级折叠默认收起 + 无横向溢出 ──────────
      await go('/settings');
      const base = await evalJson(`JSON.stringify((() => {
        const items = [...document.querySelectorAll('.petri-settings-nav__item')].map((b) => b.querySelector('strong')?.textContent || '');
        return {
          items,
          dialog: !!document.querySelector('[role="dialog"][aria-label="设置"]'),
          advancedBtn: !!([...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('高级'))),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          h3: [...document.querySelectorAll('[class*=petri-settings-content] h3')].map((h) => h.textContent),
        };
      })())`);
      const core7 = ['模型接口', '语音', '外观', '通知与桌面', '用量与资源', '数据与维护', '关于'];
      check(criteria769, 'ui769_core_nav_7_default', JSON.stringify(base.items) === JSON.stringify(core7), `nav=${JSON.stringify(base.items)}`);
      check(criteria769, 'ui769_advanced_collapsed_default', base.advancedBtn && !base.items.includes('治理与决策') && !base.items.includes('网络与计算'), `nav=${JSON.stringify(base.items)}`);
      check(criteria769, 'ui769_no_horizontal_overflow_default', base.overflow <= 1, `overflow=${base.overflow}px`);
      await shot('ui-769-settings-default.png');

      // 展开高级：仅剩 2 个 advanced（治理与决策 / 网络与计算）
      await lib.evalJs(client, `(() => { const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').includes('高级')); if (!b) return false; b.click(); return true; })()`, 5_000);
      await sleep(350);
      const expanded = await evalJson(`JSON.stringify({ items: [...document.querySelectorAll('.petri-settings-nav__item')].map((b) => b.querySelector('strong')?.textContent || ''), overflow: document.documentElement.scrollWidth - window.innerWidth })`);
      check(criteria769, 'ui769_advanced_expanded_two', expanded.items.length === 9 && expanded.items.includes('治理与决策') && expanded.items.includes('网络与计算'), `nav=${JSON.stringify(expanded.items)}`);
      check(criteria769, 'ui769_no_horizontal_overflow_expanded', expanded.overflow <= 1, `overflow=${expanded.overflow}px`);
      await shot('ui-769-settings-nav-expanded.png');

      // 旧深链归一：network → 网络与计算（含联网与代理，标题不重复）
      await go('/settings?section=network');
      await waitFor(`(() => { const h = [...document.querySelectorAll('[class*=petri-settings-content] h3')].map((x) => x.textContent); return h.includes('网络与计算') && h.includes('联网与代理'); })()`, 6_000);
      const network = await evalJson(`JSON.stringify((() => {
        const h3 = [...document.querySelectorAll('[class*=petri-settings-content] h3')].map((x) => x.textContent);
        return {
          active: document.querySelector('.petri-settings-nav__item.active strong')?.textContent || '',
          h3,
          networkHeadings: h3.filter((t) => t === '联网与代理').length,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          hasProxyText: (document.querySelector('[class*=petri-settings-content]')?.textContent || '').includes('代理'),
        };
      })())`);
      check(criteria769, 'ui769_deeplink_network_to_compute', network.active === '网络与计算', `active=${network.active} h3=${JSON.stringify(network.h3)}`);
      check(criteria769, 'ui769_network_no_duplicate_heading', network.networkHeadings === 1 && network.hasProxyText, `联网与代理标题数=${network.networkHeadings}`);
      check(criteria769, 'ui769_no_horizontal_overflow_network', network.overflow <= 1, `overflow=${network.overflow}px`);
      await shot('ui-769-settings-network.png');

      // 旧深链归一：reasoning → models（推理档位）
      await go('/settings?section=reasoning');
      await waitFor(`(() => { const h = [...document.querySelectorAll('[class*=petri-settings-content] h3')].map((x) => x.textContent); return h.includes('推理档位'); })()`, 6_000);
      const reasoning = await evalJson(`JSON.stringify((() => {
        const h3 = [...document.querySelectorAll('[class*=petri-settings-content] h3')].map((x) => x.textContent);
        return { active: document.querySelector('.petri-settings-nav__item.active strong')?.textContent || '', h3, count: h3.filter((t) => t === '推理档位').length };
      })())`);
      check(criteria769, 'ui769_deeplink_reasoning_to_models', reasoning.active === '模型接口' && reasoning.count === 1 && reasoning.h3.includes('API Endpoint'), `active=${reasoning.active} h3=${JSON.stringify(reasoning.h3)}`);

      // 旧深链归一：keymap → desktop（快捷键）
      await go('/settings?section=keymap');
      await waitFor(`(() => [...document.querySelectorAll('[class*=petri-settings-content] h3')].some((x) => x.textContent === '快捷键'))()`, 6_000);
      const keymap = await evalJson(`JSON.stringify((() => {
        const h3 = [...document.querySelectorAll('[class*=petri-settings-content] h3')].map((x) => x.textContent);
        return { active: document.querySelector('.petri-settings-nav__item.active strong')?.textContent || '', count: h3.filter((t) => t === '快捷键').length };
      })())`);
      check(criteria769, 'ui769_deeplink_keymap_to_desktop', keymap.active === '通知与桌面' && keymap.count === 1, `active=${keymap.active} 快捷键标题数=${keymap.count}`);

      // 旧深链归一：experimental → maintenance（实验特性）
      await go('/settings?section=experimental');
      await waitFor(`(() => [...document.querySelectorAll('[class*=petri-settings-content] h3')].some((x) => x.textContent === '实验特性'))()`, 6_000);
      const experimental = await evalJson(`JSON.stringify((() => {
        const h3 = [...document.querySelectorAll('[class*=petri-settings-content] h3')].map((x) => x.textContent);
        return { active: document.querySelector('.petri-settings-nav__item.active strong')?.textContent || '', count: h3.filter((t) => t === '实验特性').length };
      })())`);
      check(criteria769, 'ui769_deeplink_experimental_to_maintenance', experimental.active === '数据与维护' && experimental.count === 1, `active=${experimental.active} 实验特性标题数=${experimental.count}`);

      // ── UI-770 左栏快捷组收敛 + 命令面板 + 路由深链 ──────────────────
      await go('/');
      await waitFor(`!!document.querySelector('[class*=leftQuickActions]')`, 8_000);
      const left = await evalJson(`JSON.stringify((() => {
        const btns = [...document.querySelectorAll('[class*=leftQuickActions] button')].map((b) => (b.textContent || '').trim());
        return { btns, hasOverview: !!([...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === '项目总览')), hasKnowledge: !!([...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === '知识空间')) };
      })())`);
      check(criteria770, 'ui770_left_quick_actions_only_newtask', left.btns.length === 1 && left.btns[0] === '新建任务' && !left.hasOverview && !left.hasKnowledge, `quick=${JSON.stringify(left.btns)}`);
      await shot('ui-770-left-quick-actions.png');

      await sleep(400);
      let paletteOpen = false;
      for (let i = 0; i < 20 && !paletteOpen; i += 1) {
        await lib.evalJs(client, `(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', metaKey: true, bubbles: true, cancelable: true })); return true; })()`, 5_000);
        await sleep(200);
        paletteOpen = await lib.evalJs(client, `!!document.querySelector('.cp-overlay')`, 3_000);
      }
      const palette = await evalJson(`JSON.stringify((() => {
        const labels = [...document.querySelectorAll('.cp-item-label')].map((e) => e.textContent || '');
        const settingsEntries = labels.filter((l) => l.startsWith('设置 · '));
        return {
          open: !!document.querySelector('.cp-overlay'),
          hasOverview: labels.includes('项目总览'),
          hasProjects: labels.includes('项目库'),
          hasKnowledge: labels.includes('知识空间'),
          hasExtensions: labels.includes('扩展中心'),
          settingsEntries,
        };
      })())`);
      check(criteria770, 'ui770_command_palette_covers_main_entries', palette.open && palette.hasOverview && palette.hasProjects && palette.hasKnowledge && palette.hasExtensions, `labels=${JSON.stringify(palette)}`);
      check(criteria770, 'ui770_command_palette_settings_9_merged', palette.settingsEntries.length === 9 && palette.settingsEntries.includes('设置 · 网络与计算') && palette.settingsEntries.includes('设置 · 治理与决策'), `settingsEntries=${JSON.stringify(palette.settingsEntries)}`);
      await shot('ui-770-command-palette.png');
      await lib.evalJs(client, `(() => { document.querySelector('.cp-overlay')?.click(); return true; })()`, 4_000);
      await sleep(250);

      const routes = [['/knowledge', '知识空间'], ['/extensions', '扩展中心'], ['/overview', '项目总览'], ['/projects', '项目管理']];
      const routeProbes = [];
      for (const [route, marker] of routes) {
        await go(route);
        await waitFor(`(document.body.innerText || '').includes(${JSON.stringify(marker)})`, 8_000);
        const p = await evalJson(`JSON.stringify({ path: location.pathname, hasMarker: (document.body.innerText || '').includes(${JSON.stringify(marker)}), overflow: document.documentElement.scrollWidth - window.innerWidth })`);
        routeProbes.push({ route, marker, ...p });
        check(criteria770, `ui770_route_reachable_${route.replace(/\W/g, '')}`, p.hasMarker && p.path === route && p.overflow <= 1, JSON.stringify(p));
      }
      await shot('ui-770-route-overview.png');

      const mapping = compactScreenshots();
      for (const s of shots) {
        if (mapping[s.name]) s.path = rel(path.join(EVIDENCE_DIR, mapping[s.name]));
      }
      const summary = {
        generatedAt: new Date().toISOString(),
        platform: process.platform,
        standard: '用户偏好 canonical（2026-11-20 定稿）：文字少、布局和谐、默认收敛不占空间、列宽克制；细节优先序「文字少」>「信息密度高」',
        items: [
          { id: 'UI-769', status: criteria769.some((c) => c.status === 'fail') ? 'fail' : 'pass', criteria: criteria769, screenshots: shots.map((s) => s.path).filter(Boolean) },
          { id: 'UI-770', status: criteria770.some((c) => c.status === 'fail') ? 'fail' : 'pass', criteria: criteria770, screenshots: shots.map((s) => s.path).filter(Boolean), routes: routeProbes },
        ],
        screenshots: shots,
      };
      fs.writeFileSync(path.join(EVIDENCE_DIR, 'ui-769-770-criteria.json'), JSON.stringify(summary, null, 2) + '\n');
      return criteria769.every((c) => c.status === 'pass') && criteria770.every((c) => c.status === 'pass');
    } finally {
      try { client.close && client.close(); } catch { /* ignore */ }
    }
  },
};
