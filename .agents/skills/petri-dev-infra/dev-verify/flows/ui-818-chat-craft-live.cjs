#!/usr/bin/env node
'use strict';

/**
 * UI-818 — Phase 3.5 文件引用芯片与类型图标 + 中栏对话正文精修实机验收（离屏 CDP 9223）。
 * 目标项目：/project/p_mwo92wsv_x90e（包含真实 .md/.js/.mjs/.excalidraw/.html 文件引用）。
 * 采集 4 张截图至 acceptance/ui-818-chat-craft-2026-12-26/（亮/暗全屏 + 亮/暗近景特写）。
 */
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../lib.cjs');

const ROOT = lib.findRepoRoot(__dirname) || process.cwd();
const EVIDENCE_DIR = path.join(ROOT, 'acceptance', 'ui-818-chat-craft-2026-12-26');
const TARGET_ROUTE = '/project/p_mwo92wsv_x90e';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rel = (file) => (file ? path.relative(ROOT, file) : null);

async function captureClipPng(client, filename, clip) {
  const res = await client.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    clip: {
      x: Math.max(0, Math.floor(clip.x)),
      y: Math.max(0, Math.floor(clip.y)),
      width: Math.max(64, Math.ceil(clip.width)),
      height: Math.max(64, Math.ceil(clip.height)),
      scale: 1,
    },
  });
  const file = path.join(EVIDENCE_DIR, filename);
  fs.writeFileSync(file, Buffer.from(res.data, 'base64'));
  return file;
}

module.exports = {
  id: 'ui-818-chat-craft-live',
  description: 'CDP 9223 离屏实机验收 UI-818 Phase 3.5 文件引用类型图标芯片与对话正文精修',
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
      await sleep(300);
    };
    const shots = [];
    const criteria = [];
    const check = (name, pass, detail) => {
      criteria.push({ name, status: pass ? 'pass' : 'fail', detail: String(detail).slice(0, 400) });
      ctx.assert(name, pass, String(detail).slice(0, 400));
    };

    try {
      await lib.evalJs(client, `(() => {
        window.__ui818Errors = [];
        window.addEventListener('error', (e) => window.__ui818Errors.push(String(e.message || e)));
        window.addEventListener('unhandledrejection', (e) => window.__ui818Errors.push(String(e.reason || e)));
        const b = document.querySelector('[data-testid="crash-notice-dismiss"]');
        if (b) b.click();
        return true;
      })()`, 5_000);

      const initialTheme = await lib.evalJs(client, `document.documentElement.getAttribute('data-theme') || 'light'`, 4_000);

      // 导航至含真实多类型文件引用的工作区
      await lib.evalJs(client, `(() => {
        history.pushState({}, '', ${JSON.stringify(TARGET_ROUTE)});
        window.dispatchEvent(new PopStateEvent('popstate'));
        return true;
      })()`, 5_000);

      for (let i = 0; i < 60; i += 1) {
        const st = await evalJson(`JSON.stringify({
          loading: (document.body.innerText || '').includes('正在加载页面…'),
          refs: document.querySelectorAll('.cp-md a.cp-file-ref').length,
        })`, 4_000);
        if (!st.loading && st.refs >= 5) break;
        await sleep(250);
      }
      await sleep(500);

      // 滚动到含 .md/.excalidraw/.html/.js 多类型芯片最丰富的消息
      const focusClip = await evalJson(`JSON.stringify((() => {
        const links = Array.from(document.querySelectorAll('.cp-md a.cp-file-ref'));
        const byMsg = new Map();
        for (const a of links) {
          const msg = a.closest('.sc-msg-body') || a.closest('.cp-md') || a.parentElement;
          if (!msg) continue;
          const entry = byMsg.get(msg) || { msg, exts: new Set(), count: 0 };
          entry.count += 1;
          const m = (a.getAttribute('href') || '').split('#')[0].match(/\\.([a-z0-9]+)$/i);
          if (m) entry.exts.add(m[1].toLowerCase());
          byMsg.set(msg, entry);
        }
        let best = null;
        for (const item of byMsg.values()) {
          const score = item.exts.size * 10 + (item.exts.has('md') ? 5 : 0) + (item.exts.has('excalidraw') ? 5 : 0) + item.count;
          if (!best || score > best.score) best = { ...item, score };
        }
        if (best) {
          const target = Array.from(best.msg.querySelectorAll('a.cp-file-ref')).find((el) => /\\.(excalidraw|md|html)$/i.test((el.getAttribute('href') || '').split('#')[0])) || best.msg;
          target.scrollIntoView({ block: 'center', behavior: 'instant' });
          const r = best.msg.getBoundingClientRect();
          const pad = 20;
          return {
            found: true,
            dpr: window.devicePixelRatio || 1,
            exts: Array.from(best.exts),
            count: best.count,
            x: Math.max(0, r.left - pad),
            y: Math.max(0, r.top - pad),
            width: Math.min(window.innerWidth - Math.max(0, r.left - pad), r.width + pad * 2),
            height: Math.min(Math.max(200, r.height + pad * 2), Math.min(540, window.innerHeight - Math.max(0, r.top - pad))),
          };
        }
        return { found: false, dpr: 1, exts: [], count: 0, x: 0, y: 0, width: 600, height: 320 };
      })())`);
      await sleep(300);

      // 校验芯片样式、SVG mask 图标差异与防溢出
      const audit = await evalJson(`JSON.stringify((() => {
        const links = Array.from(document.querySelectorAll('.cp-md a.cp-file-ref'));
        const samples = links.map((a) => {
          const href = (a.getAttribute('href') || '').split('#')[0];
          const ext = (href.match(/\\.([a-z0-9]+)$/i)?.[1] || (href.endsWith('/') ? 'dir' : 'other')).toLowerCase();
          const cs = getComputedStyle(a);
          const bf = getComputedStyle(a, '::before');
          const mask = bf.maskImage && bf.maskImage !== 'none' ? bf.maskImage : (bf.webkitMaskImage || 'none');
          const rect = a.getBoundingClientRect();
          const bodyRect = a.closest('.sc-msg-body')?.getBoundingClientRect();
          return {
            text: (a.textContent || '').trim().slice(0, 48),
            ext,
            display: cs.display,
            borderRadius: cs.borderRadius,
            paddingLeft: cs.paddingLeft,
            hasMask: mask !== 'none' && mask.includes('data:image/svg+xml'),
            maskKey: mask.slice(0, 260),
            bgColor: bf.backgroundColor,
            overflowRight: bodyRect ? Math.round((rect.right - bodyRect.right) * 10) / 10 : 0,
          };
        });
        const firstByExt = {};
        for (const s of samples) {
          if (!firstByExt[s.ext]) firstByExt[s.ext] = s.maskKey;
        }
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const distinctMasks = new Set(samples.map((s) => s.maskKey)).size;
        const distinctBgColors = new Set(samples.map((s) => s.bgColor)).size;
        return {
          total: samples.length,
          allMasked: samples.length > 0 && samples.every((s) => s.hasMask),
          allChips: samples.length > 0 && samples.every((s) => s.borderRadius !== '0px' && parseFloat(s.paddingLeft) > 0),
          maxOverflowRight: samples.reduce((m, s) => Math.max(m, s.overflowRight), 0),
          distinctMasks,
          distinctBgColors,
          bgColorsByExt: Object.fromEntries(samples.map((s) => [s.ext, s.bgColor])),
          extsPresent: Object.keys(firstByExt),
          mdVsCodeDistinct: (firstByExt.md && (firstByExt.js || firstByExt.mjs || firstByExt.ts || firstByExt.html))
            ? firstByExt.md !== (firstByExt.js || firstByExt.mjs || firstByExt.ts || firstByExt.html)
            : null,
          mdVsCanvasDistinct: (firstByExt.md && (firstByExt.excalidraw || firstByExt.png || firstByExt.svg))
            ? firstByExt.md !== (firstByExt.excalidraw || firstByExt.png || firstByExt.svg)
            : null,
          docOverflow: overflow,
          samplePreview: samples.slice(0, 6).map((s) => ({ text: s.text, ext: s.ext, borderRadius: s.borderRadius, hasMask: s.hasMask })),
        };
      })())`);

      check('file_ref_links_present', audit.total >= 5, JSON.stringify({ total: audit.total, exts: audit.extsPresent }));
      check('file_ref_chips_and_masks_live', audit.allMasked && audit.allChips && audit.distinctMasks >= 2 && audit.distinctBgColors >= 2, JSON.stringify({
        allMasked: audit.allMasked,
        allChips: audit.allChips,
        distinctMasks: audit.distinctMasks,
        distinctBgColors: audit.distinctBgColors,
        bgColorsByExt: audit.bgColorsByExt,
        mdVsCodeDistinct: audit.mdVsCodeDistinct,
        mdVsCanvasDistinct: audit.mdVsCanvasDistinct,
        samples: audit.samplePreview,
      }));
      check('file_ref_zero_overflow', audit.maxOverflowRight <= 2 && audit.docOverflow <= 1, JSON.stringify({
        maxOverflowRight: audit.maxOverflowRight,
        docOverflow: audit.docOverflow,
      }));

      // 亮色全屏 + 亮色近景特写
      await setTheme('light');
      const lightFull = await lib.screenshotPng(client, EVIDENCE_DIR, 'chat-file-chips-light.png', { timeoutMs: 10_000 });
      shots.push({ name: 'chat-file-chips-light.png', path: rel(lightFull), status: 'pass' });

      // 截取主聊列居中区域（包含 .md/.excalidraw/.html/.js 多类型芯片）
      const clipLight = await evalJson(`JSON.stringify((() => {
        const sc = document.querySelector('.sc-messages') || document.querySelector('.sc-main');
        const sr = sc?.getBoundingClientRect();
        const links = Array.from(document.querySelectorAll('.cp-md a.cp-file-ref'));
        const byMsg = new Map();
        for (const a of links) {
          const msg = a.closest('.sc-msg-body') || a.closest('.cp-md');
          if (!msg) continue;
          const entry = byMsg.get(msg) || { msg, exts: new Set(), count: 0 };
          entry.count += 1;
          const m = (a.getAttribute('href') || '').split('#')[0].match(/\\.([a-z0-9]+)$/i);
          if (m) entry.exts.add(m[1].toLowerCase());
          byMsg.set(msg, entry);
        }
        let best = null;
        for (const item of byMsg.values()) {
          const score = item.exts.size * 10 + (item.exts.has('md') ? 5 : 0) + (item.exts.has('excalidraw') ? 5 : 0) + item.count;
          if (!best || score > best.score) best = { ...item, score };
        }
        const hostLeft = sr ? sr.left + 8 : 220;
        const hostRight = sr ? sr.right - 8 : window.innerWidth - 280;
        if (!best) return { x: hostLeft, y: 120, width: Math.max(320, hostRight - hostLeft), height: 360 };
        const mr = best.msg.getBoundingClientRect();
        const y = Math.max(56, Math.min(mr.top - 16, window.innerHeight - 360));
        return {
          x: Math.max(0, hostLeft),
          y,
          width: Math.max(320, Math.min(window.innerWidth - Math.max(0, hostLeft), hostRight - hostLeft)),
          height: Math.min(480, window.innerHeight - y - 16),
        };
      })())`);
      const lightClose = await captureClipPng(client, 'chat-file-chips-closeup-light.png', clipLight);
      shots.push({ name: 'chat-file-chips-closeup-light.png', path: rel(lightClose), status: 'pass' });

      // 暗色全屏 + 暗色近景特写
      await setTheme('dark');
      const darkFull = await lib.screenshotPng(client, EVIDENCE_DIR, 'chat-file-chips-dark.png', { timeoutMs: 10_000 });
      shots.push({ name: 'chat-file-chips-dark.png', path: rel(darkFull), status: 'pass' });
      const darkClose = await captureClipPng(client, 'chat-file-chips-closeup-dark.png', clipLight);
      shots.push({ name: 'chat-file-chips-closeup-dark.png', path: rel(darkClose), status: 'pass' });

      const errs = await evalJson(`JSON.stringify(window.__ui818Errors || [])`, 4_000);
      check('zero_page_errors', errs.length === 0, JSON.stringify(errs));

      await setTheme(initialTheme);
      const summary = {
        generatedAt: new Date().toISOString(),
        platform: process.platform,
        item: 'UI-818',
        route: TARGET_ROUTE,
        focusClip,
        audit,
        status: criteria.some((c) => c.status === 'fail') ? 'fail' : 'pass',
        criteria,
        screenshots: shots,
      };
      fs.writeFileSync(path.join(EVIDENCE_DIR, 'ui-818-criteria.json'), JSON.stringify(summary, null, 2) + '\n');
      return summary.status === 'pass';
    } finally {
      try { client.close && client.close(); } catch { /* ignore */ }
    }
  },
};
