/**
 * routes/ai-settings-api.js — AI 设置 HTTP 路由（桌面版）
 *
 * 前端通过这些端点读写 AI 配置（API key、provider 选择）。
 * Web 版也可以用（但 key 来源不同：web 版走 env，桌面版走用户设置文件）。
 */

const express = require('express');
const { getAiSettings, saveAiSettings, testApiKey, getChatProviderName, getEmbedProviderName, getGenerationDefaults, saveGenerationDefaults } = require('../helpers/model/ai-settings');

/**
 * UI-696 — 模型菜单快捷面只送兼容快照 chat_model_presets 时，把窗口同步进
 * 权威的 model_profiles（token 预算/裁剪实际读它），同时把同一窗口写回兼容快照，
 * 避免读 presets 的消费者看到旧值（第二真相漂移）。不整坨替换快照，
 * 每模型其它偏好一律沿用 current。设置页同时送两份时原样返回，行为不变。
 * BLOCK-456 — 快捷面送的是 choice id（profileId::model）：解绑定后写模型级
 * modelPreferences[model]（contextWindow / thinkingLevel），渠道 fallback 不被
 * 污染；裸 id 的 legacy 调用方仍写渠道级字段。修展开态裸 id 恒 miss 的静默丢写。
 * 与当前解析值相同的写入是 no-op：不物化 fallback 为显式覆写（否则渠道级
 * 后续调整被旧值钉死），也避免全量 presets POST 把每个模型的兜底值批量落盘。
 */
function applyModelProfilePreferenceWrites(current, incoming, writes) {
  const patch = { ...incoming };
  const {
    resolveModelContextWindow, resolveModelThinkingDefault,
  } = require('../../vendor/kernel/model/model-profile.js');
  patch.model_profiles = (current.model_profiles || []).map((profile) => {
    let next = profile;
    for (const write of writes) {
      if (write.binding.profileId !== profile.id) continue;
      if (write.binding.model) {
        const prefs = { ...(next.modelPreferences || {}) };
        const entry = { ...(prefs[write.binding.model] || {}) };
        let changed = false;
        if (write.window !== undefined && resolveModelContextWindow(next, write.binding.model) !== write.window) {
          entry.contextWindow = write.window;
          changed = true;
        }
        if (write.thinking !== undefined && resolveModelThinkingDefault(next, write.binding.model) !== write.thinking) {
          entry.thinkingLevel = write.thinking;
          changed = true;
        }
        if (!changed) continue;
        prefs[write.binding.model] = entry;
        next = { ...next, modelPreferences: prefs };
      } else {
        if (write.window !== undefined && resolveModelContextWindow(next) !== write.window) {
          next = { ...next, contextWindow: write.window };
        }
        if (write.thinking !== undefined && resolveModelThinkingDefault(next) !== write.thinking) {
          next = { ...next, defaultThinkingLevel: write.thinking };
        }
      }
    }
    return next;
  });
  const profileById = new Map(patch.model_profiles.map((profile) => [profile.id, profile]));
  patch.chat_model_presets = (current.chat_model_presets || []).map((preset) => {
    const profile = profileById.get(String(preset.id));
    // Match by profileId (not rawId='profileId::model'), only syncing when the write targets
    // the channel fallback or the preset's active model.
    const write = writes.find((entry) => (
      entry.binding.profileId === String(preset.id)
      && (!entry.binding.model || entry.binding.model === (profile?.model || preset.model))
    ));
    if (!write) return preset;
    return {
      ...preset,
      ...(write.window !== undefined ? { contextWindow: write.window } : {}),
      ...(write.thinking !== undefined ? { defaultThinkingLevel: write.thinking } : {}),
    };
  });
  return patch;
}

function syncPresetContextWindow(current, incoming) {
  const { parseModelBinding, THINKING_LEVELS } = require('../../vendor/kernel/model/model-profile.js');
  if (incoming.model_profile_patch && typeof incoming.model_profile_patch === 'object' && !Array.isArray(incoming.model_profile_patch)) {
    const raw = incoming.model_profile_patch;
    const profileId = String(raw.profileId || '').trim();
    const model = typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : undefined;
    const windowVal = typeof raw.contextWindow === 'number' && raw.contextWindow > 0 ? Math.round(raw.contextWindow) : undefined;
    const thinking = THINKING_LEVELS.includes(raw.defaultThinkingLevel) ? raw.defaultThinkingLevel : undefined;
    const { model_profile_patch: _ignored, ...rest } = incoming;
    if (!profileId || (windowVal === undefined && thinking === undefined)) return rest;
    return applyModelProfilePreferenceWrites(current, rest, [{
      rawId: profileId,
      binding: { profileId, model },
      window: windowVal,
      thinking,
    }]);
  }
  const patch = { ...incoming };
  if (!Array.isArray(incoming.chat_model_presets) || Array.isArray(incoming.model_profiles)) return patch;
  const writes = incoming.chat_model_presets
    .filter((preset) => preset && typeof preset === 'object' && preset.id)
    .map((preset) => ({
      rawId: String(preset.id),
      binding: parseModelBinding(String(preset.id)),
      window: typeof preset.contextWindow === 'number' && preset.contextWindow > 0
        ? Math.round(preset.contextWindow) : undefined,
      thinking: THINKING_LEVELS.includes(preset.defaultThinkingLevel) ? preset.defaultThinkingLevel : undefined,
    }))
    .filter((write) => write.window !== undefined || write.thinking !== undefined);
  return applyModelProfilePreferenceWrites(current, patch, writes);
}

/**
 * BLOCK-150 加映 — vision 角色是否可用（档位在场且凭据可解析）。
 * 前端据此对图片输入做前置阻断（未配置时贴图/拖图即提示，替代后置 vision_failed）。
 * getCredential 可注入（测试）；生产走 model-gateway 同源解析（credential store 显式配置唯一来源，env 兜底已移除）。
 */
function computeVisionConfigured(settings, getCredentialFn) {
  try {
    if (typeof getCredentialFn !== 'function') {
      // 延迟 require：避免测试环境拉起完整 gateway 装配
       
      getCredentialFn = require('../helpers/model/model-gateway').getCredential;
    }
    const bindings = settings.model_role_bindings || {};
    const profiles = settings.model_profiles || [];
    // BLOCK-455 — vision 绑定支持 渠道::模型 对，按 profileId 查档案。
    const { parseModelBinding } = require('../../vendor/kernel/model/model-profile.js');
    const visionBinding = parseModelBinding(bindings.vision);
    const profile = profiles.find((p) => p.id === visionBinding.profileId)
      || profiles.find((p) => (p.roles || []).includes('vision'));
    if (!profile) return false;
    return !!getCredentialFn(profile.credentialRef, profile);
  } catch {
    return false;
  }
}

function registerAiSettingsRoutes(app) {
  // BLOCK-259 D1 — 模型计价表（单一源=ai-usage 的 AI_PRICING；选择器只读展示）。
  // 延迟 require：避免路由注册期触发 ai_usage 建表/连接。
  // BLOCK-264（C-37）— 进程内缓存（表为静态常量，无失效源；重启即新读）。
  let pricingCache = null;
  app.get('/api/ai/pricing', (_req, res) => {
    if (!pricingCache) {
      const { AI_PRICING } = require('../helpers/model/ai-usage');
      pricingCache = { ...AI_PRICING };
    }
    res.json({ status: 'ok', pricing: pricingCache, cached: true });
  });

  // BLOCK-264（C-37）— 模型选择器权限来源（model-access 族；读投影 + 校验写）。
  app.get('/api/ai/model-access', (_req, res) => {
    const modelAccess = require('../helpers/model/model-access');
    const store = modelAccess.readStore();
    res.json({
      status: 'ok',
      mode: store.allowedModels.length > 0 ? 'allowlist' : 'open',
      allowedModels: store.allowedModels,
      reasonNotes: store.reasonNotes,
    });
  });
  app.put('/api/ai/model-access', express.json(), (req, res) => {
    const modelAccess = require('../helpers/model/model-access');
    const saved = modelAccess.saveModelAccess(req.body || {});
    if (!saved.ok) return res.status(400).json({ status: 'error', error: saved.error, diagnostics: saved.diagnostics });
    const store = modelAccess.readStore();
    return res.json({
      status: 'ok',
      mode: store.allowedModels.length > 0 ? 'allowlist' : 'open',
      allowedModels: store.allowedModels,
      reasonNotes: store.reasonNotes,
    });
  });

  // 获取当前 AI 设置。密钥已与普通设置分离，因此这里不会出现明文 key。
  app.get('/api/ai/settings', (req, res) => {    const settings = getAiSettings();
    res.json({
      status: 'ok',
      settings: {
        ...settings,
        chat_provider: getChatProviderName(),
        embed_provider: getEmbedProviderName(),
        vision_configured: computeVisionConfigured(settings),
      },
    });
  });

  // 保存 AI 设置
  app.post('/api/ai/settings', express.json(), (req, res) => {
    const incoming = req.body || {};
    const current = getAiSettings();
    const patch = syncPresetContextWindow(current, incoming);
    const saved = saveAiSettings({ ...current, ...patch });
    // BLOCK-203 W4a P6 — 被丢弃的未知顶层键要看得见（白名单过滤不静默）
    res.json({ status: 'ok', ...(saved && saved.dropped && saved.dropped.length ? { diagnostics: saved.dropped } : {}) });
  });

  // 测试 API key 连通性
  // BLOCK-172 CP-7 — 生成参数全局缺省（temperature/maxTokens；env 覆盖优先）。
  app.get('/api/ai/generation-defaults', (req, res) => {
    try {
      // 试用反馈③深化：GET 回传文件原始 intentPreset（覆盖档），其余字段沿用原 sanitized 视图
      const generation = { ...getGenerationDefaults() };
      const storedGeneration = getAiSettings() && getAiSettings().generation;
      if (storedGeneration && typeof storedGeneration.intentPreset === 'string') {
        generation.intentPreset = storedGeneration.intentPreset;
      }
      return res.json({ status: 'ok', generation });
    } catch (e) {
      return res.status(500).json({ status: 'error', error: e.message });
    }
  });

  app.put('/api/ai/generation-defaults', express.json(), (req, res) => {
    try {
      const generation = saveGenerationDefaults(req.body || {});
      return res.json({ status: 'ok', generation });
    } catch (e) {
      // BLOCK-199 P3 — 写侧守卫拒绝是用户输入问题（400 + 结构化诊断），不是服务器故障。
      if (e && e.code === 'config_value_rejected') {
        return res.status(400).json({ status: 'error', error: e.code, diagnostics: e.diagnostics || [] });
      }
      return res.status(500).json({ status: 'error', error: e.message });
    }
  });

  // BLOCK-200 P2 — 推理档位（默认档/Anthropic 预算/逐协议映射）读写面。
  // 与 generation-defaults 同一文件同一写入者，故挂在本模块而非另起 route 文件。
  app.get('/api/ai/reasoning-defaults', (req, res) => {
    try {
      return res.json({ status: 'ok', reasoning: require('../helpers/config/reasoning-config').getReasoningSnapshot() });
    } catch (e) {
      return res.status(500).json({ status: 'error', error: e.message });
    }
  });

  app.put('/api/ai/reasoning-defaults', express.json({ limit: '8kb' }), (req, res) => {
    try {
      const snapshot = require('../helpers/config/reasoning-config').saveReasoning(req.body || {});
      return res.json({ status: 'ok', reasoning: snapshot });
    } catch (e) {
      if (e && e.code === 'config_value_rejected') {
        return res.status(400).json({ status: 'error', error: e.code, diagnostics: e.diagnostics || [] });
      }
      return res.status(500).json({ status: 'error', error: e.message });
    }
  });

  app.post('/api/ai/settings/test', express.json(), async (req, res) => {
    const { provider, profile, apiKey } = req.body || {};
    if (!provider && !profile) {
      return res.status(400).json({ ok: false, message: '缺少模型配置' });
    }
    const result = await testApiKey(profile || provider, apiKey);
    res.json(result);
  });

  // BLOCK-160 W2 P2（ORC-1）— 用户 Agent 规则 CRUD（rules.json 持久化，
  // 拦截器经 helper 缓存读取；整单 PUT + 单条 DELETE，校验在 helper saveUserRules）
  app.get('/api/ai/agent-rules', (req, res) => {
    try {
      const rules = require('../helpers/agent/agent-user-rules').loadUserRules();
      res.json({ status: 'ok', rules });
    } catch (error) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.put('/api/ai/agent-rules', express.json(), (req, res) => {
    try {
      const result = require('../helpers/agent/agent-user-rules').saveUserRules(
        Array.isArray(req.body && req.body.rules) ? req.body.rules : []
      );
      if (!result.ok) {
        res.status(400).json({ status: 'error', error: result.error });
        return;
      }
      res.json({ status: 'ok', count: result.count });
    } catch (error) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.delete('/api/ai/agent-rules/:id', (req, res) => {
    try {
      const helper = require('../helpers/agent/agent-user-rules');
      const remaining = helper.loadUserRules().filter((r) => r.id !== req.params.id);
      const result = helper.saveUserRules(remaining);
      if (!result.ok) {
        res.status(400).json({ status: 'error', error: result.error });
        return;
      }
      res.json({ status: 'ok', count: result.count });
    } catch (error) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  // BLOCK-244 Q1-REM — 逐工具审批策略（A1/A8）：allow/ask/deny。
  // 读侧附静态工具清单（名称/描述/合同摘要），供设置页搜索与逐工具编辑。
  // W2-01（审查 8.4）：清单与响应统一用规范名（generate.image 而非 provider 投影名
  // generate_image）——此前按投影名列出并落盘，执行侧按规范名查，错配即回落 allow
  // （逐工具审批静默失效，category/sideEffect/riskTier 也因查不到合同而为 null）。
  app.post('/api/ai/tool-approval-policy/revoke-reads', (req, res) => {
    if (!req.user?.id) return res.status(401).json({ error: 'unauthorized' });
    const count = require('../helpers/approval/remembered-reads').revokeAll(req.user.id);
    return res.json({ ok: true, count });
  });

  app.get('/api/ai/tool-approval-policy', (req, res) => {
    try {
      const helper = require('../helpers/approval/tool-approval-policy');
      const registry = require('../agent-tools/registry');
      const providerNames = require('../../vendor/kernel/agent/provider-tool-names.js');
      const store = helper.readStore();
      const tools = registry.getProviderToolDefs().map((definition) => {
        const projected = definition && definition.function ? definition.function.name : '';
        const name = providerNames.fromProviderToolName(projected);
        const contract = registry.getToolContract(name);
        return {
          name,
          description: String((definition && definition.function && definition.function.description) || '').slice(0, 300),
          category: contract ? contract.category : null,
          sideEffect: contract ? contract.sideEffect : null,
          riskTier: contract ? contract.riskTier : null,
        };
      }).filter((tool) => tool.name).sort((a, b) => a.name.localeCompare(b.name));
      res.json({ status: 'ok', modes: helper.canonicalModes(store), tools });
    } catch (error) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.put('/api/ai/tool-approval-policy', express.json(), (req, res) => {
    try {
      const helper = require('../helpers/approval/tool-approval-policy');
      const providerNames = require('../../vendor/kernel/agent/provider-tool-names.js');
      const body = req.body || {};
      // W2-01：写入键归一为规范名（兼容旧前端/遗留投影名），存量 provider 形键由
      // modeFor 的双向映射兜底读取。
      const rawModes = Array.isArray(body.modes) ? body.modes : [];
      const modes = rawModes.map((entry) => ({
        name: providerNames.fromProviderToolName(String((entry && entry.name) || '')),
        mode: entry && entry.mode,
      }));
      const probe = helper.validateModes(modes);
      if (!probe.ok) {
        res.status(400).json({ status: 'error', error: 'policy_rejected', diagnostics: probe.diagnostics });
        return;
      }
      const result = helper.writeStore({ version: helper.VERSION, tools: probe.modes });
      if (!result.ok) {
        res.status(400).json({ status: 'error', error: result.error, diagnostics: result.diagnostics || [] });
        return;
      }
      res.json({ status: 'ok', count: Object.keys(probe.modes).length, modes: probe.modes });
    } catch (error) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  // BLOCK-324 原因码 taxonomy — 词表出口：封闭 REASONS 注册表（code/category/template）。
  app.get('/api/ai/reason-codes', (req, res) => {
    try {
      const registry = require('../helpers/decision/reason-codes');
      res.json({ status: 'ok', categories: registry.REASON_CATEGORIES, reasons: registry.listReasonCodes() });
    } catch (error) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  // BLOCK-323 放权坡道 — 观察复盘面：未复盘观察分组 + 近期自动放行 + 规则变更留痕。
  // 诚实状态公理：unreviewedCount === unreviewed.length 的聚合来源同表同查询。
  app.get('/api/ai/policy-observations', async (req, res) => {
    try {
      const store = require('../helpers/approval/policy-observation-store');
      const [unreviewed, autoAllow, policyChanges, unreviewedCount] = await Promise.all([
        store.listUnreviewed(),
        store.listAutoAllow(20),
        store.listPolicyChanges(20),
        store.unreviewedCount(),
      ]);
      res.json({ status: 'ok', unreviewed, autoAllow, policyChanges, unreviewedCount });
    } catch (error) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.post('/api/ai/policy-observations/review', express.json(), async (req, res) => {
    try {
      const store = require('../helpers/approval/policy-observation-store');
      const body = req.body || {};
      // BLOCK-337 P7③ — decision: 'misfire' 让账本桥把该行命中计为误拦（降级数据源）
      const result = await store.markReviewed({ ids: body.ids, all: body.all === true, decision: body.decision });
      if (!result.ok) {
        res.status(400).json({ status: 'error', error: 'review_input_invalid' });
        return;
      }
      res.json({ status: 'ok', updated: result.updated || 0 });
    } catch (error) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });
}

module.exports = { registerAiSettingsRoutes, computeVisionConfigured, syncPresetContextWindow };
