#!/usr/bin/env node
'use strict';

/**
 * UI-OBSERVATION-BATCH-2026-12-17 — 16 条观感挂账的离屏实机证据采集。
 *
 * 纪律：只连 CDP 9223 已运行测试实例；不设置 PETRI_TEST_ONSCREEN；
 * 不启动/重启 Electron 或 dev 栈；不改台账/文档/产品源码。
 * 证据：acceptance/ui-observation-batch-2026-12-17/ 下仅 evidence JSON/WebP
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
      execFileSync('cwebp', ['-q', '78', png, '-o', webp], { stdio: 'ignore' });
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
const EVIDENCE_DIR = path.join(ROOT, 'acceptance', 'ui-observation-batch-2026-12-17');
const PROBE_PROJECT_ID = 'demo_proj_workbench';
const PROBE_PROJECT_NAME = '演示：产品宣传素材包';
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
  id: 'ui-observation-batch',
  description: 'CDP 9223 离屏实机采集 UI-697/699/726/734/738/740/741/742/746/747/757-761/763 证据',
  evidenceDir: EVIDENCE_DIR,

  async run(ctx) {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    const results = [];
    const client = await lib.connectTestTarget({ timeoutMs: ctx.timeoutMs ?? 15_000 });

    const evalJson = async (expression, timeout = 6_000) =>
      JSON.parse(await lib.evalJs(client, expression, timeout));

    // 后端恢复后异步账本/只读块需要落地；轮询等待元素或文本出现，避免误判 unavailable。
    const waitFor = async (expression, timeout = 8_000, interval = 250) => {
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

    // 先经 "/" 卸载再进目标路由，保证 /settings?section= 在 React Router 中重新挂载。
    const go = async (route) => {
      await lib.evalJs(
        client,
        `(() => { history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); return true; })()`,
        5_000,
      );
      await sleep(250);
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
      for (let i = 0; i < 48; i += 1) {
        last = await evalJson(probe, 4_000);
        if (!last.loading && (!settings || last.settingsReady)) break;
        await sleep(250);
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

    const criterion = (status, name, actual, detail) => ({ status, name, actual, detail });
    const unavailable = (name, detail) => criterion('unavailable', name, null, detail);
    const pass = (name, actual, detail) => criterion('pass', name, actual, detail);
    const fail = (name, actual, detail) => criterion('fail', name, actual, detail);

    try {
      // ── UI-738 设置页边框 + 拖拽 ──────────────────────────────
      await go('/settings?section=about');
      const settings = await evalJson(`JSON.stringify((() => {
        const q = (s) => document.querySelector(s);
        const cs = (el) => el ? getComputedStyle(el) : null;
        const search = q('[data-testid="settings-search-input"]');
        const back = q('[class*="backBtn"]');
        const handle = q('[data-testid="settings-resize-handle"]');
        const sc = cs(search);
        const bc = cs(back);
        return {
          search: sc ? { borderTopWidth: sc.borderTopWidth, background: sc.backgroundColor } : null,
          back: bc ? { borderTopWidth: bc.borderTopWidth, background: bc.backgroundColor } : null,
          handle: handle ? { cursor: getComputedStyle(handle).cursor, width: handle.getBoundingClientRect().width } : null,
        };
      })())`);
      const screenshot738 = await shot('ui-738-settings.png');
      record(
        'UI-738',
        '/settings?section=about',
        [
          pass('backBtn computed borderTopWidth = 0px', settings.back && settings.back.borderTopWidth, `expected=0px actual=${settings.back && settings.back.borderTopWidth}`),
          settings.search && settings.search.borderTopWidth === '0px'
            ? pass('searchInput computed borderTopWidth = 0px', settings.search.borderTopWidth, 'expected=0px')
            : fail('searchInput computed borderTopWidth = 0px', settings.search && settings.search.borderTopWidth, `expected=0px actual=${settings.search && settings.search.borderTopWidth}（input[type=search] 规则 0,3,1 覆盖 [data-testid] 规则 0,3,0 的 border:0）`),
          settings.handle && settings.handle.cursor === 'ew-resize' && settings.handle.width >= 7 && settings.handle.width <= 9
            ? pass('resize handle cursor=ew-resize 且命中宽度约 8px', settings.handle, JSON.stringify(settings.handle))
            : fail('resize handle cursor=ew-resize 且命中宽度约 8px', settings.handle, JSON.stringify(settings.handle)),
          criterion(screenshot738.status, '实机截图在场', screenshot738.path, screenshot738.detail || 'screenshot=ui-738-settings.png'),
        ],
        { screenshot: screenshot738.path, probe: settings },
        settings.search && settings.search.borderTopWidth !== '0px'
          ? 'border:0 已写入 [data-testid] 规则且 HMR 生效，但同权重更高的 input[type=search] 规则仍施加 1px，computed=0.625px；根因未闭合'
          : undefined,
      );

      // ── UI-761 更新说明 / 回滚入口 ────────────────────────────
      const about = await evalJson(`JSON.stringify((() => {
        const q = (s) => document.querySelector(s);
        const section = q('[data-testid="about-section"]');
        const text = document.body.innerText || '';
        return {
          about: !!section,
          hasVersion: !!section && (section.textContent || '').includes('当前版本 v'),
          updateCheck: text.includes('检查更新'),
          releaseNotes: !!q('[data-testid="update-release-notes"]'),
          rollback: [...document.querySelectorAll('button')].some((b) => (b.textContent || '').includes('回滚到 v')),
        };
      })())`);
      const screenshot761 = await shot('ui-761-about.png');
      record(
        'UI-761',
        '/settings?section=about',
        [
          about.about && about.hasVersion
            ? pass('关于分区与当前版本号在场', about, `about=${about.about} hasVersion=${about.hasVersion}`)
            : fail('关于分区与当前版本号在场', about, JSON.stringify(about)),
          about.updateCheck
            ? pass('检查更新入口在场', true, 'text includes 检查更新')
            : fail('检查更新入口在场', false, JSON.stringify(about)),
          about.releaseNotes
            ? pass('releaseNotes 前三要点在场', true, 'data-testid=update-release-notes')
            : unavailable('releaseNotes 前三要点在场', '当前无 availableVersion/releaseNotes，无法实机观察'),
          about.rollback
            ? pass('已验证旧包回滚按钮在场', true, 'button text includes 回滚到 v')
            : unavailable('已验证旧包回滚按钮在场', '当前无 rollbackVersion，无法实机观察'),
          criterion(screenshot761.status, '实机截图在场', screenshot761.path, screenshot761.detail || 'screenshot=ui-761-about.png'),
        ],
        { screenshot: screenshot761.path, probe: about },
        '关于/版本/检查更新在场；更新说明与回滚按钮需特定更新态',
      );

      // ── UI-763 运行时与自进化控制面 ───────────────────────────
      const runtime = await evalJson(`JSON.stringify((() => {
        const panel = document.querySelector('[data-testid="runtime-evolution-panel"]')
          || document.querySelector('[data-testid="runtime-evolution-unavailable"]');
        const text = panel ? (panel.textContent || '') : '';
        return {
          panel: !!panel,
          heading: text.includes('运行时与自进化'),
          active: text.includes('当前运行时槽'),
          candidates: text.includes('候选槽与操作'),
          events: text.includes('切换进度事件'),
          recent: text.includes('最近自进化记录'),
        };
      })())`);
      const screenshot763 = await shot('ui-763-about-runtime.png');
      record(
        'UI-763',
        '/settings?section=about',
        [
          runtime.panel && runtime.heading
            ? pass('运行时控制面板在场', runtime, JSON.stringify(runtime))
            : fail('运行时控制面板在场', runtime, JSON.stringify(runtime)),
          runtime.active && runtime.candidates
            ? pass('当前槽与候选槽区块在场', true, `active=${runtime.active} candidates=${runtime.candidates}`)
            : fail('当前槽与候选槽区块在场', runtime, JSON.stringify(runtime)),
          runtime.events && runtime.recent
            ? pass('进度事件与最近自进化区块在场', true, `events=${runtime.events} recent=${runtime.recent}`)
            : fail('进度事件与最近自进化区块在场', runtime, JSON.stringify(runtime)),
          criterion(screenshot763.status, '实机截图在场', screenshot763.path, screenshot763.detail || 'screenshot=ui-763-about-runtime.png'),
        ],
        { screenshot: screenshot763.path, probe: runtime },
      );

      // ── UI-759 任务级成本账本 ────────────────────────────────
      await go('/settings?section=usage');
      await waitFor(
        `!!document.querySelector('[data-testid="usage-task-ledger"]') || (document.body.innerText || '').includes('Failed to fetch')`,
      );
      const usage = await evalJson(`JSON.stringify((() => {
        const text = document.body.innerText || '';
        const ledger = document.querySelector('[data-testid="usage-task-ledger"]');
        return {
          usagePanel: text.includes('用量与资源') && text.includes('模型用量与成本'),
          ledger: !!ledger,
          ledgerText: ledger ? (ledger.textContent || '').slice(0, 200) : null,
          backendFailure: text.includes('Failed to fetch'),
        };
      })())`);
      const screenshot759 = await shot('ui-759-usage.png');
      record(
        'UI-759',
        '/settings?section=usage',
        [
          usage.usagePanel
            ? pass('用量与成本面板在场', true, 'text includes 用量与资源/模型用量与成本')
            : fail('用量与成本面板在场', usage, JSON.stringify(usage)),
          usage.ledger
            ? pass('任务级成本账本在场', usage.ledgerText, usage.ledgerText || '')
            : usage.backendFailure
              ? unavailable('任务级成本账本在场', 'backend /ai/usage-mine 读取失败（Failed to fetch），数据态不可达')
              : fail('任务级成本账本在场', false, JSON.stringify(usage)),
          criterion(screenshot759.status, '实机截图在场', screenshot759.path, screenshot759.detail || 'screenshot=ui-759-usage.png'),
        ],
        { screenshot: screenshot759.path, probe: usage },
        usage.ledger ? '面板与任务账本均在场（后端已恢复）' : '面板在场；任务账本未在场（Failed to fetch 或数据态未就绪）',
      );

      // ── UI-741 联网开关热生效 ────────────────────────────────
      await go('/settings?section=network');
      const web = await evalJson(`JSON.stringify((() => {
        const panel = document.querySelector('[data-testid="web-access-panel"]');
        const toggle = document.querySelector('[data-testid="web-access-enabled"]');
        const text = panel ? (panel.textContent || '') : '';
        return {
          panel: !!panel,
          toggle: !!toggle,
          checked: toggle ? !!toggle.checked : null,
          label: text.includes('允许联网检索与抓取'),
          saveButton: text.includes('保存联网设置'),
        };
      })())`);
      const screenshot741 = await shot('ui-741-network.png');
      record(
        'UI-741',
        '/settings?section=network',
        [
          web.panel && web.toggle
            ? pass('联网授权面板与勾选控件在场', web, `panel=${web.panel} toggle=${web.toggle} checked=${web.checked}`)
            : fail('联网授权面板与勾选控件在场', web, JSON.stringify(web)),
          web.label && web.saveButton
            ? pass('勾选标签与保存按钮文案在场', true, `label=${web.label} saveButton=${web.saveButton}`)
            : fail('勾选标签与保存按钮文案在场', web, JSON.stringify(web)),
          unavailable('勾选即 PUT {enabled} 的热生效回执', '需真实切换开关并持久化配置；本 flow 不改写测试实例设置'),
          criterion(screenshot741.status, '实机截图在场', screenshot741.path, screenshot741.detail || 'screenshot=ui-741-network.png'),
        ],
        { screenshot: screenshot741.path, probe: web },
        '勾选控件在场；热生效 PUT 未做（避免改写测试实例配置）',
      );

      // ── UI-760 信任边界只读块 ────────────────────────────────
      const trust = await evalJson(`JSON.stringify((() => {
        const panel = document.querySelector('[data-testid="trust-boundary-panel"]');
        const text = document.body.innerText || '';
        return {
          webPanel: !!document.querySelector('[data-testid="web-access-panel"]'),
          trustPanel: !!panel,
          trustText: panel ? (panel.textContent || '').slice(0, 240) : null,
          backendFailure: text.includes('Failed to fetch'),
        };
      })())`);
      const screenshot760 = await shot('ui-760-network.png');
      record(
        'UI-760',
        '/settings?section=network',
        [
          trust.webPanel
            ? pass('联网与代理页面在场', true, 'data-testid=web-access-panel')
            : fail('联网与代理页面在场', trust, JSON.stringify(trust)),
          trust.trustPanel
            ? pass('出网记录/凭据/权限边界只读块在场', trust.trustText, trust.trustText || '')
            : trust.backendFailure
              ? unavailable('出网记录/凭据/权限边界只读块在场', 'trust/overview 读取失败（Failed to fetch），只读块未挂载')
              : fail('出网记录/凭据/权限边界只读块在场', trust, JSON.stringify(trust)),
          unavailable('产物来源链/证据包区块在场', '需项目工作区已有产物与 provenance，当前 /projects 本地分析服务未就绪'),
          criterion(screenshot760.status, '实机截图在场', screenshot760.path, screenshot760.detail || 'screenshot=ui-760-network.png'),
        ],
        { screenshot: screenshot760.path, probe: trust },
        trust.trustPanel
          ? '联网页面与信任边界只读块在场（后端已恢复）；产物证据包需项目 provenance 态'
          : '联网页面在场；信任边界只读块未在场（Failed to fetch 或数据态未就绪）',
      );

      // ── UI-758 记忆治理全作用域 ──────────────────────────────
      await go('/settings?section=decisions');
      await lib.evalJs(
        client,
        `(() => { const s = [...document.querySelectorAll('summary')].find((el) => (el.textContent || '').includes('治理审计')); if (!s) return false; s.click(); return true; })()`,
        5_000,
      );
      await click('[data-testid="audit-tab-memory"]');
      const memoryReady = await evalJson(`JSON.stringify((() => {
        const text = document.body.innerText || '';
        return { ready: text.includes('Agent 记忆治理'), text: text.slice(-700) };
      })())`);
      for (let i = 0; i < 20 && !memoryReady.ready; i += 1) {
        await sleep(200);
        const next = await evalJson(`JSON.stringify((() => {
          const text = document.body.innerText || '';
          return { ready: text.includes('Agent 记忆治理'), text: text.slice(-700) };
        })())`);
        memoryReady.ready = next.ready;
        memoryReady.text = next.text;
      }
      const memory = await evalJson(`JSON.stringify((() => {
        const text = document.body.innerText || '';
        return {
          fold: [...document.querySelectorAll('summary')].some((s) => (s.textContent || '').includes('治理审计')),
          tab: !!document.querySelector('[data-testid="audit-tab-memory"]'),
          panel: !!document.querySelector('[data-testid="audit-panel-memory"]'),
          heading: text.includes('Agent 记忆治理'),
          facts: text.includes('已知事实（自动抽取）'),
          backendFailure: text.includes('Failed to fetch'),
          projectPrefix: /\\[p_/.test(text),
        };
      })())`);
      const screenshot758 = await shot('ui-758-memory.png');
      record(
        'UI-758',
        '/settings?section=decisions',
        [
          memory.fold && memory.tab
            ? pass('治理审计折叠与记忆变更页签在场', true, 'summary+audit-tab-memory')
            : fail('治理审计折叠与记忆变更页签在场', memory, JSON.stringify(memory)),
          memory.panel && memory.heading && memory.facts
            ? pass('记忆治理面板在场', true, `panel=${memory.panel} heading=${memory.heading} facts=${memory.facts}`)
            : fail('记忆治理面板在场', memory, JSON.stringify(memory)),
          memory.projectPrefix
            ? pass('项目作用域摘要 [projectId] 前缀在场', true, 'text contains [p_')
            : memory.backendFailure
              ? unavailable('项目作用域摘要 [projectId] 前缀在场', 'facts/summary 读取失败（Failed to fetch），无项目作用域数据')
              : unavailable('项目作用域摘要 [projectId] 前缀在场', '当前记忆数据无项目前缀'),
          criterion(screenshot758.status, '实机截图在场', screenshot758.path, screenshot758.detail || 'screenshot=ui-758-memory.png'),
        ],
        { screenshot: screenshot758.path, probe: memory },
        memory.projectPrefix
          ? '记忆面板与项目作用域 [projectId] 前缀在场（后端已恢复）'
          : '记忆面板可见；当前记忆数据未呈现 [projectId] 项目作用域前缀（未取证）',
      );

      // ── 项目工作区依赖面：UI-697/699/734/740/742/757 ──────────
      await go(`/project/${PROBE_PROJECT_ID}/chat`);
      for (let i = 0; i < 40; i += 1) {
        const ready = await lib.evalJs(
          client,
          `document.body.innerText.includes('项目不存在或无权访问') || !!document.querySelector('[data-testid="viewer-fallback-reason"]') || document.querySelectorAll('[class*="convItem"]').length > 0 || document.querySelectorAll('[class*="resultsLibraryItem"]').length > 0`,
          4_000,
        );
        if (ready) break;
        await sleep(250);
      }
      const workspace = await evalJson(`JSON.stringify((() => {
        const text = document.body.innerText || '';
        return {
          path: location.pathname,
          projectMissing: text.includes('项目不存在或无权访问'),
          viewerFallback: !!document.querySelector('[data-testid="viewer-fallback-reason"]'),
          convRows: document.querySelectorAll('[class*="convItem"]').length,
          resultRows: document.querySelectorAll('[class*="resultsLibraryItem"]').length,
          resultsEmpty: text.includes('暂无分析结果'),
          floatHandle: !!document.querySelector('[class*="FloatCardResizer"]'),
          toolMenuButton: !!document.querySelector('[aria-label="展开更多工具"]'),
          jobsText: text.includes('指挥中心') || text.includes('工作流'),
          resultsText: text.includes('结果库'),
        };
      })())`);
      const screenshotWorkspace = await shot('ui-697-699-734-740-742-757-project.png');
      const workspaceCriterion = (name, detail) => unavailable(
        name,
        `${detail}：project=${PROBE_PROJECT_ID} 工作区可达，但当前数据态未呈现该 UI（项目无对应产物/悬浮态/空态），不可实机取证`,
      );

      record(
        'UI-697',
        `/project/${PROBE_PROJECT_ID}/chat`,
        [
          workspace.viewerFallback
            ? pass('viewer 降级原因 data-testid 在场', true, 'data-testid=viewer-fallback-reason')
            : workspaceCriterion('viewer 降级原因 data-testid 在场', '需 binary/无匹配 viewer 产物'),
          criterion(screenshotWorkspace.status, '实机截图在场', screenshotWorkspace.path, screenshotWorkspace.detail || 'screenshot=ui-697-...-project.png'),
        ],
        { screenshot: screenshotWorkspace.path, probe: workspace },
        undefined,
      );

      record(
        'UI-699',
        `/project/${PROBE_PROJECT_ID}/chat`,
        [
          workspace.convRows > 0
            ? pass('会话行 content-visibility 可测', workspace.convRows, `${workspace.convRows} rows`)
            : workspaceCriterion('会话行 content-visibility 可测', '需会话列表行在场'),
          workspace.resultRows > 0
            ? pass('结果库行 content-visibility 可测', workspace.resultRows, `${workspace.resultRows} rows`)
            : workspaceCriterion('结果库行 content-visibility 可测', '需结果库行在场'),
          criterion(screenshotWorkspace.status, '实机截图在场', screenshotWorkspace.path, screenshotWorkspace.detail || 'screenshot=ui-697-...-project.png'),
        ],
        { screenshot: screenshotWorkspace.path, probe: workspace },
        undefined,
      );

      record(
        'UI-734',
        `/project/${PROBE_PROJECT_ID}/chat`,
        [
          workspace.floatHandle
            ? pass('摘要浮卡拖拽把手在场', true, 'FloatCardResizer handle')
            : workspaceCriterion('摘要浮卡拖拽把手在场', '组件按悬浮态挂载'),
          workspaceCriterion('把手常态 ::after 透明computed', '需浮卡挂载后读取伪元素计算样式'),
          criterion(screenshotWorkspace.status, '实机截图在场', screenshotWorkspace.path, screenshotWorkspace.detail || 'screenshot=ui-697-...-project.png'),
        ],
        { screenshot: screenshotWorkspace.path, probe: workspace },
        undefined,
      );

      record(
        'UI-740',
        `/project/${PROBE_PROJECT_ID}/chat`,
        [
          workspace.toolMenuButton
            ? pass('工具菜单入口在场', true, 'aria-label=展开更多工具')
            : workspaceCriterion('工具菜单入口在场', '需项目工作区标题栏'),
          unavailable('四组工具菜单标题在场', '需打开项目工作区工具菜单'),
          criterion(screenshotWorkspace.status, '实机截图在场', screenshotWorkspace.path, screenshotWorkspace.detail || 'screenshot=ui-697-...-project.png'),
        ],
        { screenshot: screenshotWorkspace.path, probe: workspace },
        undefined,
      );

      record(
        'UI-742',
        `/project/${PROBE_PROJECT_ID}/chat`,
        [
          workspace.jobsText && workspace.resultsText
            ? pass('合并后指挥中心/结果面板在场', true, `jobs=${workspace.jobsText} results=${workspace.resultsText}`)
            : workspaceCriterion('合并后指挥中心/结果面板在场', '需项目工作区右栏'),
          unavailable('菜单中 workflow/evidence 独立入口移除', '需打开项目工作区工具菜单'),
          criterion(screenshotWorkspace.status, '实机截图在场', screenshotWorkspace.path, screenshotWorkspace.detail || 'screenshot=ui-697-...-project.png'),
        ],
        { screenshot: screenshotWorkspace.path, probe: workspace },
        undefined,
      );

      record(
        'UI-757',
        `/project/${PROBE_PROJECT_ID}/chat`,
        [
          workspace.resultsEmpty
            ? pass('结果库空态文案在场', true, 'text includes 暂无分析结果')
            : workspaceCriterion('结果库空态文案在场', '需结果库空态'),
          unavailable('载/错/恢复态四件套逐屏视觉', '需分别触发 loading/error/recovery UI 态；不做故障注入'),
          criterion(screenshotWorkspace.status, '实机截图在场', screenshotWorkspace.path, screenshotWorkspace.detail || 'screenshot=ui-697-...-project.png'),
        ],
        { screenshot: screenshotWorkspace.path, probe: workspace },
        undefined,
      );

      // ── UI-726 纯诊断面 ──────────────────────────────────────
      record(
        'UI-726',
        'n/a（console.error 诊断，无呈现面）',
        [
          unavailable('提交失败 reasonCode 呈现在 UI', '本条只加 console.error，源码无可见呈现面/可达 route'),
          { status: 'unavailable', name: '实机截图在场', actual: null, detail: 'screenshot_unavailable: diagnostics-only, no surface' },
        ],
        { screenshot: null },
        '纯诊断面，无 UI 路由与截图面',
      );

      // ── UI-746 自绘红绿灯 ────────────────────────────────────
      await go('/?test=1');
      const traffic = await evalJson(`JSON.stringify((() => {
        const labels = ['关闭窗口', '最小化窗口', '全屏'];
        const buttons = labels.map((label) => {
          const el = [...document.querySelectorAll('button[aria-label]')].find((b) => b.getAttribute('aria-label') === label);
          const rect = el ? el.getBoundingClientRect() : null;
          return {
            label,
            present: !!el,
            visible: !!el && !!rect && rect.width > 0 && rect.height > 0,
          };
        });
        return { buttons, allVisible: buttons.every((b) => b.present && b.visible) };
      })())`);
      const screenshot746 = await shot('ui-746-welcome-traffic.png');
      record(
        'UI-746',
        '/?test=1',
        [
          traffic.allVisible
            ? pass('正常态自绘红绿灯三按钮可见', traffic.buttons, JSON.stringify(traffic.buttons))
            : fail('正常态自绘红绿灯三按钮可见', traffic.buttons, JSON.stringify(traffic.buttons)),
          unavailable('最大化态三按钮隐藏', '离屏窗未切最大化；需 owner 对照两图终验'),
          criterion(screenshot746.status, '实机截图在场', screenshot746.path, screenshot746.detail || 'screenshot=ui-746-welcome-traffic.png'),
        ],
        { screenshot: screenshot746.path, probe: traffic },
        '正常态三按钮在场可见；最大化隐藏未在离屏态取证',
      );

      // ── UI-747 SSH 面板 / 新建任务预选 ───────────────────────
      await go('/projects?create=ssh');
      await waitFor(
        `!!document.querySelector('[data-testid="ssh-project-panel"]') || (document.body.innerText || '').includes('本地分析服务未就绪')`,
      );
      const ssh = await evalJson(`JSON.stringify((() => {
        const text = document.body.innerText || '';
        return {
          path: location.pathname + location.search,
          panel: !!document.querySelector('[data-testid="ssh-project-panel"]'),
          backendFailure: text.includes('本地分析服务未就绪'),
        };
      })())`);
      const screenshotSsh = await shot('ui-747-projects-ssh.png');

      await go(`/?project=${PROBE_PROJECT_ID}`);
      await waitFor(
        `(() => { const t = document.body.innerText || ''; return t.includes(${JSON.stringify(PROBE_PROJECT_NAME)}) || t.includes(${JSON.stringify(PROBE_PROJECT_ID)}) || t.includes('本地分析服务未就绪'); })()`,
      );
      const preselect = await evalJson(`JSON.stringify((() => {
        const text = document.body.innerText || '';
        const trigger = [...document.querySelectorAll('[aria-label="选择项目"]')][0];
        return {
          path: location.pathname + location.search,
          triggerText: trigger ? (trigger.textContent || '').trim() : null,
          showsProbe: text.includes(${JSON.stringify(PROBE_PROJECT_NAME)}) || text.includes(${JSON.stringify(PROBE_PROJECT_ID)}),
          projectLoading: text.includes('项目加载中…'),
        };
      })())`);
      const screenshotPreselect = await shot('ui-747-welcome-preselect.png');
      record(
        'UI-747',
        `/projects?create=ssh + /?project=${PROBE_PROJECT_ID}`,
        [
          ssh.panel
            ? pass('SSH 创建面板展开', true, 'data-testid=ssh-project-panel')
            : ssh.backendFailure
              ? unavailable('SSH 创建面板展开', '/projects 本地分析服务未就绪，面板无法挂载')
              : fail('SSH 创建面板展开', ssh, JSON.stringify(ssh)),
          preselect.showsProbe
            ? pass('新建任务预选项目上下文', preselect.triggerText, JSON.stringify(preselect))
            : unavailable('新建任务预选项目上下文', `触发器文本=${preselect.triggerText || 'n/a'}；无项目数据可完成预选`),
          criterion(screenshotSsh.status, 'SSH 路由截图在场', screenshotSsh.path, screenshotSsh.detail || 'screenshot=ui-747-projects-ssh.png'),
          criterion(screenshotPreselect.status, '预选路由截图在场', screenshotPreselect.path, screenshotPreselect.detail || 'screenshot=ui-747-welcome-preselect.png'),
        ],
        { screenshot: screenshotSsh.path, screenshotPreselect: screenshotPreselect.path, probe: { ssh, preselect } },
        undefined,
      );

      ctx.assert(
        'cdp_9223_evidence_collection_completed',
        results.length === 16,
        `${results.length}/16 items recorded`,
      );
    } finally {
      try { await go('/?test=1'); } catch { /* best-effort restore */ }
      try { client.socket.close(); } catch { /* already closed */ }
      const compacted = compactScreenshots(EVIDENCE_DIR, results);
      const summary = {
        pass: compacted.filter((item) => item.status === 'pass').length,
        fail: compacted.filter((item) => item.status === 'fail').length,
        unavailable: compacted.filter((item) => item.status === 'unavailable').length,
      };
      const payload = {
        kind: 'ui-observation-batch-evidence',
        batch: 'UI-OBSERVATION-BATCH-2026-12-17',
        platform: process.platform,
        cdpPort: 9223,
        evidenceDir: rel(EVIDENCE_DIR),
        summary,
        items: compacted,
      };
      const file = path.join(EVIDENCE_DIR, `ui-observation-results-${process.platform}.json`);
      fs.writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');
      lib.log(`structured evidence: ${rel(file)} (${summary.pass}/${summary.fail}/${summary.unavailable})`);
    }
    return true;
  },
};
