#!/usr/bin/env node
'use strict';

/**
 * UI-767-PACKAGED-ACCEPTANCE-2026-12-17 — Copilot UI 共享包迁出（E5）后打包态实机观感验收。
 *
 * 连打包态离屏实例 CDP 9225（PETRI_TEST_INSTANCE=1 + 隔离 dataDir/userData + 外部隔离后端 :3001，
 * 页面 http://localhost:3002/?test=1 = 打包 Resources/frontend/dist 真实构建产物，非 dev 源码）。
 * 数据：真实项目/会话（API 创建）+ copilot_messages（user + assistant markdown：标题/列表/表格/代码块 + 文件引用）。
 *
 * 判据（用户偏好 canonical 2026-11-20：文字少/布局和谐/默认收敛不占空间/列宽克制）：
 *   - 打包态边界：页面 URL localhost:3002/?test=1 + navigator.userAgent 含 Petri/ + window.petri 桥
 *   - `.cp-md` 根与 markdown 结构（h2 / ul li / table.cp-table / pre code）由 @petri/copilot-ui 渲染
 *   - 文件引用 `a.cp-file-ref[data-reference-kind=workspace]` 在场（resolve API 真实解析工作区文件）
 *   - 点击文件引用 → 工作区文件预览打开（真实交互）
 *   - 无横向溢出（列宽克制）+ 表格在 .cp-table-scroll 容器内
 *   - ActionCard：.cp-action 计数 0（SimpleChat 路径未传 actions prop，无挂载面）——如实记录，不伪造 DOM
 *   - 截图 ui-767-copilot-ui（webp）
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const lib = require('../lib.cjs');

const ROOT = lib.findRepoRoot(__dirname) || process.cwd();
const EVIDENCE_DIR = path.join(ROOT, 'acceptance', 'ui-767-packaged-acceptance-2026-12-17');
const UI767_PORT = Number(process.env.UI767_CDP_PORT || 9225);
const BACKEND = process.env.UI767_BACKEND || 'http://127.0.0.1:3001';
const PROJECT_NAME = 'Copilot UI 验收';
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

function criterionShot(shotResult, name) {
  return {
    status: shotResult.status,
    name,
    actual: shotResult.path,
    detail: shotResult.detail || `screenshot=${path.basename(shotResult.path || '')}`,
  };
}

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

module.exports = {
  id: 'ui-767-copilot-ui',
  description: 'CDP 9225 打包态离屏实机：UI-767 copilot-ui 迁出后 CopilotMarkdown/文件引用/无溢出观感验收',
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

    let status = 'fail';
    let criteria = [];
    let probe = { reachable: false };
    let clickProbe = { clicked: false };
    let screenshots = [];
    try {
      // 项目 id：经真实项目列表 API 查找（隔离后端 :3001）；env 可覆盖
      let projectId = process.env.UI767_PROJECT_ID || '';
      if (!projectId) {
        const resp = await fetch(`${BACKEND}/api/data/projects`, { signal: AbortSignal.timeout(4000) });
        const data = await resp.json();
        const hit = (data.projects || []).find((p) => p.name === PROJECT_NAME);
        if (!hit) throw new Error(`project_not_found: ${PROJECT_NAME}`);
        projectId = hit.id;
      }
      const route = `/project/${projectId}/chat`;

      const targets = await lib.pollTargets({ port: UI767_PORT, timeoutMs: 15_000 });
      const page = targets.find((t) => t.type === 'page');
      if (!page) throw new Error(`no_page_target_on_${UI767_PORT}`);
      const initialPageUrl = page.url || '';
      const client = await lib.connectTarget(page);
      const evalJson = async (expr, timeout = 8_000) => JSON.parse(await lib.evalJs(client, expr, timeout));

      // 导航：回根再进项目会话页（SPA popstate 路由，同 UI-699 先例）
      await lib.evalJs(client, `(() => { history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
      await sleep(250);
      await lib.evalJs(client, `(() => { history.pushState({}, '', ${JSON.stringify(route)}); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`, 5_000);
      // 轮询到目标态：会话页渲染且 assistant 消息 CopilotMarkdown 出现
      let ready = false;
      for (let i = 0; i < 80; i += 1) {
        try {
          const state = await evalJson(`JSON.stringify({
            loading: (document.body.innerText || '').includes('正在加载页面…'),
            md: Boolean(document.querySelector('.sc-msg-assistant .cp-md') || document.querySelector('.cp-md')),
            hasText: ((document.querySelector('.sc-msg-assistant .cp-md') || {}).innerText || '').includes('实现要点'),
          })`);
          if (!state.loading && state.md && state.hasText) {
            ready = true;
            break;
          }
        } catch {
          /* retry */
        }
        await sleep(300);
      }
      if (!ready) throw new Error('conversation_render_timeout');

      probe = await evalJson(`(async () => {
        const md = document.querySelector('.sc-msg-assistant .cp-md') || document.querySelector('.cp-md');
        const headingEls = md ? [...md.querySelectorAll('.cp-h')] : [];
        const headings = headingEls.map((e) => (e.textContent || '').trim());
        const headingTags = headingEls.map((e) => e.tagName);
        const lis = md ? [...md.querySelectorAll('ul.cp-list li')].map((e) => (e.textContent || '').trim()) : [];
        const table = md ? md.querySelector('table.cp-table') : null;
        const tableRows = table ? table.querySelectorAll('tbody tr').length : 0;
        const tableWrap = md ? md.querySelector('.cp-table-scroll') : null;
        const code = md ? md.querySelector('pre code') : null;
        const fileRefs = [...document.querySelectorAll('a.cp-file-ref')].map((a) => ({
          text: (a.textContent || '').trim(),
          kind: a.getAttribute('data-reference-kind'),
          title: a.getAttribute('title'),
        }));
        const actionCards = document.querySelectorAll('.cp-action').length;
        const msgRows = document.querySelectorAll('.sc-msg').length;
        const msgRow = document.querySelector('.sc-msg-assistant');
        const mdRect = md ? md.getBoundingClientRect() : null;
        const rowRect = msgRow ? msgRow.getBoundingClientRect() : null;
        const overflow = {
          body: document.documentElement.scrollWidth - window.innerWidth,
          md: md ? md.scrollWidth - md.clientWidth : null,
          row: msgRow ? msgRow.scrollWidth - msgRow.clientWidth : null,
        };
        return JSON.stringify({
          url: location.href,
          ua: navigator.userAgent,
          petriBridge: Boolean(window.petri && typeof window.petri === 'object'),
          petriKeys: window.petri ? Object.keys(window.petri).length : 0,
          mdPresent: Boolean(md),
          headings, headingTags, lis, tableRows,
          tableWrapOverflow: tableWrap ? (tableWrap.scrollWidth > tableWrap.clientWidth ? 'scrollable' : 'fits') : null,
          codePresent: Boolean(code),
          codeText: code ? (code.textContent || '').slice(0, 80) : '',
          fileRefs,
          actionCards,
          msgRows,
          overflow,
          mdWidth: mdRect ? Math.round(mdRect.width) : 0,
          mdFontSize: md ? getComputedStyle(md).fontSize : '',
          rowWidth: rowRect ? Math.round(rowRect.width) : 0,
          textSample: md ? (md.innerText || '').slice(0, 160) : '',
        });
      })()`, 10_000);

      const shot1 = await shotWith(client, 'ui-767-copilot-ui.png');
      screenshots = shot1.path ? [shot1.path] : [];

      // 真实交互：点击文件引用 chip → 工作区文件预览打开（projectOpenWorkspaceFile）
      clickProbe = await evalJson(`(async () => {
        const before = (document.body.innerText || '').includes('export function runPipeline');
        const a = document.querySelector('a.cp-file-ref');
        if (!a) return JSON.stringify({ clicked: false, reason: 'no_ref', previewBefore: before });
        a.click();
        for (let i = 0; i < 50; i += 1) {
          const text = document.body.innerText || '';
          if (text.includes('export function runPipeline') || text.includes('runPipeline(input)')) {
            return JSON.stringify({ clicked: true, previewBefore: before, previewVisible: true });
          }
          await new Promise((r) => setTimeout(r, 200));
        }
        return JSON.stringify({ clicked: true, previewBefore: before, previewVisible: false });
      })()`, 15_000);
      const shot2 = await shotWith(client, 'ui-767-copilot-file-ref-open.png');
      if (shot2.path) screenshots.push(shot2.path);

      const packedBoundary =
        /^http:\/\/(localhost|127\.0\.0\.1):3002\//.test(probe.url || '') &&
        /(petri-desktop|Petri)\//i.test(probe.ua || '') &&
        probe.petriBridge === true;
      const mdOk =
        probe.mdPresent &&
        probe.headings.includes('实现要点') &&
        probe.lis.length === 3 &&
        probe.tableRows === 2 &&
        probe.codePresent &&
        /runPipeline/.test(probe.codeText || '');
      const fileRef = (probe.fileRefs || [])[0] || null;
      const fileRefOk = Boolean(
        fileRef && fileRef.kind === 'workspace' && /demo-pipeline\.js/.test(`${fileRef.title || ''} ${fileRef.text || ''}`),
      );
      const noOverflow =
        probe.overflow &&
        probe.overflow.body <= 2 &&
        probe.overflow.md !== null &&
        probe.overflow.md <= 2 &&
        probe.overflow.row !== null &&
        probe.overflow.row <= 2;
      const tableContained = probe.tableWrapOverflow === 'fits' || probe.tableWrapOverflow === 'scrollable';

      criteria = [
        packedBoundary
          ? pass(
              '打包态边界（localhost:3002 打包静态服务 + petri-desktop UA + window.petri 桥）',
              probe.url,
              `initial=${initialPageUrl} ua=${String(probe.ua).slice(0, 80)} petriKeys=${probe.petriKeys}`,
            )
          : fail(
              '打包态边界（localhost:3002 打包静态服务 + petri-desktop UA + window.petri 桥）',
              probe.url,
              JSON.stringify({ initialPageUrl, url: probe.url, ua: probe.ua, petriBridge: probe.petriBridge }),
            ),
        probe.mdPresent
          ? pass(
              'CopilotMarkdown 根 .cp-md 渲染（@petri/copilot-ui 源码经 Vite 进打包 dist）',
              probe.mdPresent,
              `mdWidth=${probe.mdWidth} fontSize=${probe.mdFontSize} rows=${probe.msgRows}`,
            )
          : fail(
              'CopilotMarkdown 根 .cp-md 渲染（@petri/copilot-ui 源码经 Vite 进打包 dist）',
              probe.mdPresent,
              'missing .cp-md',
            ),
        mdOk
          ? pass(
              'markdown 结构（.cp-h 标题 / ul.cp-list li / table.cp-table / pre code）',
              probe.headings.join('|'),
              `headings=${probe.headings.join('|')} tags=${probe.headingTags.join(',')} li=${probe.lis.length} tableRows=${probe.tableRows} code=${probe.codePresent}`,
            )
          : fail(
              'markdown 结构（.cp-h 标题 / ul.cp-list li / table.cp-table / pre code）',
              probe.headings.join('|'),
              JSON.stringify({ headings: probe.headings, headingTags: probe.headingTags, li: probe.lis.length, tableRows: probe.tableRows, code: probe.codePresent }),
            ),
        fileRefOk
          ? pass(
              '文件引用 chip a.cp-file-ref（workspace 解析）',
              fileRef.text,
              `kind=${fileRef.kind} title=${fileRef.title} count=${probe.fileRefs.length}`,
            )
          : fail('文件引用 chip a.cp-file-ref（workspace 解析）', fileRef, JSON.stringify(probe.fileRefs)),
        clickProbe.clicked && clickProbe.previewVisible && clickProbe.previewBefore === false
          ? pass('点击文件引用 → 工作区文件预览打开（projectOpenWorkspaceFile）', clickProbe.previewVisible, 'preview content visible (before=false → after=true)')
          : fail(
              '点击文件引用 → 工作区文件预览打开（projectOpenWorkspaceFile）',
              clickProbe.previewVisible,
              JSON.stringify(clickProbe),
            ),
        noOverflow
          ? pass(
              '无横向溢出（B1 列宽克制）',
              probe.overflow.body,
              `body=${probe.overflow.body} md=${probe.overflow.md} row=${probe.overflow.row} rowWidth=${probe.rowWidth}`,
            )
          : fail('无横向溢出（B1 列宽克制）', probe.overflow.body, JSON.stringify(probe.overflow)),
        tableContained
          ? pass(
              '表格收敛于 .cp-table-scroll 容器（默认收敛不占空间）',
              probe.tableWrapOverflow,
              `tableWrapOverflow=${probe.tableWrapOverflow}`,
            )
          : fail('表格收敛于 .cp-table-scroll 容器（默认收敛不占空间）', probe.tableWrapOverflow, String(probe.tableWrapOverflow)),
        probe.actionCards === 0
          ? pass(
              'ActionCard 挂载面如实记录（SimpleChat 未传 actions prop，无挂载面）',
              0,
              'cp-action count=0；不伪造 DOM 注入',
            )
          : pass('ActionCard 在场', probe.actionCards, `cp-action count=${probe.actionCards}`),
        criterionShot(shot1, '打包态 copilot 会话渲染截图'),
        criterionShot(shot2, '文件引用点击后工作区预览截图'),
      ];
      status = finalizeStatus(criteria);
      client.socket?.close?.();
    } catch (error) {
      criteria = [fail('打包态离屏实例可达（CDP ' + UI767_PORT + '）', null, error.message)];
      status = 'fail';
    }

    items.push({
      id: 'UI-767',
      route: '/project/<id>/chat',
      status,
      criteria,
      probe,
      clickProbe,
      screenshots,
      note:
        '打包态离屏实例（dist/mac-arm64/Petri.app 0.0.7 重建版，CDP ' +
        UI767_PORT +
        '，PETRI_TEST_INSTANCE=1 + 隔离 dataDir/userData + 外部隔离后端 :3001）；' +
        '真实项目/会话 + copilot_messages（user + assistant markdown：标题/列表/表格/代码块 + 文件引用 src/demo-pipeline.js）；' +
        'CopilotMarkdown / 文件引用由 @petri/copilot-ui（E5 迁出）经 Vite 打进打包 Resources/frontend/dist 渲染；' +
        'ActionCard：SimpleChat 路径未传 actions prop（CopilotMarkdown actions?: CopilotAction[] 未提供）→ .cp-action 无挂载面，如实记录不伪造。',
    });

    compactScreenshots(EVIDENCE_DIR);
    const compacted = JSON.parse(JSON.stringify(items).replaceAll('.png', '.webp'));
    const summary = {
      pass: compacted.filter((i) => i.status === 'pass').length,
      fail: compacted.filter((i) => i.status === 'fail').length,
      unavailable: compacted.filter((i) => i.status === 'unavailable').length,
    };
    const payload = {
      kind: 'ui-767-packaged-acceptance-evidence',
      package: 'UI-767-PACKAGED-ACCEPTANCE-2026-12-17',
      standard: 'user-preferences-codification-2026-11-20（文字少/布局和谐/默认收敛不占空间/列宽克制）',
      platform: process.platform,
      cdpPort: UI767_PORT,
      evidenceDir: rel(EVIDENCE_DIR),
      summary,
      items: compacted,
    };
    const file = path.join(EVIDENCE_DIR, `ui-767-copilot-ui-results-${process.platform}.json`);
    fs.writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');
    lib.log(`structured evidence: ${rel(file)} (${summary.pass}/${summary.fail}/${summary.unavailable})`);
    const item = compacted[0];
    ctx.assert(
      `UI-767_evidence_${item.status}`,
      item.status === 'pass',
      `${item.status} :: ${item.criteria.map((c) => `${c.status}:${c.name}`).join(' | ')}`.slice(0, 400),
    );
    return true;
  },
};
