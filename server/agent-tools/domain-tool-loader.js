'use strict';

/**
 * agent-tools/domain-tool-loader.js — full 档领域工具按需展开（核心常驻 + 领域包延迟加载）
 *
 * 目标：默认 full 档下避免每轮向 LLM 全量发送 104 个工具（~62K 字符）。
 * 仅在已经过所有权限/可用性/策略过滤（resolveToolDefsForContext / toolPolicy /
 * runtime-policy）的 allowedDefs 集合内部做可见性折叠：
 *   - 核心通用工具（workspace/agent-orchestration/session/web/knowledge/skill/
 *     workflow/worktree/read_image + 已连接 MCP 投影）首轮常驻；
 *   - 11 个专业领域包默认折叠，可通过上下文/用户意图零延迟预激活，或由模型调用
 *     R0 只读元工具 `petri_enable_tool_domain` 在运行内动态展开（下一轮生效）。
 *
 * 安全不变量：展开集合恒为 allowedDefs 的子集，绝不绕过 accessMode/toolPolicy/toolDeny。
 * 审计逃生开关：PETRI_TOOL_DEFS_FULL=1 或 PETRI_TOOL_DEFERRED_DOMAINS=0 全量直发。
 */

const { DOMAIN_TOOL_DEFS } = require('./tool-defs');
const { toProviderToolName } = require('../../vendor/kernel/agent/provider-tool-names.js');
const { TOOL_CONTRACT_VERSION: CONTRACT_VERSION } = require('../../libs/libcore/schema-versions');

const DEFERRED_DOMAIN_TOOL_NAME = 'petri_enable_tool_domain';

// read_image 位于 tool-defs/browser.js，但属于通用视觉能力，首轮保持常驻。
const ALWAYS_ON_TOOL_NAMES = new Set(['read_image']);

const DEFERRED_DOMAINS = Object.freeze({
  model3d: Object.freeze({
    summary: '3D建模/Blender/CAD校验渲染导出与BOM',
    pattern: /\b(model3d|blender|cad|stl|glb|gltf|obj|fbx|mesh|3d|bom)\b|建模|三维|模型文件|渲染视图/i,
  }),
  browser: Object.freeze({
    summary: '浏览器自动化、页面抓取与音视频转写朗读合成',
    pattern: /\b(browser|cdp|webpage|playwright|tts|asr|audio|video|ffmpeg|mp4|mp3|wav)\b|浏览器|打开网页|抓取网页|视频|音频|录音|转写|朗读|配音|合成视频/i,
  }),
  result: Object.freeze({
    summary: '结果产物修订、变更集比对采纳与选区分析',
    pattern: /\b(changeset|result_edit|result_studio|artifact_revision|enrichment)\b|变更集|产物修订|结果区|修订历史|选区分析/i,
  }),
  computer: Object.freeze({
    summary: '桌面GUI快照、点击、键入、滚屏与截屏',
    pattern: /\b(computer_use|screenshot|gui|desktop)\b|桌面操控|截屏|点屏幕|点窗口|模拟点击|键入/i,
  }),
  generate: Object.freeze({
    summary: '生成图片、视频、3D模型与HTML页面',
    pattern: /\b(generate[._](image|video|model3d|html)|seedream|seedance)\b|生图|画一张|画个图|生成图片|生成视频|生成模型|生成\s*html/i,
  }),
  svg: Object.freeze({
    summary: 'SVG矢量图检查与编辑',
    pattern: /\b(svg|vector)\b|矢量图/i,
  }),
  godot: Object.freeze({
    summary: 'Godot场景编辑与运行',
    pattern: /\b(godot|tscn|gdscript)\b/i,
  }),
  resident: Object.freeze({
    summary: '常驻后台任务创建与查询',
    pattern: /\b(resident_task|daemon)\b|常驻任务|后台常驻/i,
  }),
  notebook: Object.freeze({
    summary: 'Jupyter .ipynb单元格编辑',
    pattern: /\b(ipynb|jupyter|notebook)\b/i,
  }),
  remote: Object.freeze({
    summary: '跨节点Petri联邦委托与节点列表',
    pattern: /\b(federation|petri_node|delegate_to_petri_node)\b|联邦节点|远端节点/i,
  }),
  mcp: Object.freeze({
    summary: '第三方MCP Server OAuth认证',
    pattern: /\b(mcp_authenticate|oauth)\b|mcp\s*认证|mcp\s*授权/i,
  }),
});

/** @type {Map<string, string>|null} */
let _toolToDomain = null;

function getToolToDomainMap() {
  if (_toolToDomain) return _toolToDomain;
  const map = new Map();
  for (const [domain, defs] of Object.entries(DOMAIN_TOOL_DEFS || {})) {
    if (!Array.isArray(defs)) continue;
    for (const def of defs) {
      const rawName = def && def.function && def.function.name;
      if (!rawName) continue;
      map.set(rawName, domain);
      const projected = toProviderToolName(rawName);
      if (projected && projected !== rawName) map.set(projected, domain);
    }
  }
  _toolToDomain = map;
  return map;
}

function domainOfTool(name) {
  if (!name || typeof name !== 'string') return null;
  if (ALWAYS_ON_TOOL_NAMES.has(name)) return null;
  const domain = getToolToDomainMap().get(name);
  return domain && Object.prototype.hasOwnProperty.call(DEFERRED_DOMAINS, domain) ? domain : null;
}

function buildEnableToolDefinition(remainingEntries) {
  const keys = remainingEntries.map(([domain]) => domain);
  const catalog = remainingEntries
    .map(([domain, defs]) => `${domain}(${defs.length}):${DEFERRED_DOMAINS[domain].summary}`)
    .join('；');
  return {
    type: 'function',
    function: {
      name: DEFERRED_DOMAIN_TOOL_NAME,
      description: `按需展开尚未加载的专业领域工具（只读元工具，展开后下一轮即可调用）。当前可展开域：${catalog}`,
      parameters: {
        type: 'object',
        properties: {
          domains: {
            type: 'array',
            items: { type: 'string', enum: keys },
            description: '要展开的领域名列表（可一次展开多个）',
          },
          query: {
            type: 'string',
            description: '可选：按关键词检索未展开领域中的工具名与说明（只查不展开）',
          },
        },
      },
    },
  };
}

function buildPassthroughSurface(allowedDefs) {
  const list = Array.isArray(allowedDefs) ? allowedDefs : [];
  let cachedNames = null;
  let cachedTokens = null;
  return {
    enabled: false,
    getActiveTools: () => list,
    getActiveToolNames: () => {
      if (!cachedNames) {
        cachedNames = new Set(
          list.map((d) => d && ((d.function && d.function.name) || d.name)).filter((n) => typeof n === 'string' && n),
        );
      }
      return cachedNames;
    },
    getActiveToolsTokens: (countTokensFn) => {
      if (cachedTokens === null) {
        try { cachedTokens = list.length > 0 ? countTokensFn(JSON.stringify(list)) : 0; } catch { cachedTokens = 0; }
      }
      return cachedTokens;
    },
    activateDomains: () => ({
      ok: true,
      activated: [],
      alreadyActive: [],
      unknown: [],
      tools: [],
      remainingDeferred: [],
      message: '当前会话允许的工具已全部展开。',
    }),
    noteToolCalled: () => false,
    snapshot: () => ({
      enabled: false,
      totalAllowed: list.length,
      activeCount: list.length,
      deferredCount: 0,
      preActivated: [],
      deferredDomains: [],
    }),
  };
}

/**
 * 为单次 agent run 创建延迟展开工具面（核心常驻 + 领域包按需展开）。
 *
 * @param {Array<object>} allowedDefs - 已通过所有权限/可用性/策略过滤的工具 schema
 * @param {object} [options]
 * @param {object} [options.context] - 请求上下文
 * @param {string} [options.userText] - 最近一条用户输入（用于零延迟关键词预激活）
 * @param {boolean} [options.enabled] - false 时强制直通
 */
function createDeferredToolSurface(allowedDefs, options = {}) {
  const list = Array.isArray(allowedDefs) ? allowedDefs : [];
  const context = options && options.context;
  const envDisabled = process.env.PETRI_TOOL_DEFS_FULL === '1' || process.env.PETRI_TOOL_DEFERRED_DOMAINS === '0';
  if (envDisabled || options.enabled === false || (context && context.deferredDomains === false) || list.length === 0) {
    return buildPassthroughSurface(list);
  }

  /** @type {Map<string, Array<object>>} */
  const deferredByDomain = new Map();
  for (const def of list) {
    const name = def && def.function && def.function.name;
    const domain = domainOfTool(name);
    if (!domain) continue;
    if (!deferredByDomain.has(domain)) deferredByDomain.set(domain, []);
    deferredByDomain.get(domain).push(def);
  }

  if (deferredByDomain.size === 0) return buildPassthroughSurface(list);

  const activated = new Set();
  const hasResultContext = Boolean(context && (context.resultContextBound || context.resultStudioContext || context.resultContext));
  if (hasResultContext && deferredByDomain.has('result')) activated.add('result');
  if (context && Array.isArray(context.activeToolDomains)) {
    for (const d of context.activeToolDomains) {
      if (deferredByDomain.has(d)) activated.add(d);
    }
  }
  const userText = typeof options.userText === 'string' ? options.userText : '';
  if (userText.trim()) {
    for (const domain of deferredByDomain.keys()) {
      const cfg = DEFERRED_DOMAINS[domain];
      if (cfg && cfg.pattern.test(userText)) activated.add(domain);
    }
  }
  const preActivated = [...activated];

  let version = 0;
  let cachedVersion = -1;
  let cachedTools = null;
  let cachedNames = null;
  let cachedTokensVersion = -1;
  let cachedTokens = 0;

  function remainingEntries() {
    const out = [];
    for (const [domain, defs] of deferredByDomain.entries()) {
      if (!activated.has(domain)) out.push([domain, defs]);
    }
    return out;
  }

  function rebuildIfNeeded() {
    if (cachedVersion === version && cachedTools) return;
    const active = list.filter((def) => {
      const name = def && def.function && def.function.name;
      const domain = domainOfTool(name);
      return !domain || activated.has(domain);
    });
    const remaining = remainingEntries();
    if (remaining.length > 0) active.push(buildEnableToolDefinition(remaining));
    cachedTools = active;
    cachedNames = new Set(
      active.map((d) => d && ((d.function && d.function.name) || d.name)).filter((n) => typeof n === 'string' && n),
    );
    cachedVersion = version;
  }

  return {
    enabled: true,
    getActiveTools() {
      rebuildIfNeeded();
      return cachedTools;
    },
    getActiveToolNames() {
      rebuildIfNeeded();
      return cachedNames;
    },
    getActiveToolsTokens(countTokensFn) {
      rebuildIfNeeded();
      if (cachedTokensVersion !== version) {
        try { cachedTokens = cachedTools.length > 0 ? countTokensFn(JSON.stringify(cachedTools)) : 0; } catch { cachedTokens = 0; }
        cachedTokensVersion = version;
      }
      return cachedTokens;
    },
    activateDomains(rawDomains, rawQuery) {
      const requested = Array.isArray(rawDomains)
        ? rawDomains.map((d) => String(d || '').trim()).filter(Boolean)
        : (typeof rawDomains === 'string' && rawDomains.trim() ? [rawDomains.trim()] : []);
      const query = typeof rawQuery === 'string' ? rawQuery.trim().toLowerCase() : '';
      const newlyActivated = [];
      const alreadyActive = [];
      const unknown = [];
      const unlockedTools = [];

      for (const domain of requested) {
        if (!deferredByDomain.has(domain)) {
          unknown.push(domain);
          continue;
        }
        if (activated.has(domain)) {
          alreadyActive.push(domain);
          continue;
        }
        activated.add(domain);
        newlyActivated.push(domain);
        for (const def of deferredByDomain.get(domain)) {
          const n = def && def.function && def.function.name;
          if (n) unlockedTools.push(n);
        }
      }
      if (newlyActivated.length > 0) version += 1;

      let matches;
      if (query) {
        matches = [];
        for (const [domain, defs] of remainingEntries()) {
          for (const def of defs) {
            const n = (def && def.function && def.function.name) || '';
            const desc = (def && def.function && def.function.description) || '';
            if (n.toLowerCase().includes(query) || desc.toLowerCase().includes(query) || domain.includes(query)) {
              matches.push({ domain, name: n, description: desc.slice(0, 120) });
            }
          }
        }
      }

      const remainingDeferred = remainingEntries().map(([d]) => d);
      const parts = [];
      if (newlyActivated.length > 0) {
        parts.push(`已展开 ${newlyActivated.join('、')} 域共 ${unlockedTools.length} 个工具（${unlockedTools.join(', ')}），下一轮可直接调用。`);
      }
      if (alreadyActive.length > 0) parts.push(`${alreadyActive.join('、')} 域已处于展开状态。`);
      if (unknown.length > 0) parts.push(`当前上下文不可展开域：${unknown.join('、')}。`);
      if (matches) parts.push(`关键词「${query}」匹配 ${matches.length} 个未展开工具。`);
      if (parts.length === 0) parts.push(`当前可展开域：${remainingDeferred.join('、') || '无'}。`);

      return {
        ok: true,
        activated: newlyActivated,
        alreadyActive,
        unknown,
        tools: unlockedTools,
        remainingDeferred,
        ...(matches ? { matches } : {}),
        message: parts.join(' '),
      };
    },
    noteToolCalled(name) {
      const domain = domainOfTool(name);
      if (domain && deferredByDomain.has(domain) && !activated.has(domain)) {
        activated.add(domain);
        version += 1;
        return true;
      }
      return false;
    },
    snapshot() {
      rebuildIfNeeded();
      const remaining = remainingEntries();
      const deferredCount = remaining.reduce((sum, [, defs]) => sum + defs.length, 0);
      return {
        enabled: true,
        totalAllowed: list.length,
        activeCount: cachedTools.length,
        deferredCount,
        preActivated: [...preActivated],
        deferredDomains: remaining.map(([d]) => d),
      };
    },
  };
}

const STATIC_ENABLE_ENTRY = Object.freeze({
  definition: Object.freeze({
    type: 'function',
    function: Object.freeze({
      name: DEFERRED_DOMAIN_TOOL_NAME,
      description: '按需展开尚未加载的专业领域工具（只读元工具，展开后下一轮即可调用）。',
      parameters: Object.freeze({
        type: 'object',
        properties: Object.freeze({
          domains: Object.freeze({
            type: 'array',
            items: Object.freeze({ type: 'string' }),
            description: '要展开的领域名列表',
          }),
          query: Object.freeze({
            type: 'string',
            description: '按关键词搜索未展开领域工具',
          }),
        }),
      }),
    }),
  }),
  contract: Object.freeze({
    contractVersion: CONTRACT_VERSION,
    category: 'retrieval',
    sideEffect: 'none',
    riskTier: 'R0',
    resources: Object.freeze([]),
    estimatedDurationMs: 50,
    cancellable: false,
  }),
  handler: async (args, ctx) => {
    const surface = ctx && ctx.toolSurface;
    if (!surface || typeof surface.activateDomains !== 'function') {
      return {
        ok: true,
        activated: [],
        alreadyActive: [],
        unknown: [],
        tools: [],
        remainingDeferred: [],
        message: '当前会话允许的工具已全部展开。',
      };
    }
    return surface.activateDomains(args && args.domains, args && args.query);
  },
});

function getDeferredDomainToolEntry() {
  return STATIC_ENABLE_ENTRY;
}

module.exports = {
  DEFERRED_DOMAIN_TOOL_NAME,
  DEFERRED_DOMAINS,
  ALWAYS_ON_TOOL_NAMES,
  domainOfTool,
  createDeferredToolSurface,
  getDeferredDomainToolEntry,
};
