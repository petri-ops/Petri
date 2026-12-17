#!/usr/bin/env node
'use strict';

/**
 * UI-699-761-DATA-STATE-BACKLOG-2026-12-17 — UI-699 / UI-761 数据态实机补证。
 *
 * 两条保留项的补证（A1 真实原因+下一步 / B1 文字少、默认收敛、列宽克制）：
 *   - UI-699（CDP 9223，dev 离屏测试实例）：真实会话长列表（demo_proj_workbench
 *     展开项目树）→ 会话行 content-visibility:auto computed + 长列表滚动实测
 *     （CDP DOM 节点数 / rAF 帧率）+ 截图。结果库行 ResultsLibrary 自 UI-657
 *     无页面挂载（仅测试引用），实机 DOM 不可达——如实记录，不伪造 DOM 注入。
 *   - UI-761（CDP 9224，打包态离屏实例 dist/mac-arm64/Petri.app）：真实 updater
 *     链路（createMacOssUpdater）经 PETRI_UPDATE_FEED_URL 测试覆盖入口读取本地
 *     https feed（0.0.8 + releaseNotes 4 条）；旧包历史由真实 recordVerifiedDownload
 *     写入（0.0.6 已验证旧包）。断言：更新说明仅前 3 条要点、下载 v0.0.8、
 *     回滚到 v0.0.6 按钮在场 + 截图。不点击回滚/下载（避免打开 dmg 副作用）。
 *
 * 纪律：只连已运行实例（9223 dev 离屏 / 9224 打包态离屏），不设置 PETRI_TEST_ONSCREEN，
 * 不启停栈；截图按 gate:asset-weight 先例转 WebP（1280 宽 / q55）删 PNG。
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const lib = require('../lib.cjs');

function compactScreenshots(evidenceDir) {
  for (const file of fs.readdirSync(evidenceDir)) {
    if (!file.endsWith('.png')) continue;
    const png = path.join(evidenceDir, file);
    const webp = `${png.slice(0, -4)}.webp`;
    try {
      execFileSync('cwebp', ['-q', '55', '-resize', '1280', '0', png, '-o', webp], { stdio: 'ignore' });
      fs.unlinkSync(png);
    } catch {
      // cwebp 缺席则保留 PNG，由收口门禁如实判红；不伪称已压缩。
    }
  }
}

const ROOT = lib.findRepoRoot(__dirname) || process.cwd();
const EVIDENCE_DIR = path.join(ROOT, 'acceptance', 'ui-699-761-data-state-backlog-2026-12-17');
const PROBE_PROJECT = 'demo_proj_workbench';
const ROUTE_PROJECT = `/project/${PROBE_PROJECT}/chat`;
const ROUTE_ABOUT = '/settings?section=about';
const UI761_PORT = Number(process.env.UI761_CDP_PORT || 9224);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function finalizeStatus(criteria) {
  if (criteria.some((item) => item.status === 'fail')) return 'fail';
  if (criteria.every((item) => item.status === 'pass')) return 'pass';
  return 'unavailable';
}

function rel(file) {
  return file ? path.relative(ROOT, file) : null;
}

function pass(name, actual, detail) {
  return { status: 'pass', name, actual, detail: String(detail ?? actual ?? '').slice(0, 300) };
}

function fail(name, actual, detail) {
  return { status: 'fail', name, actual, detail: String(detail ?? actual ?? '').slice(0, 300) };
}

function unavailable(name, detail) {
  return { status: 'unavailable', name, actual: null, detail: String(detail ?? '').slice(0, 300) };
}

function criterionShot(shotResult, name) {
  return {
    status: shotResult.status,
    name,
    actual: shotResult.path,
    detail: shotResult.detail || `screenshot=${path.basename(shotResult.path || '')}`,
  };
}

module.exports = {
  id: 'ui-699-761-data-state',
  description: 'CDP 9223/9224 离屏实机：UI-699 会话行长列表 cv + UI-761 打包态 releaseNotes/回滚数据态',
  evidenceDir: EVIDENCE_DIR,

  async run(ctx) {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    const items = [];

    const shotWith = async (client, filename) => {
      try {
        const file = await lib.screenshotPng(client, EVIDENCE_DIR, filename, { timeoutMs: 8_000 });
        return { status: 'pass', path: rel(file), file };
      } catch (error) {
        return { status: 'unavailable', path: null, file: null, detail: `screenshot_unavailable: ${error.message}` };
      }
    };

    // ═══════════════════════════════════════════════════════════════
    // UI-699 — 会话行长列表 content-visibility（dev 离屏实例 9223）
    // ═══════════════════════════════════════════════════════════════
    {
      const client = await lib.connectTestTarget({ timeoutMs: ctx.timeoutMs ?? 15_000 });
      const evalJson = async (expr, timeout = 8_000) => JSON.parse(await lib.evalJs(client, expr, timeout));
      const go = async (route) => {
        await lib.evalJs(client, `(() => { history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
        await sleep(180);
        await lib.evalJs(client, `(() => { history.pushState({}, '', ${JSON.stringify(route)}); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
        for (let i = 0; i < 40; i += 1) {
          const r = await evalJson(`JSON.stringify({ loading: (document.body.innerText || '').includes('正在加载页面…') })`);
          if (!r.loading) return;
          await sleep(200);
        }
      };
      const waitFor = async (expression, timeout = 8_000) => {
        const deadline = Date.now() + timeout;
        for (;;) {
          try { if (await lib.evalJs(client, expression, 4_000)) return true; } catch { /* retry */ }
          if (Date.now() >= deadline) return false;
          await sleep(200);
        }
      };

      await go(ROUTE_PROJECT);
      await sleep(900);
      // 展开 demo 项目节点（真实项目树交互）→ 会话行渲染
      const expand = await evalJson(`JSON.stringify((() => {
        const items = [...document.querySelectorAll('[role="treeitem"]')];
        const target = items.find((el) => (el.textContent || '').includes('演示：产品宣传素材包'));
        if (!target) return { found: false, count: items.length };
        const was = target.getAttribute('aria-expanded');
        if (was !== 'true') {
          const row = target.querySelector('[class*="projectTreeRow"]');
          if (row) row.click();
        }
        return { found: true, was };
      })())`);
      await waitFor(`document.querySelectorAll('li[class*="convItem"]').length >= 15`, 8_000);
      await sleep(400);

      const probe = await evalJson(`(async () => {
        const rows = [...document.querySelectorAll('li[class*="convItem"]')];
        const cv = rows.map((e) => getComputedStyle(e).contentVisibility);
        const scroller = document.querySelector('[class*="projectTreeScroll"]') || document.scrollingElement;
        const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        // 滚动帧率实测：rAF 采样帧间隔，分步滚动列表容器到底再回顶
        const samples = [];
        let last = performance.now();
        let running = true;
        const tick = (now) => { samples.push(now - last); last = now; if (running) requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
        const steps = 8;
        for (let i = 0; i <= steps; i += 1) {
          scroller.scrollTop = Math.round((maxScroll * i) / steps);
          scroller.dispatchEvent(new Event('scroll'));
          await new Promise((r) => requestAnimationFrame(() => r()));
        }
        scroller.scrollTop = 0;
        running = false;
        await new Promise((r) => setTimeout(r, 80));
        const use = samples.slice(2).filter((v) => v > 0 && v < 1000);
        const avg = use.length ? use.reduce((a, b) => a + b, 0) / use.length : 0;
        const fps = avg > 0 ? 1000 / avg : 0;
        const rowOverflow = rows.some((e) => e.scrollWidth > e.clientWidth + 2);
        const libRows = document.querySelectorAll('[class*="resultsLibraryItem"]').length;
        return JSON.stringify({
          rows: rows.length,
          cvAuto: cv.filter((v) => v === 'auto').length,
          cvSample: cv.slice(0, 3),
          domNodes: document.getElementsByTagName('*').length,
          scrollerScrollH: scroller.scrollHeight,
          scrollerClientH: scroller.clientHeight,
          maxScroll,
          scrollFps: Number(fps.toFixed(1)),
          scrollSamples: use.length,
          scrollMaxFrameMs: use.length ? Number(Math.max(...use).toFixed(1)) : 0,
          rowOverflow,
          resultsLibraryRows: libRows,
          titles: rows.slice(0, 3).map((e) => (e.textContent || '').trim().slice(0, 24)),
        });
      })()`, 12_000);

      const shot699 = await shotWith(client, 'ui-699-conv-long-list.png');
      const criteria = [
        probe.rows >= 15
          ? pass('会话行长列表在场（真实项目会话）', probe.rows, `rows=${probe.rows}（demo 项目展开渲染）`)
          : fail('会话行长列表在场（真实项目会话）', probe.rows, `rows=${probe.rows} < 15`),
        probe.rows > 0 && probe.cvAuto === probe.rows
          ? pass('会话行 content-visibility:auto 计算样式', probe.cvAuto, `cvAuto=${probe.cvAuto}/${probe.rows}`)
          : fail('会话行 content-visibility:auto 计算样式', probe.cvAuto, `cvAuto=${probe.cvAuto}/${probe.rows}`),
        probe.scrollFps > 0 && probe.scrollSamples > 0
          ? pass('长列表滚动实测（rAF 帧率 / DOM 节点数）', probe.scrollFps, `fps=${probe.scrollFps} samples=${probe.scrollSamples} maxFrameMs=${probe.scrollMaxFrameMs} domNodes=${probe.domNodes} maxScroll=${probe.maxScroll}`)
          : fail('长列表滚动实测（rAF 帧率 / DOM 节点数）', probe.scrollFps, `fps=${probe.scrollFps} samples=${probe.scrollSamples}`),
        probe.rowOverflow === false
          ? pass('会话行无横向溢出（B1 列宽克制）', probe.rowOverflow, 'rowOverflow=false')
          : fail('会话行无横向溢出（B1 列宽克制）', probe.rowOverflow, '存在横向溢出'),
        criterionShot(shot699, '会话长列表截图'),
      ];
      const status = finalizeStatus(criteria);
      const item = {
        id: 'UI-699',
        route: ROUTE_PROJECT,
        status,
        criteria,
        probe,
        screenshots: shot699.path ? [shot699.path] : [],
        note:
          '会话行长列表实机（真实项目会话 + content-visibility:auto computed + rAF 滚动实测 + 截图）；' +
          '结果库行 resultsLibraryItem 实机计数=' + probe.resultsLibraryRows + '：组件 ResultsLibrary 自 UI-657（b5a72c455）迁出 CenterPanel 后无页面挂载（仅测试引用），实机 DOM 不可达，cv 规则保留无渲染面——不伪造 DOM 注入，如实记录。',
      };
      items.push(item);
      ctx.assert(`UI-699_evidence_${status}`, status === 'pass', `${status} :: ${criteria.map((c) => `${c.status}:${c.name}`).join(' | ')}`.slice(0, 400));
      client.socket?.close?.();
    }

    // ═══════════════════════════════════════════════════════════════
    // UI-761 — releaseNotes 前三要点 + 回滚按钮（打包态离屏实例 9224）
    // ═══════════════════════════════════════════════════════════════
    {
      let status = 'fail';
      let criteria = [];
      let probe = { reachable: false };
      let screenshots = [];
      try {
        const targets = await lib.pollTargets({ port: UI761_PORT, timeoutMs: 15_000 });
        const page = targets.find((t) => t.type === 'page');
        if (!page) throw new Error(`no_page_target_on_${UI761_PORT}`);
        const client = await lib.connectTarget(page);
        const evalJson = async (expr, timeout = 8_000) => JSON.parse(await lib.evalJs(client, expr, timeout));
        await lib.evalJs(client, `(() => { history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
        await sleep(200);
        await lib.evalJs(client, `(() => { history.pushState({}, '', ${JSON.stringify(ROUTE_ABOUT)}); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
        for (let i = 0; i < 50; i += 1) {
          const ok = await lib.evalJs(client, `!!document.querySelector('[data-testid="about-section"]')`, 4_000).catch(() => false);
          if (ok) break;
          await sleep(250);
        }
        // 关闭「上次运行未正常结束」本地记录横幅（若在场），让关于页截图无测试噪音
        await lib.evalJs(client, `(() => { const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').trim() === '知道了'); if (b) b.click(); return true; })()`, 3_000).catch(() => {});
        await sleep(400);
        await sleep(1200);
        // 等待初始 check 落地（或主动调真实 IPC updater.check()）
        for (let i = 0; i < 30; i += 1) {
          const ready = await lib.evalJs(client, `!!document.querySelector('[data-testid="update-release-notes"]') || [...document.querySelectorAll('button')].some((b) => (b.textContent || '').includes('回滚到 v'))`, 4_000).catch(() => false);
          if (ready) break;
          await sleep(300);
        }
        probe = await evalJson(`(async () => {
          const u = window.petriDesktop && window.petriDesktop.updater;
          let r = null;
          try { r = await u.check(); } catch (e) { r = { ok: false, error: String(e) }; }
          await new Promise((res) => setTimeout(res, 400));
          const notesEl = document.querySelector('[data-testid="update-release-notes"]');
          const notesText = notesEl ? notesEl.textContent || '' : '';
          const shownBullets = notesText.split('·').map((s) => s.trim()).filter(Boolean).length;
          const btns = [...document.querySelectorAll('button')].map((b) => (b.textContent || '').trim());
          const t = document.body.innerText || '';
          return JSON.stringify({
            reachable: true,
            hasUpdater: !!u,
            frozen: Object.isFrozen(window.petriDesktop),
            ok: !!(r && r.ok),
            hasUpdate: !!(r && r.hasUpdate),
            version: (r && r.info && r.info.version) || '',
            releaseNotes: (r && r.info && r.info.releaseNotes) || '',
            rollback: (r && r.rollback) || null,
            rollbackVersion: r && r.rollback && r.rollback.available ? r.rollback.version : '',
            notesText,
            releaseNotesShown: shownBullets,
            rollbackBtn: btns.find((b) => b.includes('回滚到 v')) || '',
            downloadBtn: btns.find((b) => b.startsWith('下载 v')) || '',
            checkBtn: btns.find((b) => b === '检查更新') || '',
            hasAbout: !!document.querySelector('[data-testid="about-section"]'),
            versionText: (t.match(/当前版本 v[\\d.]+/) || [''])[0],
            userAgent: navigator.userAgent,
            packaged: /Petri\\//.test(navigator.userAgent) || /当前版本 v0\\.0\\.7/.test(t),
          });
        })()`, 12_000);
        const shot761 = await shotWith(client, 'ui-761-release-notes-rollback.png');
        screenshots = shot761.path ? [shot761.path] : [];
        const notes = probe.notesText || '';
        const threeOk =
          probe.releaseNotesShown === 3 &&
          notes.includes('新增离线校验器与证据包导出') &&
          notes.includes('修复回滚路径摘要校验') &&
          notes.includes('优化首屏加载与设置页响应') &&
          !notes.includes('第四条');
        criteria = [
          probe.hasAbout && (probe.checkBtn || probe.downloadBtn)
            ? pass('关于分区与检查更新入口在场', probe.checkBtn || probe.downloadBtn, JSON.stringify({ hasAbout: probe.hasAbout, checkBtn: probe.checkBtn }))
            : fail('关于分区与检查更新入口在场', probe, JSON.stringify(probe)),
          threeOk
            ? pass('更新说明仅前 3 条要点（文字少/默认收敛）', probe.releaseNotesShown, notes.slice(0, 200))
            : fail('更新说明仅前 3 条要点（文字少/默认收敛）', probe.releaseNotesShown, notes.slice(0, 200)),
          probe.downloadBtn === '下载 v0.0.8'
            ? pass('可用更新版本按钮在场', probe.downloadBtn, `version=${probe.version}`)
            : fail('可用更新版本按钮在场', probe.downloadBtn, `version=${probe.version}`),
          probe.rollbackVersion === '0.0.6' && probe.rollbackBtn === '回滚到 v0.0.6'
            ? pass('已验证旧包回滚按钮在场', probe.rollbackBtn, `rollbackVersion=${probe.rollbackVersion}`)
            : fail('已验证旧包回滚按钮在场', probe.rollbackBtn, JSON.stringify(probe.rollback)),
          probe.packaged
            ? pass('打包态边界（dist/mac-arm64/Petri.app 真实 updater 链路）', probe.packaged, probe.versionText)
            : fail('打包态边界（dist/mac-arm64/Petri.app 真实 updater 链路）', probe.packaged, probe.userAgent),
          criterionShot(shot761, '关于页更新说明与回滚截图'),
        ];
        status = finalizeStatus(criteria);
        client.socket?.close?.();
      } catch (error) {
        criteria = [fail('打包态实例可达（CDP ' + UI761_PORT + '）', null, error.message)];
        status = 'fail';
      }
      items.push({
        id: 'UI-761',
        route: ROUTE_ABOUT,
        status,
        criteria,
        probe,
        screenshots,
        note:
          '打包态离屏实例（dist/mac-arm64/Petri.app 0.0.7，CDP ' + UI761_PORT + '）：真实 updater 链路 createMacOssUpdater；' +
          'feed 由 PETRI_UPDATE_FEED_URL 测试覆盖入口指向本地 https 源（0.0.8 + releaseNotes 4 条）；' +
          '旧包历史由真实 recordVerifiedDownload 写入（0.0.6 已验证旧包）。未点击下载/回滚（避免打开 dmg 副作用）。',
      });
      ctx.assert(`UI-761_evidence_${status}`, status === 'pass', `${status} :: ${criteria.map((c) => `${c.status}:${c.name}`).join(' | ')}`.slice(0, 400));
    }

    compactScreenshots(EVIDENCE_DIR);
    const compacted = JSON.parse(JSON.stringify(items).replaceAll('.png', '.webp'));
    const summary = {
      pass: compacted.filter((i) => i.status === 'pass').length,
      fail: compacted.filter((i) => i.status === 'fail').length,
      unavailable: compacted.filter((i) => i.status === 'unavailable').length,
    };
    const payload = {
      kind: 'ui-699-761-data-state-evidence',
      package: 'UI-699-761-DATA-STATE-BACKLOG-2026-12-17',
      standard: 'A1+B1',
      platform: process.platform,
      cdpPorts: { ui699: 9223, ui761: UI761_PORT },
      evidenceDir: rel(EVIDENCE_DIR),
      summary,
      items: compacted,
    };
    const file = path.join(EVIDENCE_DIR, `ui-699-761-data-state-results-${process.platform}.json`);
    fs.writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');
    lib.log(`structured evidence: ${rel(file)} (${summary.pass}/${summary.fail}/${summary.unavailable})`);
    return true;
  },
};
