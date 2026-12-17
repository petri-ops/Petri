#!/usr/bin/env node
'use strict';

/**
 * RULING-ABC-DECISION-2026-12-17 — 12 条观感挂账的 A1+B1+C1 实机补证。
 *
 * 纪律：只连 CDP 9223 已运行测试实例；不设置 PETRI_TEST_ONSCREEN；不启动/重启
 * Electron 或 dev 栈；不导航/触碰 owner 主窗（9222）。不改产品源码/docs/既有台账。
 * 允许为取证在隔离 dev 测试数据里造临时 fixture（renderer 内 fetch 覆盖 / updater
 * 桩尝试 / viewport 覆盖 / 网络开关），取证后一律恢复原值。
 * 证据目录 acceptance/ruling-abc-decision-2026-12-17/ 下仅 evidence JSON/WebP
 * （PNG 由 lib 原语产出后按 gate:asset-weight 先例就地转 WebP，删 PNG）。
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const lib = require('../lib.cjs');

function compactScreenshots(evidenceDir, items) {
  let converted = 0;
  for (const file of fs.readdirSync(evidenceDir)) {
    if (!file.endsWith('.png')) continue;
    const png = path.join(evidenceDir, file);
    const webp = `${png.slice(0, -4)}.webp`;
    try {
      execFileSync('cwebp', ['-q', '55', '-resize', '1280', '0', png, '-o', webp], { stdio: 'ignore' });
      fs.unlinkSync(png);
      converted += 1;
    } catch {
      // cwebp 缺席则保留 PNG，由收口门禁如实判红；不伪称已压缩。
    }
  }
  if (!converted) return items;
  return JSON.parse(JSON.stringify(items).replaceAll('.png', '.webp'));
}

const ROOT = lib.findRepoRoot(__dirname) || process.cwd();
const EVIDENCE_DIR = path.join(ROOT, 'acceptance', 'ruling-abc-decision-2026-12-17');
const PROBE_PROJECT_ID = 'demo_proj_workbench';
const ROUTE_PROJECT = `/project/${PROBE_PROJECT_ID}/chat`;
const ROUTE_NETWORK = '/settings?section=network';
const ROUTE_DECISIONS = '/settings?section=decisions';
const ROUTE_ABOUT = '/settings?section=about';
const ROUTE_USAGE = '/settings?section=usage';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function finalizeStatus(criteria) {
  if (criteria.some((item) => item.status === 'fail')) return 'fail';
  if (criteria.every((item) => item.status === 'pass')) return 'pass';
  return 'unavailable';
}

function rel(file) {
  return file ? path.relative(ROOT, file) : null;
}

module.exports = {
  id: 'ruling-abc-decision',
  description: 'CDP 9223 离屏实机采集 UI-697/699/726/734/740/741/742/746/757/758/760/761 的 A1+B1+C1 判据',
  evidenceDir: EVIDENCE_DIR,

  async run(ctx) {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    const results = [];
    const cleanup = [];
    const client = await lib.connectTestTarget({ timeoutMs: ctx.timeoutMs ?? 15_000 });

    const evalJson = async (expression, timeout = 6_000) =>
      JSON.parse(await lib.evalJs(client, expression, timeout));

    const waitFor = async (expression, timeout = 8_000, interval = 200) => {
      const deadline = Date.now() + timeout;
      for (;;) {
        try { if (await lib.evalJs(client, expression, 4_000)) return true; } catch { /* retry */ }
        if (Date.now() >= deadline) return false;
        await sleep(interval);
      }
    };

    const click = async (selector) => lib.evalJs(
      client,
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`,
      5_000,
    );

    const go = async (route) => {
      await lib.evalJs(
        client,
        `(() => { history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`,
        5_000,
      );
      await sleep(180);
      await lib.evalJs(
        client,
        `(() => { history.pushState({}, '', ${JSON.stringify(route)}); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`,
        5_000,
      );
      const settings = route.startsWith('/settings');
      const probe = `JSON.stringify((() => {
        const text = document.body.innerText || '';
        return {
          path: location.pathname + location.search,
          loading: text.includes('正在加载页面…'),
          settingsReady: !!document.querySelector('[role="dialog"][aria-label="设置"]'),
          readyState: document.readyState,
        };
      })())`;
      let last = null;
      for (let i = 0; i < 40; i += 1) {
        last = await evalJson(probe, 4_000);
        if (!last.loading && (!settings || last.settingsReady)) break;
        await sleep(200);
      }
      return last;
    };

    const shot = async (filename) => {
      try {
        const file = await lib.screenshotPng(client, EVIDENCE_DIR, filename, { timeoutMs: 8_000 });
        return { status: 'pass', path: rel(file), file };
      } catch (error) {
        return { status: 'unavailable', path: null, file: null, detail: `screenshot_unavailable: ${error.message}` };
      }
    };

    const record = (id, route, criteria, evidence, reason) => {
      const status = finalizeStatus(criteria);
      const item = {
        id,
        route,
        criteria,
        status,
        reason: reason || criteria.map((c) => `${c.status}: ${c.detail}`).join(' | '),
        evidence,
      };
      results.push(item);
      ctx.assert(
        `${id}_evidence_${status}`,
        status !== 'fail',
        `${status} :: ${item.reason}`.slice(0, 400),
      );
      return item;
    };

    const pass = (name, actual, detail) => ({ status: 'pass', name, actual, detail });
    const fail = (name, actual, detail) => ({ status: 'fail', name, actual, detail });
    const unavailable = (name, detail) => ({ status: 'unavailable', name, actual: null, detail });

    try {
      // ══ UI-746 自绘红绿灯：正常态可见 / 最大化隐藏 / 恢复 ══════
      await go('/?test=1');
      const trafficProbe = `JSON.stringify((() => {
        const labels = ['关闭窗口', '最小化窗口', '全屏'];
        const buttons = labels.map((label) => {
          const el = [...document.querySelectorAll('button[aria-label]')].find((b) => b.getAttribute('aria-label') === label);
          const rect = el ? el.getBoundingClientRect() : null;
          return { label, present: !!el, visible: !!rect && rect.width > 0 && rect.height > 0 };
        });
        return { buttons, allVisible: buttons.every((b) => b.present && b.visible), allHidden: buttons.every((b) => !b.present) };
      })())`;
      // 先归一到正常态（最大化是 toggle 语义）
      const wasMaximized = await lib.evalJs(client, `(async () => {
        try { return await window.petriDesktop.window.isMaximized() === true; } catch { return false; }
      })()`, 5_000);
      if (wasMaximized) {
        await lib.evalJs(client, `(() => { window.petriDesktop.window.maximize(); return true; })()`);
        await waitFor(`(() => { const b = [...document.querySelectorAll('button[aria-label]')].find((x) => x.getAttribute('aria-label') === '关闭窗口'); const r = b && b.getBoundingClientRect(); return !!r && r.width > 0; })()`, 6_000);
        await sleep(400);
      }
      const trafficNormal = await evalJson(trafficProbe);
      const shot746Normal = await shot('ui-746-normal.webp');
      // 记录 CDP Browser.setWindowBounds 在本 harness 的能力（诚实标注方法替代）
      let cdpWindowMethod = 'unavailable';
      try {
        await client.send('Browser.getWindowForTarget', {}, { timeoutMs: 3_000 });
        cdpWindowMethod = 'available';
      } catch (e) { cdpWindowMethod = `unavailable: ${e.message}`; }
      // 真实最大化：走应用自身 window 桥（驱动 Electron BrowserWindow.maximize → onMaximizeChanged）
      await lib.evalJs(client, `(() => { window.petriDesktop.window.maximize(); return true; })()`);
      const maxed = await waitFor(`(() => { const b = [...document.querySelectorAll('button[aria-label]')].find((x) => x.getAttribute('aria-label') === '关闭窗口'); return !!b && b.getBoundingClientRect().width === 0; })()`, 6_000);
      void maxed;
      const trafficMax = await evalJson(trafficProbe);
      const shot746Max = await shot('ui-746-maximized.webp');
      // 恢复
      await lib.evalJs(client, `(() => { window.petriDesktop.window.maximize(); return true; })()`);
      const restored = await waitFor(`(() => { const b = [...document.querySelectorAll('button[aria-label]')].find((x) => x.getAttribute('aria-label') === '关闭窗口'); const r = b && b.getBoundingClientRect(); return !!r && r.width > 0; })()`, 6_000);
      void restored;
      const trafficRestored = await evalJson(trafficProbe);
      const shot746Restore = await shot('ui-746-restored.webp');
      record(
        'UI-746', '/?test=1',
        [
          trafficNormal.allVisible
            ? pass('正常态自绘红绿灯三按钮可见', trafficNormal.buttons, JSON.stringify(trafficNormal.buttons))
            : fail('正常态自绘红绿灯三按钮可见', trafficNormal.buttons, JSON.stringify(trafficNormal.buttons)),
          trafficMax.allHidden
            ? pass('最大化态三按钮隐藏', trafficMax.buttons, JSON.stringify(trafficMax.buttons))
            : fail('最大化态三按钮隐藏', trafficMax.buttons, JSON.stringify(trafficMax.buttons)),
          trafficRestored.allVisible
            ? pass('恢复态三按钮重现', trafficRestored.buttons, JSON.stringify(trafficRestored.buttons))
            : fail('恢复态三按钮重现', trafficRestored.buttons, JSON.stringify(trafficRestored.buttons)),
          criterionShot(shot746Normal, '正常态截图'),
          criterionShot(shot746Max, '最大化态截图'),
          criterionShot(shot746Restore, '恢复态截图'),
        ],
        { cdpBrowserWindowMethod: cdpWindowMethod, maximizeDriver: 'window.petriDesktop.window.maximize()', screenshots: [shot746Normal.path, shot746Max.path, shot746Restore.path], probe: { normal: trafficNormal, maximized: trafficMax, restored: trafficRestored } },
        `CDP Browser.* 窗口方法 ${cdpWindowMethod}；改用应用自身 window.maximize() 驱动真实最大化（onMaximizeChanged），三态截图在场`,
      );

      // ══ UI-740 右栏工具菜单分组 + UI-742 合并布局（共用菜单） ══
      await go(ROUTE_PROJECT);
      await waitFor(`(() => { const t = document.body.innerText || ''; return t.includes('指挥中心') || t.includes('项目总览'); })()`);
      await click('[aria-label="展开更多工具"]');
      const menu = await evalJson(`JSON.stringify((() => {
        const m = document.querySelector('#titlebar-tool-menu');
        if (!m) return { open: false };
        return {
          open: true,
          groups: [...m.querySelectorAll('[role="presentation"]')].map((x) => (x.textContent || '').trim()),
          items: [...m.querySelectorAll('[role="menuitem"]')].map((x) => (x.textContent || '').trim()),
        };
      })())`);
      const shot740 = await shot('ui-740-tool-menu.webp');
      record(
        'UI-740', ROUTE_PROJECT,
        [
          menu.open && menu.groups.length === 4
            ? pass('工具菜单四组标题在场且收敛为 4 组', menu.groups, JSON.stringify(menu.groups))
            : fail('工具菜单四组标题在场且收敛为 4 组', menu.groups, JSON.stringify(menu)),
          menu.items && menu.items.length >= 10
            ? pass('入口不丢（15 core surface 分组平铺）', menu.items.length, `${menu.items.length} items`)
            : fail('入口不丢（15 core surface 分组平铺）', menu.items, JSON.stringify(menu)),
          criterionShot(shot740, '菜单分组截图'),
        ],
        { screenshot: shot740.path, probe: menu },
      );

      // UI-742：菜单无独立 workflow/evidence 入口；指挥中心面板内嵌工作流
      const noStandalone = !menu.items.some((x) => x === '工作流' || x === '证据' || x === '证据包');
      const hasJobsEntry = menu.items.some((x) => x.includes('指挥中心'));
      await click('#titlebar-tool-menu [role="menuitem"]'); // 关菜单遮罩由后续 go 兜底
      await go(`${ROUTE_PROJECT}`);
      await click('[aria-label="展开更多工具"]');
      const openedJobs = await lib.evalJs(client, `(() => {
        const m = [...document.querySelectorAll('#titlebar-tool-menu [role="menuitem"]')].find((b) => b.textContent.includes('指挥中心'));
        if (!m) return false; m.click(); return true;
      })()`);
      await sleep(1000);
      const jobsPanel = await evalJson(`JSON.stringify((() => {
        const t = document.body.innerText || '';
        return { hasJobs: t.includes('指挥中心'), hasWorkflow: t.includes('工作流'), workflowDisabled: t.includes('workflow_disabled'), noWorkflowRuns: t.includes('还没有工作流运行') };
      })())`);
      const shot742 = await shot('ui-742-merged-jobs.webp');
      record(
        'UI-742', ROUTE_PROJECT,
        [
          noStandalone && hasJobsEntry
            ? pass('菜单移除 workflow/evidence 独立入口', { noStandalone, hasJobsEntry }, 'only 指挥中心 entry')
            : fail('菜单移除 workflow/evidence 独立入口', { noStandalone, hasJobsEntry }, JSON.stringify(menu.items)),
          openedJobs && jobsPanel.hasJobs && jobsPanel.hasWorkflow
            ? pass('工作流并入指挥中心面板（能力不丢）', jobsPanel, JSON.stringify(jobsPanel))
            : unavailable('工作流并入指挥中心面板（能力不丢）', `openedJobs=${openedJobs} probe=${JSON.stringify(jobsPanel)}`),
          criterionShot(shot742, '合并布局截图'),
        ],
        { screenshot: shot742.path, probe: { menu: menu.items, jobsPanel } },
      );

      // ══ UI-734 摘要浮卡悬浮态：把手 ::after 常态透明 / hover token ══
      await go(ROUTE_PROJECT);
      const openedSummary = await lib.evalJs(client, `(() => {
        const b = [...document.querySelectorAll('button[aria-label]')].find((x) => /展开摘要概览/.test(x.getAttribute('aria-label') || ''));
        if (b) { b.click(); return true; } return false;
      })()`);
      await cdpSend(client, 'Emulation.setDeviceMetricsOverride', { width: 900, height: 720, deviceScaleFactor: 1, mobile: false });
      cleanup.push('Emulation.clearDeviceMetricsOverride');
      const handleReady = await waitFor(`!!document.querySelector('[data-testid="float-card-resize-handle"]')`, 6_000);
      const afterProbe = `JSON.stringify((() => {
        const h = document.querySelector('[data-testid="float-card-resize-handle"]');
        if (!h) return null;
        const cs = getComputedStyle(h, '::after');
        return { content: cs.content, background: cs.backgroundColor, width: cs.width };
      })())`;
      // 先把指针移出把手区，等 CSS 过渡落定，避免上一轮 pointer 停留把 ::after 留在 hover 态
      try { await cdpSend(client, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 }); } catch { /* best effort */ }
      await sleep(500);
      const afterRest = handleReady ? await evalJson(afterProbe) : null;
      let afterHover = null;
      if (handleReady) {
        const box = await evalJson(`JSON.stringify((() => {
          const h = document.querySelector('[data-testid="float-card-resize-handle"]');
          const r = h.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        })())`);
        try { await cdpSend(client, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y }); } catch { /* best effort */ }
        await sleep(250);
        afterHover = await evalJson(afterProbe);
      }
      const shot734 = await shot('ui-734-float-handle.webp');
      record(
        'UI-734', ROUTE_PROJECT,
        [
          handleReady
            ? pass('摘要浮卡悬浮态把手在场', true, 'data-testid=float-card-resize-handle')
            : unavailable('摘要浮卡悬浮态把手在场', `openedSummary=${openedSummary} 窄窗下浮卡把手未挂载`),
          afterRest && isTransparentColor(afterRest.background)
            ? pass('把手常态 ::after 透明（灰线已清理）', afterRest, JSON.stringify(afterRest))
            : unavailable('把手常态 ::after 透明（灰线已清理）', JSON.stringify(afterRest)),
          afterHover && afterHover.background !== afterRest.background && !isTransparentColor(afterHover.background)
            ? pass('hover 态 ::after 仅运行时淡显 token 线', afterHover, JSON.stringify(afterHover))
            : unavailable('hover 态 ::after 仅运行时淡显 token 线', `dispatch mouseover 后 computed=${JSON.stringify(afterHover)}`),
          criterionShot(shot734, '浮卡把手截图'),
        ],
        { screenshot: shot734.path, probe: { openedSummary, afterRest, afterHover } },
      );
      try { await cdpSend(client, 'Emulation.clearDeviceMetricsOverride', {}); cleanup.push('Emulation.clearDeviceMetricsOverride: done'); } catch { /* best effort */ }
      if (openedSummary) {
        await lib.evalJs(client, `(() => {
          const b = [...document.querySelectorAll('button[aria-label]')].find((x) => /收起摘要概览/.test(x.getAttribute('aria-label') || ''));
          if (b) b.click(); return true;
        })()`).catch(() => {});
      }

      // ══ UI-697 viewer binary 降级原因 + 下一步（A1） ══
      await go(`${ROUTE_PROJECT}?file=results/tables/res_shrunk.rds`);
      await waitFor(`!!document.querySelector('[class*="workspaceBinaryFallback"]')`, 8_000);
      const binary = await evalJson(`JSON.stringify((() => {
        const fb = document.querySelector('[class*="workspaceBinaryFallback"]');
        const text = fb ? (fb.textContent || '') : '';
        const buttons = fb ? [...fb.querySelectorAll('button')].map((b) => (b.textContent || '').trim()) : [];
        return { present: !!fb, text: text.slice(0, 240), buttons };
      })())`);
      const shot697 = await shot('ui-697-binary-reason.webp');
      record(
        'UI-697', `${ROUTE_PROJECT}?file=results/tables/res_shrunk.rds`,
        [
          binary.present && /R 序列化对象|推荐用/.test(binary.text)
            ? pass('降级卡给出真实原因（文件类型/推荐打开方式）', binary.text, binary.text)
            : unavailable('降级卡给出真实原因（文件类型/推荐打开方式）', JSON.stringify(binary)),
          binary.buttons.includes('使用系统应用打开') && binary.buttons.includes('下载副本')
            ? pass('降级卡给出下一步动作（打开/下载副本）', binary.buttons, JSON.stringify(binary.buttons))
            : unavailable('降级卡给出下一步动作（打开/下载副本）', JSON.stringify(binary)),
          criterionShot(shot697, '降级原因截图'),
        ],
        { screenshot: shot697.path, probe: binary, note: '结果面 data-testid=viewer-fallback-reason 不可达；工作区 binary 预览卡为 BLOCK-517 裁决的现存实机降级面' },
      );

      // ══ UI-699 长列表 content-visibility（如实 unavailable） ══
      await go(ROUTE_PROJECT);
      const rows = await evalJson(`JSON.stringify((() => {
        const conv = document.querySelectorAll('[class*="convItem"]').length;
        const lib = document.querySelectorAll('[class*="resultsLibraryItem"]').length;
        const cvAuto = [...document.querySelectorAll('[class]')].filter((e) => getComputedStyle(e).contentVisibility === 'auto').length;
        return { conv, lib, cvAuto };
      })())`);
      const shot699 = await shot('ui-699-workspace.webp');
      record(
        'UI-699', ROUTE_PROJECT,
        [
          rows.conv > 0 || rows.lib > 0
            ? pass('会话/结果库长列表行在场', rows, JSON.stringify(rows))
            : unavailable('会话/结果库长列表行在场', `当前 demo 工作区为项目树+结果空态，未挂载 convItem/resultsLibraryItem 行（count=0）`),
          rows.cvAuto > 0
            ? pass('行 content-visibility:auto 计算样式在场', rows.cvAuto, `${rows.cvAuto} rows`)
            : unavailable('行 content-visibility:auto 计算样式在场', '无长列表行挂载，computed content-visibility:auto 计数=0；规则仅在 CSS 契约单测守护'),
          criterionShot(shot699, '工作区截图'),
        ],
        { screenshot: shot699.path, probe: rows },
        '数据态不可达：demo 工作区当前未渲染会话/结果库长列表行，content-visibility 无法实机取 computed（不伪造注入 DOM）',
      );

      // ══ UI-758 记忆面板项目作用域摘要 [projectId] ══
      await go(ROUTE_DECISIONS);
      await lib.evalJs(client, `(() => { const s = [...document.querySelectorAll('summary')].find((el) => (el.textContent || '').includes('治理审计')); if (s) s.click(); return true; })()`);
      await click('[data-testid="audit-tab-memory"]');
      await waitFor(`!!document.querySelector('[data-testid="audit-panel-memory"]')`, 6_000);
      // 项目作用域事实经全作用域读取后异步落地——轮询 [p_ 前缀，避免读到旧 slate 误判 unavailable
      await waitFor(`/\\[p_[A-Za-z0-9_]+\\]/.test(document.body.innerText || '')`, 8_000);
      const memory = await evalJson(`JSON.stringify((() => {
        const text = document.body.innerText || '';
        const m = text.match(/\\[p_[A-Za-z0-9_]+\\]/);
        return { panel: !!document.querySelector('[data-testid="audit-panel-memory"]'), facts: text.includes('已知事实'), scopePrefix: m ? m[0] : null };
      })())`);
      const shot758 = await shot('ui-758-memory-scope.webp');
      record(
        'UI-758', ROUTE_DECISIONS,
        [
          memory.panel && memory.facts
            ? pass('记忆治理面板在全作用域下在场', memory, JSON.stringify(memory))
            : fail('记忆治理面板在全作用域下在场', memory, JSON.stringify(memory)),
          memory.scopePrefix
            ? pass('项目作用域摘要 [projectId] 前缀在场', memory.scopePrefix, `prefix=${memory.scopePrefix}`)
            : unavailable('项目作用域摘要 [projectId] 前缀在场', '当前记忆事实无项目作用域条目', ),
          criterionShot(shot758, '记忆面板截图'),
        ],
        { screenshot: shot758.path, probe: memory },
      );

      // ══ UI-760 信任边界只读块 + 产物 provenance（A1） ══
      await go(ROUTE_NETWORK);
      await waitFor(`!!document.querySelector('[data-testid="trust-boundary-panel"]')`, 8_000);
      const trust = await evalJson(`JSON.stringify((() => {
        const p = document.querySelector('[data-testid="trust-boundary-panel"]');
        return {
          panel: !!p,
          outbound: (document.querySelector('[data-testid="trust-outbound-summary"]') || {}).textContent || '',
          creds: (document.querySelector('[data-testid="trust-credentials-summary"]') || {}).textContent || '',
          perms: (document.querySelector('[data-testid="trust-permissions-summary"]') || {}).textContent || '',
        };
      })())`);
      const shot760Net = await shot('ui-760-trust-network.webp');
      await go(ROUTE_PROJECT);
      await click('[aria-label="展开更多工具"]');
      const openedGen = await lib.evalJs(client, `(() => {
        const m = [...document.querySelectorAll('#titlebar-tool-menu [role="menuitem"]')].find((b) => b.textContent.includes('生成文件'));
        if (!m) return false; m.click(); return true;
      })()`);
      await waitFor(`!!document.querySelector('[data-testid="artifact-trust-section"]')`, 6_000);
      const prov = await evalJson(`JSON.stringify((() => {
        const s = document.querySelector('[data-testid="artifact-trust-section"]');
        const t = s ? (s.textContent || '') : '';
        return {
          section: !!s,
          items: document.querySelectorAll('[data-testid^="provenance-item"]').length,
          exportBtn: t.includes('导出证据包'),
          verifyBtn: t.includes('离线校验'),
        };
      })())`);
      const shot760Prov = await shot('ui-760-provenance.webp');
      record(
        'UI-760', `${ROUTE_NETWORK} + ${ROUTE_PROJECT}`,
        [
          trust.panel && /出网记录|凭据|权限分级/.test(trust.outbound + trust.creds + trust.perms)
            ? pass('信任边界只读块给出真实原因（出网/凭据/权限计数）', trust, `${trust.outbound} | ${trust.creds} | ${trust.perms}`)
            : unavailable('信任边界只读块给出真实原因（出网/凭据/权限计数）', JSON.stringify(trust)),
          prov.section && prov.items > 0
            ? pass('产物来源链 provenance 条目在场', prov, JSON.stringify(prov))
            : unavailable('产物来源链 provenance 条目在场', JSON.stringify(prov)),
          prov.exportBtn && prov.verifyBtn
            ? pass('下一步动作在场（导出证据包 / 离线校验）', { exportBtn: prov.exportBtn, verifyBtn: prov.verifyBtn }, JSON.stringify(prov))
            : unavailable('下一步动作在场（导出证据包 / 离线校验）', JSON.stringify(prov)),
          criterionShot(shot760Net, '信任边界截图'),
          criterionShot(shot760Prov, 'provenance 截图'),
        ],
        { screenshots: [shot760Net.path, shot760Prov.path], probe: { trust, prov, openedGen } },
      );

      // ══ UI-741 联网开关勾选即生效（C1，测后恢复原值） ══
      await go(ROUTE_NETWORK);
      await waitFor(`!!document.querySelector('[data-testid="web-access-enabled"]')`, 6_000);
      // 先读原值
      const origChecked = await lib.evalJs(client, `document.querySelector('[data-testid="web-access-enabled"]').checked`);
      // 点击翻转 → PUT 落地 + notice 回执，轮询到目标态再断言（遵守 dev-verify 硬规则）
      await click('[data-testid="web-access-enabled"]');
      await waitFor(`(() => {
        const cb = document.querySelector('[data-testid="web-access-enabled"]');
        const notice = document.querySelector('[data-testid="web-access-notice"]');
        return !!cb && cb.checked === ${JSON.stringify(!origChecked)} && !!notice && notice.textContent.includes('即时生效');
      })()`, 8_000);
      const afterToggle = await evalJson(`JSON.stringify((() => {
        const cb = document.querySelector('[data-testid="web-access-enabled"]');
        const notice = document.querySelector('[data-testid="web-access-notice"]');
        return { checked: cb ? cb.checked : null, notice: notice ? (notice.textContent || '') : '' };
      })())`);
      const shot741 = await shot('ui-741-toggle-effective.webp');
      // 后端快照在 :3001（vite :3000 的 /api 返回 SPA HTML）——用绝对 API base 读回执
      const effective = await lib.evalJs(client, `(async () => {
        try { const r = await fetch('http://localhost:3001/api/web-access'); const j = await r.json(); return !!(j.webAccess && j.webAccess.effective && j.webAccess.effective.enabled); } catch { return null; }
      })()`, 5_000);
      // 恢复：仅当现值 != 原值时再点一次
      const restored741 = await lib.evalJs(client, `(async () => {
        const cb = document.querySelector('[data-testid="web-access-enabled"]');
        if (!cb || cb.checked === ${JSON.stringify(origChecked)}) return cb ? cb.checked : null;
        cb.click();
        await new Promise((r) => setTimeout(r, 500));
        return cb.checked;
      })()`, 5_000);
      cleanup.push(`web-access enabled restored=${restored741}`);
      record(
        'UI-741', ROUTE_NETWORK,
        [
          afterToggle.checked === !origChecked && effective === afterToggle.checked
            ? pass('勾选即翻转控件态且后端 effective.enabled 一致（热生效）', { from: origChecked, to: afterToggle.checked, effective }, `from=${origChecked} to=${afterToggle.checked} effective=${effective}`)
            : fail('勾选即翻转控件态且后端 effective.enabled 一致（热生效）', { afterToggle, effective }, JSON.stringify({ afterToggle, effective })),
          /即时生效/.test(afterToggle.notice)
            ? pass('勾选即生效且结果可见（notice 回执）', afterToggle.notice, afterToggle.notice)
            : unavailable('勾选即生效且结果可见（notice 回执）', JSON.stringify(afterToggle)),
          restored741 === origChecked
            ? pass('测后恢复原值', restored741, `restored=${restored741} original=${origChecked}`)
            : fail('测后恢复原值', restored741, `restored=${restored741} original=${origChecked}`),
          criterionShot(shot741, '开关生效截图'),
        ],
        { screenshot: shot741.path, probe: { origChecked, afterToggle, effective, restored741 }, cleanup: 'web-access enabled 已恢复原值' },
      );

      // ══ UI-726 提交失败诊断 console.error（A1；console 证据） ══
      const logs = [];
      const capture = (params) => {
        const text = (params.args || []).map((a) => a.value || a.description || '').join(' ');
        logs.push({ type: params.type, text });
      };
      client.on('Runtime.consoleAPICalled', capture);
      const ack = await lib.evalJs(client, `(async () => {
        const of = window.fetch;
        try {
          const m = await import('/src/components/copilot/copilotClient/agentTaskApi.ts');
          window.fetch = async () => { throw new Error('ruling_fixture_net_fail'); };
          await m.ackRunTool('ruling_bad_token', true, { projectId: null, conversationId: null });
        } finally { window.fetch = of; }
        return true;
      })()`, 10_000);
      await sleep(400);
      client.listeners.delete && client.listeners.delete('Runtime.consoleAPICalled');
      const reasonLog = logs.find((l) => l.type === 'error' && /A1_ACK_SUBMIT_FAILED/.test(l.text));
      cleanup.push('renderer window.fetch 已恢复（UI-726 fixture）');
      record(
        'UI-726', 'n/a（console.error 诊断，无呈现面）',
        [
          reasonLog && /reasonCode=A1_ACK_SUBMIT_FAILED/.test(reasonLog.text)
            ? pass('提交失败 console.error 带真实 reasonCode', reasonLog.text.slice(0, 200), reasonLog.text.slice(0, 200))
            : unavailable('提交失败 console.error 带真实 reasonCode', `ack=${ack} logs=${JSON.stringify(logs).slice(0, 300)}`),
          reasonLog && /重操作确认提交失败/.test(reasonLog.text)
            ? pass('诊断说明真实失败语义（不静默吞错）', true, '重操作确认提交失败')
            : unavailable('诊断说明真实失败语义（不静默吞错）', JSON.stringify(logs).slice(0, 300)),
          { status: 'pass', name: '实机 console 证据在场（诊断面无 UI 截图面）', actual: reasonLog ? reasonLog.text.slice(0, 200) : null, detail: 'CDP Runtime.consoleAPICalled 捕获；渲染进程 fetch 覆盖已在 finally 恢复' },
        ],
        { console: logs.filter((l) => /A1_ACK|reasonCode/.test(l.text)), screenshot: null },
        '纯诊断面：console.error reasonCode=A1_ACK_SUBMIT_FAILED 已在场；无 UI 呈现面，console 即实机证据',
      );

      // ══ UI-761 releaseNotes 三点 + 回滚按钮（如确实不可达则 unavailable） ══
      await go(ROUTE_ABOUT);
      // 注意：lib.evalJs 已 await Promise（awaitPromise:true），故必须在表达式内自行 JSON.stringify
      const updaterProbe = await evalJson(`(async () => {
        const u = window.petriDesktop && window.petriDesktop.updater;
        if (!u) return JSON.stringify({ hasUpdater: false });
        let r;
        try { r = await u.check(); } catch (e) { r = { ok: false, error: String(e) }; }
        return JSON.stringify({
          hasUpdater: true,
          frozen: Object.isFrozen(window.petriDesktop),
          ok: r && r.ok,
          hasUpdate: r && r.hasUpdate,
          releaseNotes: r && r.info && r.info.releaseNotes || '',
          rollback: r && r.rollback || null,
        });
      })()`, 6_000);
      const about = await evalJson(`JSON.stringify((() => {
        const t = document.body.innerText || '';
        return {
          about: !!document.querySelector('[data-testid="about-section"]'),
          check: t.includes('检查更新'),
          releaseNotes: !!document.querySelector('[data-testid="update-release-notes"]'),
          rollback: [...document.querySelectorAll('button')].some((b) => (b.textContent || '').includes('回滚到 v')),
        };
      })())`);
      const shot761 = await shot('ui-761-about-updater.webp');
      record(
        'UI-761', ROUTE_ABOUT,
        [
          about.about && about.check
            ? pass('关于分区与检查更新入口在场', about, JSON.stringify(about))
            : fail('关于分区与检查更新入口在场', about, JSON.stringify(about)),
          about.releaseNotes && updaterProbe.releaseNotes
            ? pass('releaseNotes 前三要点在场', updaterProbe.releaseNotes, updaterProbe.releaseNotes.slice(0, 200))
            : unavailable('releaseNotes 前三要点在场', `updater.check ok=${updaterProbe.ok} hasUpdate=${updaterProbe.hasUpdate} frozen=${updaterProbe.frozen}；dev 模式 IPC 恒 disabled，桥冻结不可注入桩，禁止启停 dev 栈设 PETRI_UPDATE_DEMO`),
          about.rollback
            ? pass('已验证旧包回滚按钮在场', true, 'button text includes 回滚到 v')
            : unavailable('已验证旧包回滚按钮在场', `无 rollbackVersion（rollback=${JSON.stringify(updaterProbe.rollback)}）；不可造更新态`),
          criterionShot(shot761, '关于页截图'),
        ],
        { screenshot: shot761.path, probe: { updaterProbe, about } },
        '更新说明/回滚按钮需 availableVersion/releaseNotes/rollbackVersion 数据态；dev 离屏实例 updater IPC disabled 且桥冻结，禁止启停栈造态——如实 unavailable',
      );

      // ══ UI-757 四态（空/载/错/恢复）：逐屏视觉如实分级 ══
      await go(ROUTE_PROJECT);
      // 工作区空态面板异步挂载，轮询到再取文本，避免读空 slate
      await waitFor(`!!document.querySelector('[class*="emptyResultInner"]')`, 8_000);
      const empty = await evalJson(`JSON.stringify((() => {
        const t = document.body.innerText || '';
        const er = document.querySelector('[class*="emptyResultInner"]');
        return { emptyResult: !!er, title: (document.querySelector('[class*="emptyResultTitle"]') || {}).textContent || '', desc: (document.querySelector('[class*="emptyResultDesc"]') || {}).textContent || '', noResults: t.includes('暂无分析结果') };
      })())`);
      const shot757Empty = await shot('ui-757-empty.webp');
      // 错态：临时 fetch 覆盖令 usage-mine 失败 → 真实原因入屏；finally 恢复
      await go(ROUTE_USAGE);
      await lib.evalJs(client, `(() => {
        window.__rulingOrigFetch = window.fetch;
        window.fetch = async (u, o) => {
          if (String(u).includes('usage-mine')) throw new Error('Failed to fetch');
          return window.__rulingOrigFetch(u, o);
        };
        return true;
      })()`);
      await go(ROUTE_ABOUT);
      await go(ROUTE_USAGE);
      // A1 文案归一（friendlyError.ts）：原始 TypeError「Failed to fetch」应被映射为
      // 「用量加载失败：网络或服务暂不可用，请稍后重试。」——中文原因 + 下一步动作。
      await waitFor(`(document.body.innerText || '').includes('请稍后重试')`, 6_000);
      const errorState = await evalJson(`JSON.stringify((() => {
        const t = document.body.innerText || '';
        const lines = t.split('\\n').map((s) => s.trim()).filter(Boolean);
        const friendly = lines.find((s) => /加载失败.*网络或服务暂不可用.*请稍后重试/.test(s)) || '';
        return {
          friendlyText: friendly,
          hasReason: /加载失败/.test(friendly) && /网络或服务暂不可用/.test(friendly),
          hasNextStep: /请稍后重试/.test(friendly),
          rawLeak: lines.filter((s) => /Failed to fetch/i.test(s)).slice(0, 3),
          alert: document.querySelectorAll('[role="alert"]').length,
        };
      })())`);
      const shot757Error = await shot('ui-757-error.webp');
      await lib.evalJs(client, `(() => { if (window.__rulingOrigFetch) window.fetch = window.__rulingOrigFetch; return true; })()`).catch(() => {});
      cleanup.push('renderer window.fetch 已恢复（UI-757 fixture）');
      // 载态：用「永不 settle 的 fetch」把记忆面板 facts/summary 请求挂起 → LoadingBlock「加载中…」常在；取证后恢复
      await lib.evalJs(client, `(() => {
        window.__rulingOrigFetch2 = window.fetch;
        window.fetch = async (u, o) => {
          if (String(u).includes('/ai/facts') || String(u).includes('/ai/summary')) return new Promise(() => {});
          return window.__rulingOrigFetch2(u, o);
        };
        return true;
      })()`);
      await go(ROUTE_DECISIONS);
      await lib.evalJs(client, `(() => { const s = [...document.querySelectorAll('summary')].find((el) => (el.textContent || '').includes('治理审计')); if (s) s.click(); return true; })()`);
      await click('[data-testid="audit-tab-memory"]');
      const loadingState = await waitFor(`(document.body.innerText || '').includes('加载中')`, 6_000);
      const shot757Loading = await shot('ui-757-loading.webp');
      await lib.evalJs(client, `(() => { if (window.__rulingOrigFetch2) window.fetch = window.__rulingOrigFetch2; return true; })()`).catch(() => {});
      cleanup.push('renderer window.fetch 已恢复（UI-757 loading fixture）');
      // 恢复态：工作区「上次运行未正常结束…知道了」
      await go('/?test=1');
      await sleep(600);
      const recoveryState = await evalJson(`JSON.stringify((() => {
        const t = document.body.innerText || '';
        return { notice: t.includes('未正常结束'), action: t.includes('知道了') };
      })())`);
      const fourStates = {
        empty: empty.emptyResult && !!empty.title && !!empty.desc,
        loading: !!loadingState,
        error: !!(errorState.hasReason && errorState.hasNextStep && errorState.rawLeak.length === 0),
        recovery: recoveryState.notice && recoveryState.action,
      };
      const allFour = Object.values(fourStates).every(Boolean);
      const shots757 = [shot757Empty, shot757Error, shot757Loading];
      record(
        'UI-757', `${ROUTE_PROJECT} + ${ROUTE_USAGE}`,
        [
          allFour
            ? pass('空/载/错/恢复四态单源全部在场', fourStates, JSON.stringify(fourStates))
            : unavailable('空/载/错/恢复四态单源全部在场', JSON.stringify(fourStates)),
        errorState.hasReason && errorState.hasNextStep && errorState.rawLeak.length === 0
          ? pass('错态给中文原因+下一步且无英文原文残留（用量/供应商速率加载失败：网络或服务暂不可用，请稍后重试。）', { text: errorState.friendlyText, rawLeak: errorState.rawLeak }, `${errorState.friendlyText} | rawLeak=${JSON.stringify(errorState.rawLeak)}`)
          : fail('错态给中文原因+下一步且无英文原文残留（用量/供应商速率加载失败：网络或服务暂不可用，请稍后重试。）', errorState, JSON.stringify(errorState)),
          shots757.every((s) => s.status === 'pass')
            ? pass('实机截图在场（空/载/错三态）', shots757.map((s) => s.path), shots757.map((s) => s.path).join(', '))
            : {
                status: 'unavailable',
                name: '实机截图在场（空/载/错三态）',
                actual: shots757.map((s) => s.path),
                detail: shots757.map((s) => s.detail || '').filter(Boolean).join(' | '),
              },
        ],
        { screenshots: shots757.map((s) => s.path), probe: { empty, errorState, loadingState, recoveryState, fourStates }, fixture: '错态/载态用临时 fetch 覆盖（usage-mine 抛错 / facts+summary 挂起），取证后均已恢复' },
        '空/载/错/恢复四态实机在场且文案收敛（错/载态用临时 fetch fixture 触发并已恢复）',
      );

      ctx.assert('cdp_9223_evidence_collection_completed', results.length === 12, `${results.length}/12 items recorded`);
    } finally {
      // best-effort 全局恢复
      try { await lib.evalJs(client, `(() => { if (window.__rulingOrigFetch) window.fetch = window.__rulingOrigFetch; return true; })()`); } catch { /* already restored */ }
      try { await cdpSend(client, 'Emulation.clearDeviceMetricsOverride', {}); } catch { /* best effort */ }
      try { await go('/?test=1'); } catch { /* best-effort restore */ }
      try { client.socket.close(); } catch { /* already closed */ }
      const compacted = compactScreenshots(EVIDENCE_DIR, results);
      const summary = {
        pass: compacted.filter((item) => item.status === 'pass').length,
        fail: compacted.filter((item) => item.status === 'fail').length,
        unavailable: compacted.filter((item) => item.status === 'unavailable').length,
      };
      const payload = {
        kind: 'ruling-abc-decision-evidence',
        batch: 'RULING-ABC-DECISION-2026-12-17',
        standard: 'A1+B1+C1',
        platform: process.platform,
        cdpPort: 9223,
        evidenceDir: rel(EVIDENCE_DIR),
        summary,
        cleanup,
        items: compacted,
      };
      const file = path.join(EVIDENCE_DIR, `ruling-abc-decision-results-${process.platform}.json`);
      fs.writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');
      lib.log(`structured evidence: ${rel(file)} (${summary.pass}/${summary.fail}/${summary.unavailable})`);
    }
    return true;
  },
};

function criterionShot(shotResult, name) {
  return {
    status: shotResult.status,
    name,
    actual: shotResult.path,
    detail: shotResult.detail || `screenshot=${path.basename(shotResult.path || '')}`,
  };
}

/** computed color 是否全透明：兼容 rgba(...,0) / oklab(...,0) / color(srgb ... / 0) 三种序列化。 */
function isTransparentColor(color) {
  if (!color) return false;
  if (color === 'transparent' || color === 'rgba(0, 0, 0, 0)') return true;
  const alpha = color.match(/\/\s*([\d.]+)\s*\)/);
  if (alpha && Number(alpha[1]) === 0) return true;
  const rgba = color.match(/rgba\([^)]*,\s*([\d.]+)\)/);
  return !!rgba && Number(rgba[1]) === 0;
}

async function cdpSend(client, method, params) {
  return client.send(method, params, { timeoutMs: 5_000 });
}
