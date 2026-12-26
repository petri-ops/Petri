#!/usr/bin/env node
'use strict';

/**
 * UI-817 — Phase 3 主壳层纯粹化 + 5 项冗余清零 + 异常提示防重弹实机验收（离屏 CDP 9223）。
 * 采集 6 张核心截图至 acceptance/ui-817-shell-phase3-2026-12-26/。
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const lib = require('../lib.cjs');

const ROOT = lib.findRepoRoot(__dirname) || process.cwd();
const EVIDENCE_DIR = path.join(ROOT, 'acceptance', 'ui-817-shell-phase3-2026-12-26');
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
  id: 'ui-817-shell-phase3-live',
  description: 'CDP 9223 离屏实机验收 UI-817 Phase 3 主壳层纯粹化 + 冗余清零 + 异常提示收敛',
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
    const go = async (route, waitSelector) => {
      if (route.startsWith('/settings')) {
        await lib.evalJs(client, `(() => { history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
        await sleep(200);
      }
      await lib.evalJs(client, `(() => { history.pushState({}, '', ${JSON.stringify(route)}); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
      for (let i = 0; i < 48; i += 1) {
        const st = await evalJson(`JSON.stringify({
          loading: (document.body.innerText || '').includes('正在加载页面…'),
          ready: ${waitSelector ? `!!document.querySelector(${JSON.stringify(waitSelector)})` : 'true'},
        })`, 4_000);
        if (!st.loading && st.ready) break;
        await sleep(250);
      }
      await sleep(400);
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
        window.__ui817Errors = [];
        window.addEventListener('error', (e) => window.__ui817Errors.push(String(e.message || e)));
        window.addEventListener('unhandledrejection', (e) => window.__ui817Errors.push(String(e.reason || e)));
        const b = document.querySelector('[data-testid="crash-notice-dismiss"]');
        if (b) b.click();
        return true;
      })()`, 5_000);

      const initialTheme = await lib.evalJs(client, `document.documentElement.getAttribute('data-theme') || 'light'`, 4_000);

      // 1. 欢迎页（暗色 + 亮色）：校验「打开项目管理」同行对齐、无 fed-conv-toggle、无孤立「工作台」标签
      await go('/', '[data-testid="projects-entry"]');
      await sleep(300);
      await setTheme('dark');
      const welcomeInfo = await evalJson(`JSON.stringify((() => {
        const picker = document.querySelector('button[aria-label="选择项目"]')?.getBoundingClientRect();
        const entry = document.querySelector('[data-testid="projects-entry"]')?.getBoundingClientRect();
        const fedCount = document.querySelectorAll('[data-testid="fed-conv-toggle"]').length;
        const quick = document.querySelector('[aria-label="工作台"]');
        const quickText = quick?.textContent || '';
        const newTaskBtn = quick?.querySelector('button');
        const hasShortcut = !!newTaskBtn?.querySelector('kbd');
        const treeItems = document.querySelectorAll('[role="treeitem"]').length;
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const rowDeltaY = picker && entry ? Math.abs(picker.y - entry.y) : 999;
        const noOverlap = picker && entry ? picker.right <= entry.left + 1 : false;
        return {
          rowDeltaY: Math.round(rowDeltaY),
          noOverlap,
          fedCount,
          hasQuickGroup: !!quick,
          hasRetiredHeading: quickText.includes('工作台'),
          hasShortcut,
          treeItems,
          overflow,
        };
      })())`);
      check(
        'welcome_shell_purification_and_alignment',
        welcomeInfo.hasQuickGroup
          && !welcomeInfo.hasRetiredHeading
          && welcomeInfo.hasShortcut
          && welcomeInfo.fedCount === 0
          && welcomeInfo.rowDeltaY <= 10
          && welcomeInfo.noOverlap
          && welcomeInfo.overflow <= 1,
        JSON.stringify(welcomeInfo),
      );
      await shot('ui-817-welcome-dark.png');

      await setTheme('light');
      await shot('ui-817-welcome-light.png');

      // 2. 工作区（点击第一个项目节点进入；若无项目则直进列表兜底）
      const clickedProject = await lib.evalJs(client, `(() => {
        const row = document.querySelector('[role="treeitem"] > div');
        if (row) { row.click(); return true; }
        return false;
      })()`, 4_000);
      if (clickedProject) {
        for (let i = 0; i < 40; i += 1) {
          const ready = await lib.evalJs(client, `location.pathname.startsWith('/project/') && !(document.body.innerText || '').includes('正在加载页面…')`, 4_000);
          if (ready) break;
          await sleep(250);
        }
        await sleep(500);
        // 再展开/选中一条会话以展示激活态卡片与时间样式
        await lib.evalJs(client, `(() => {
          const conv = document.querySelector('[data-conversation-id]');
          if (conv) conv.click();
          return !!conv;
        })()`, 4_000);
        await sleep(450);
      }
      const wsInfo = await evalJson(`JSON.stringify((() => {
        const fedCount = document.querySelectorAll('[data-testid="fed-conv-toggle"]').length;
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        return { path: location.pathname, fedCount, overflow };
      })())`);
      check('workspace_shell_clean', wsInfo.fedCount === 0 && wsInfo.overflow <= 1, JSON.stringify(wsInfo));
      await setTheme('dark');
      await shot('ui-817-workspace-dark.png');
      await setTheme('light');
      await shot('ui-817-workspace-light.png');

      // 3. 设置页「开发者与诊断」与「关于」确认 5 项冗余模块均已清零
      await setTheme('dark');
      await go('/settings?section=compute', '[role="dialog"][aria-label="设置"]');
      const devInfo = await evalJson(`JSON.stringify((() => {
        const body = document.body.innerText || '';
        const hasRemote = body.includes('执行位置') || body.includes('远程目标');
        const hasTelemetry = body.includes('错误反馈（可选遥测）');
        const hasDecision = body.includes('决策原语与观测');
        return { hasRemote, hasTelemetry, hasDecision, overflow: document.documentElement.scrollWidth - window.innerWidth };
      })())`);
      check(
        'developer_section_redundant_removed',
        !devInfo.hasRemote && !devInfo.hasTelemetry && !devInfo.hasDecision && devInfo.overflow <= 1,
        JSON.stringify(devInfo),
      );
      await shot('ui-817-settings-dev-dark.png');

      await go('/settings?section=about', '[data-testid="about-section"]');
      const aboutInfo = await evalJson(`JSON.stringify((() => {
        const sec = document.querySelector('[data-testid="about-section"]')?.textContent || '';
        const hasUpdateBtn = sec.includes('检查更新') || sec.includes('下载 v');
        return { hasVersion: sec.includes('当前版本'), hasUpdateBtn, overflow: document.documentElement.scrollWidth - window.innerWidth };
      })())`);
      check('about_section_update_checker_removed', aboutInfo.hasVersion && !aboutInfo.hasUpdateBtn && aboutInfo.overflow <= 1, JSON.stringify(aboutInfo));
      await shot('ui-817-settings-about-dark.png');

      const errs = await evalJson(`JSON.stringify(window.__ui817Errors || [])`, 4_000);
      check('zero_page_errors', errs.length === 0, JSON.stringify(errs));

      await setTheme(initialTheme);
      const mapping = compactScreenshots();
      for (const s of shots) {
        if (mapping[s.name]) s.path = rel(path.join(EVIDENCE_DIR, mapping[s.name]));
      }
      const summary = {
        generatedAt: new Date().toISOString(),
        platform: process.platform,
        item: 'UI-817',
        status: criteria.some((c) => c.status === 'fail') ? 'fail' : 'pass',
        criteria,
        screenshots: shots,
      };
      fs.writeFileSync(path.join(EVIDENCE_DIR, 'ui-817-criteria.json'), JSON.stringify(summary, null, 2) + '\n');
      return summary.status === 'pass';
    } finally {
      try { client.close && client.close(); } catch { /* ignore */ }
    }
  },
};
