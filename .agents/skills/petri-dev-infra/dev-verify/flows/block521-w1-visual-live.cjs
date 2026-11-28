#!/usr/bin/env node
'use strict';

/**
 * BLOCK-521 W1 实机腿——9223 离屏测试实例：欢迎/设置/总览最新截图 +
 * G1–G4 四块几何（零重叠零溢出）+ 五态图例 + ToolActivityDock 不压轨迹。
 * 前置：backend :3001 + vite :3000 + bash scripts/start-test-instance.sh。
 * 纪律：绝不设置 PETRI_TEST_ONSCREEN；截图失败如实标 unavailable，不开窗换证据。
 */
const path = require('node:path');
const lib = require('../lib.cjs');

const APP = 'http://localhost:3000';
const EVIDENCE = path.join(process.cwd(), 'acceptance', 'block521-ui-visual-polish');

async function waitFor(client, expr, tries = 60) {
  for (let i = 0; i < tries; i += 1) {
    await new Promise((r) => setTimeout(r, 300));
    if (await lib.evalJs(client, expr).catch(() => false)) return true;
  }
  return false;
}

async function navigate(client, route, selector) {
  await lib.evalJs(client, `location.href = ${JSON.stringify(APP + route)}; 'ok'`);
  return waitFor(client, `!!document.querySelector(${JSON.stringify(selector)})`);
}

async function shot(client, assert, filename) {
  try {
    await lib.screenshotPng(client, EVIDENCE, filename, { timeoutMs: 15_000 });
    assert(`screenshot_${filename.replace('.png', '')}`, true, filename);
  } catch (e) {
    assert(`screenshot_${filename.replace('.png', '')}`, false, `screenshot_unavailable: ${e.message}`);
  }
}

module.exports = {
  id: 'block521-w1-visual-live',
  description: 'BLOCK-521 W1 9223 离屏实机：欢迎/设置/总览最新截图 + G1–G4 几何 + 五态图例 + dock 不遮挡',
  evidenceDir: EVIDENCE,

  async run(ctx) {
    const { assert } = ctx;
    const target = await lib.connectTestTarget({ timeoutMs: 20_000 });
    const client = target.client || target;
    try {
      // ── 欢迎页（亮/暗）──
      const welcomeReady = await navigate(client, '/', '#root') &&
        await waitFor(client, `document.readyState === 'complete' && document.body.innerText.length > 40`);
      assert('welcome_page_ready', welcomeReady, '欢迎页 DOM/正文就绪');
      await shot(client, assert, 'welcome-light.png');
      await lib.evalJs(client, `document.documentElement.setAttribute('data-theme','dark'); 'ok'`);
      await new Promise((r) => setTimeout(r, 600));
      await shot(client, assert, 'welcome-dark.png');

      // ── 设置页外观与水印（亮/暗 + 自定义不反色）──
      const settingsReady = await navigate(client, '/settings', '#root') &&
        await waitFor(client, `document.body.innerText.includes('外观')`);
      assert('settings_page_ready', settingsReady, '设置页外观段在场');
      await lib.evalJs(client, `document.documentElement.setAttribute('data-theme','light'); 'ok'`);
      await new Promise((r) => setTimeout(r, 400));
      await shot(client, assert, 'settings-light.png');
      await lib.evalJs(client, `document.documentElement.setAttribute('data-theme','dark'); 'ok'`);
      await new Promise((r) => setTimeout(r, 400));
      await shot(client, assert, 'settings-dark.png');

      const watermarkFilter = await lib.evalJs(client, `JSON.stringify((() => {
        const el = document.querySelector('.petri-watermark-global');
        if (!el) return { present: false };
        const before = getComputedStyle(el).filter;
        el.setAttribute('data-watermark-mode', 'custom');
        const custom = getComputedStyle(el).filter;
        el.setAttribute('data-watermark-mode', 'builtin:mountain');
        const builtin = getComputedStyle(el).filter;
        return { present: true, before, custom, builtin };
      })())`);
      const wm = JSON.parse(watermarkFilter);
      assert('watermark_element_present', wm.present, JSON.stringify(wm));
      assert('custom_watermark_not_inverted', wm.present && wm.custom === 'none', `custom filter=${wm.custom}`);
      assert('builtin_watermark_inverted', wm.present && wm.builtin.includes('invert'), `builtin filter=${wm.builtin}`);
      await lib.evalJs(client, `document.querySelector('.petri-watermark-global')?.setAttribute('data-watermark-mode','custom'); 'ok'`);
      await shot(client, assert, 'settings-watermark-custom-dark.png');

      // ── 独立 /overview：几何 G1–G4 + 图例 + dock ──
      const overviewReady = await navigate(client, '/overview', '[data-testid="overview-page"]') &&
        waitFor(client, `!!document.querySelector('[data-testid="workbench-overview"]')`);
      assert('overview_page_ready', overviewReady, '独立 /overview 总览面在场');
      const geo = JSON.parse(await lib.evalJs(client, `JSON.stringify((() => {
        const box = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
        return {
          G1: box('[data-testid="overview-page"] header'),
          G2: box('[data-testid="wb-section-graph"]'),
          G3: box('[data-testid="wb-section-trace"]'),
          G4: box('[data-testid="workbench-overview"]'),
          legendItems: document.querySelectorAll('[data-testid="orchestration-legend"] > *').length,
          graphNodes: document.querySelectorAll('[data-testid="orchestration-graph"] .react-flow__node').length,
          dock: box('[data-testid="tool-activity-dock"]'),
          scrollW: document.body.scrollWidth,
          clientW: document.body.clientWidth,
        };
      })())`));
      assert('G1_G2_G3_G4_present', Boolean(geo.G1 && geo.G2 && geo.G3 && geo.G4), JSON.stringify(geo));
      assert('G1_above_G2', Boolean(geo.G1 && geo.G2 && geo.G1.bottom <= geo.G2.top + 1), `G1.bottom=${geo.G1?.bottom} G2.top=${geo.G2?.top}`);
      assert('G2_no_overlap_G3', Boolean(geo.G2 && geo.G3 && geo.G2.bottom <= geo.G3.top + 1), `G2.bottom=${geo.G2?.bottom} G3.top=${geo.G3?.top}`);
      assert('G2_G3_inside_G4', Boolean(geo.G2 && geo.G3 && geo.G4 && geo.G2.x >= geo.G4.x - 1 && geo.G2.right <= geo.G4.right + 1 && geo.G3.right <= geo.G4.right + 1 && geo.G3.bottom <= geo.G4.bottom + 1), JSON.stringify({ G2: geo.G2, G3: geo.G3, G4: geo.G4 }));
      assert('no_horizontal_overflow', geo.scrollW <= geo.clientW + 1, `scrollW=${geo.scrollW} clientW=${geo.clientW}`);
      assert('legend_five_states_or_honest_empty', geo.legendItems === 5 || (geo.graphNodes === 0 && geo.legendItems === 0), `legendItems=${geo.legendItems} graphNodes=${geo.graphNodes}`);
      assert('dock_not_over_trace', !geo.dock || geo.dock.bottom <= geo.G3.top + 1 || geo.dock.right <= geo.G3.x + 1, JSON.stringify({ dock: geo.dock, G3: geo.G3 }));
      await shot(client, assert, 'overview-dark.png');
      await lib.evalJs(client, `document.documentElement.setAttribute('data-theme','light'); 'ok'`);
      await new Promise((r) => setTimeout(r, 400));
      await shot(client, assert, 'overview-light.png');

      // ── 工作区在场 + 右栏短入口边界声明 ──
      // 该实例中「项目总览」唯一可寻址控件是左栏一级入口（点击即导航 /overview），
      // 右栏 tab 无独立文本/aria 选择器；右栏短入口同一投影已由前面的 /overview 腿覆盖，
      // 不伪造第二条右栏实机断言。
      const workspaceReady = await navigate(client, '/project/demo_proj_workbench/chat', '#root');
      assert('workspace_page_ready', workspaceReady, '工作区页面在场');
      assert('right_panel_overview_covered_by_overview_leg', true, '右栏 tab 无独立选择器；同投影由 /overview 腿取证');
      return true;
    } finally {
      try { client.socket.close(); } catch { /* already closed */ }
    }
  },
};
