'use strict';

const fs = require('node:fs');
const path = require('node:path');
const thresholds = require('./decision-thresholds');
// BLOCK-199 P2 — 启用档优先级取配置 schema 单源（阈值/gates 的数值与证据仍归 decision-thresholds）。
const { resolve: resolveConfigLayers, resolveEnvEntry } = require('../../../vendor/shared-config/config-schema.js');
// W7-05 — 决策模型 apiKey 走凭据库（与 ai-settings 同一ai-credentials.json/加密单源）。
const { createCredentialStore, normalizeProvider } = require('../config/credential-store');

const POINT_FAMILY = 'decision-points';
const DECISION_CREDENTIAL_PROVIDER = normalizeProvider('decision');

/**
 * helpers/decision-config.js — BLOCK-116 P4 决策配置中心（运行时真相，持久化 dev data 目录 .petri-dev-user-data/data；2026-12-22 ROOT-LAYOUT 移除根 data/）。
 *
 * 契约（plan §P4）：
 *  - 五个运行时接点：enabled/threshold 可经配置文件调整；校准默认来自 decision-thresholds。
 *  - 优先级（BLOCK-211 C-32 清偿后，与实现一致）：`env='0'` 强制关（杀开关，最高，永不违逆）
 *    > 文件 `enabled` > **`env='1'` 仅作首载种子**（文件没有该键时才生效）> 注册表默认。
 *    也就是说 **设置页显式关掉的接点，不会被残留的 `PETRI_JEV_*=1` 重新打开**——
 *    此前实现是 `env 优先`，与这段注释相反（C-32），现已按注释语义修正。
 *  - 读不落盘（缺文件返回内存种子）；只有 setPointConfig 落盘——测试/只读路径零副作用。
 *  - 只覆盖五个运行时接点；failure-triage/test-suggest 为 CLI 工具不参与。
 */

const RUNTIME_POINTS = {
  'topic-shift': { label: '话题漂移判断', enabledDefault: true, envKey: 'PETRI_JEV_TOPIC_SHIFT' },
  'knowledge-guard': { label: '知识库二跳守卫', enabledDefault: false, envKey: 'PETRI_JEV_KNOWLEDGE_GUARD' },
  'marker-celltype': { label: 'marker→细胞类型判别', enabledDefault: false, envKey: 'PETRI_JEV_MARKER_GUARD' },
  'intent-route': { label: 'copilot 意图路由', enabledDefault: false, envKey: 'PETRI_JEV_INTENT_ROUTE' },
  // BLOCK-173 CP-10 — 转正：defaultOn=true（无 stored/env 配置时默认启用）。
  // env '0' 杀开关与设置页显式关仍最高优先。
  'tool-route': { label: '工具两跳预路由', enabledDefault: false, defaultOn: true, envKey: 'PETRI_JEV_TOOL_ROUTE' },
  // BLOCK-199 P4② — report-guard 此前是注册表外的隐藏开关（只能靠 env 且设置页不可见不可持久化）。
  // 纳入后语义不变：enabledDefault=false（默认零出站零行为变化），env 0/1 照旧，多出的能力是设置页可显式开并落盘。
  'report-guard': { label: '子智能体汇报门（P2 试点）', enabledDefault: false, envKey: 'PETRI_JEV_REPORT_GUARD' },
  // item88 工作台：默认 off，项目粒度灰度另由 wb_project_settings 决定；关 flag 零残留。
  'workbench': { label: '项目工作台（第一波地基）', enabledDefault: false, envKey: 'PETRI_WORKBENCH' },
};

/** 仅取自有可枚举键（外部输入键名不触发原型链读取）。 */
function ownValue(obj, key) {
  return Object.entries(obj && typeof obj === 'object' ? obj : {}).find(([k]) => k === key)?.[1];
}

function configPath() {
  const base = process.env.PETRI_DECISION_CONFIG_PATH
    || path.join(process.env.PETRI_LOCAL_DATA_DIR || process.env.LOCAL_DATA_DIR || path.join(process.cwd(), '.petri-dev-user-data', 'data'), 'decision-config.json');
  return base;
}

// W7-05 — 凭据库与配置同目录（生产=dataDir/ai-credentials.json，与 ai-settings 同文件；
// 测试/自定义 PETRI_DECISION_CONFIG_PATH=其目录，天然隔离）。每次取时构造，
// 不缓存模块级实例——PETRI_DECISION_CONFIG_PATH/PETRI_LOCAL_DATA_DIR 会在单测里切换。
function decisionCredentialStore() {
  return createCredentialStore({ settingsDir: path.dirname(configPath()) });
}

/** 持久化 provider 元数据（无 key 字段；mode 0600 与凭据库同档）。 */
function persistDoc(doc) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  require('../../../vendor/std/atomic-file').atomicWriteJson(configPath(), doc, { trailingNewline: true, mode: 0o600 }); // W5-03 原子写单源
}

function envValue(envKey) {
  const v = ownValue(process.env, envKey);
  if (v === '0') return 'off';
  if (v === '1') return 'on';
  return undefined;
}

/** 内存种子（env='1' 沿用现状；否则校准默认）。读路径不落盘。 */
function seedDoc() {
  const entries = [];
  for (const [point, meta] of Object.entries(RUNTIME_POINTS)) {
    const registry = ownValue(thresholds, point);
    entries.push([point, {
      // BLOCK-173 CP-10 — seedDoc 同样尊重 defaultOn（内存种子与解析口径一致）
      enabled: envValue(meta.envKey) === 'on' ? true : (meta.defaultOn === true || meta.enabledDefault === true),
      ...(registry?.threshold != null ? { threshold: registry.threshold } : {}),
    }]);
  }
  return { version: 1, points: Object.fromEntries(entries) };
}

function readDoc() {
  try {
    const doc = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
    if (doc && typeof doc === 'object' && doc.points) return doc;
  } catch { /* 缺文件/损坏 → 内存种子 */ }
  return seedDoc();
}

/** gates 部分覆盖合并：只接受注册表既有键、有限数值；registry 缺失/输入非法=原样返回默认。 */
function mergeGates(registryGates, storedGates) {
  if (!registryGates) return null;
  const merged = new Map(Object.entries(registryGates));
  if (storedGates && typeof storedGates === 'object' && !Array.isArray(storedGates)) {
    for (const [key, value] of Object.entries(storedGates)) {
      if (Object.prototype.hasOwnProperty.call(registryGates, key) && typeof value === 'number' && Number.isFinite(value)) {
        merged.set(key, value);
      }
    }
  }
  return Object.fromEntries(merged);
}

/**
 * BLOCK-199 P2 — 接点启用档的优先级解析接 shared-config 单源。
 * 三态胜负照现状逐字保真（由拆前基线 test/block199-config-compat.test.mjs 冻结）：
 * ① env '1'/'0' 命中即定（其它字面量不干预）；② 文件里有 `enabled` 键就按它（非 true 一律视为关）；
 * ③ 都没有时只认注册表 `defaultOn`（`enabledDefault` 走 seedDoc，不在这里二次生效）。
 * threshold/gates **不走通用层**：它们的默认值与证据绑在 decision-thresholds（改值须先重校准），
 * 通用 schema 只声明形状，不裁决校准数值——这是有意的边界，不是没做完。
 */
/**
 * 接点启用解析（BLOCK-211 C-32）：`env='0'` 杀开关 > 文件 > `env='1'` 种子 > 注册表默认。
 *
 * 为什么不能直接用通用的 `resolveConfigLayers`：通用模型只有 env/file/default 三层，
 * 而这里 `env` 有两种语义（kill / seed）。硬塞进去就得给 schema 加层类型，代价是
 * 让所有族都背上一个只有本族用得到的形状——所以在**本族**显式表达，并由
 * `test/block211-c32-env-seed.test.mjs` 的真相表钉住。
 */
function resolvePointEnabled(meta, stored, envRaw) {
  const envHit = resolveEnvEntry(POINT_FAMILY, envRaw);
  const hasStored = Object.prototype.hasOwnProperty.call(stored, 'enabled');
  // ① 杀开关：env='0' 永不违逆
  if (envHit && envHit.value === false) return false;
  // ② 文件（用户显式选择）优先于种子
  if (hasStored) return stored.enabled === true;
  // ③ env='1' 仅作首载种子
  if (envHit && envHit.value === true) return true;
  // ④ 注册表默认
  return resolveConfigLayers(POINT_FAMILY, { registry: meta.defaultOn === true }).value;
}

/** 生效配置（env='0' 强制关最高；env='1' 在 envOverride 如实暴露但不强制——以配置文件为准）。 */
function getPointRuntime(point) {
  const meta = ownValue(RUNTIME_POINTS, point);
  if (!meta) return null;
  const doc = readDoc();
  const stored = ownValue(doc.points, point) || {};
  const env = envValue(meta.envKey);
  const registry = ownValue(thresholds, point) || {};
  return {
    point,
    label: meta.label,
    // BLOCK-173 CP-10 — defaultOn 接点（tool-route）无 stored/env 配置时默认启用；
    // 其余接点维持「显式存储才启用」不变。BLOCK-199 起该三态判定由 resolvePointEnabled 单源解析。
    enabled: resolvePointEnabled(meta, stored, ownValue(process.env, meta.envKey)),
    envOverride: env || null,
    threshold: typeof stored.threshold === 'number' ? stored.threshold : registry.threshold,
    defaultThreshold: registry.threshold ?? null,
    // BK-05 阈值热调：gates 支持配置文件部分覆盖（stored.gates 键级 patch 叠在
    // 校准默认之上）；defaultGates 恒暴露校准原值供 UI/审计对照。
    gates: mergeGates(registry.gates || null, stored.gates),
    defaultGates: registry.gates ? { ...registry.gates } : null,
    evidence: registry.evidence || null,
  };
}

function getAllPointConfigs() {
  return Object.entries(RUNTIME_POINTS).map(([point, meta]) => {
    const runtime = getPointRuntime(point);
    return {
      ...runtime,
      enabledDefault: meta.enabledDefault,
      envKey: meta.envKey,
    };
  });
}

/** gates 接点级不变量（合并默认+已存覆盖+新 patch 后校验；违反=拒绝写入）。 */
const GATES_INVARIANTS = {
  'topic-shift': [
    { describe: 'yes（判切换下界）必须大于 no（判未切换上界）', ok: (g) => !(g.yes <= g.no) },
  ],
  'output-judge': [
    { describe: 'fitRetry（RETRY 区下界）必须 ≤ fitPass（PASS 区下界）', ok: (g) => !(g.fitRetry > g.fitPass) },
  ],
};

/** 更新接点配置（落盘）。非法接点 null；非法值 TypeError 由端点转 400。 */
function setPointConfig(point, patch) {
  if (!ownValue(RUNTIME_POINTS, point)) return null;
  if (!patch || typeof patch !== 'object') throw new TypeError('patch 必须是对象');
  if (patch.enabled !== undefined && typeof patch.enabled !== 'boolean') {
    throw new TypeError('enabled 必须是布尔');
  }
  if (patch.threshold !== undefined) {
    if (typeof patch.threshold !== 'number' || !Number.isFinite(patch.threshold) || patch.threshold < 0 || patch.threshold > 1) {
      throw new TypeError('threshold 必须是 [0,1] 内的有限数值');
    }
  }
  const doc = readDoc();
  const existingPoint = ownValue(doc.points, point);
  const pointEntry = { ...(existingPoint && typeof existingPoint === 'object' ? existingPoint : {}) };
  if (patch.enabled !== undefined) pointEntry.enabled = patch.enabled;
  if (patch.threshold !== undefined) pointEntry.threshold = patch.threshold;
  // BK-05 — gates 热调（键级 patch）：键必须存在于注册表 gates；量表键（注册表值 ∈ (0,1]）
  // 限 [0,1]；写入前做接点级不变量校验（见 GATES_INVARIANTS），违反即 TypeError。
  if (patch.gates !== undefined) {
    if (!patch.gates || typeof patch.gates !== 'object' || Array.isArray(patch.gates)) {
      throw new TypeError('gates 必须是对象（键=注册表 gate 名）');
    }
    const registry = ownValue(thresholds, point) || {};
    const registryGates = registry.gates || {};
    for (const [key, value] of Object.entries(patch.gates)) {
      if (!Object.prototype.hasOwnProperty.call(registryGates, key)) {
        throw new TypeError(`gates 键 "${key}" 不在注册表（合法键：${Object.keys(registryGates).join(', ')}）`);
      }
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new TypeError(`gates.${key} 必须是有限数值`);
      }
      const regValue = ownValue(registryGates, key);
      if (regValue > 0 && regValue <= 1 && (value < 0 || value > 1)) {
        throw new TypeError(`gates.${key} 为 [0,1] 量表键（注册表校准值 ${regValue}），新值必须在 [0,1] 内`);
      }
    }
    const merged = mergeGates(registryGates, { ...(pointEntry.gates || {}), ...patch.gates });
    for (const rule of ownValue(GATES_INVARIANTS, point) || []) {
      if (!rule.ok(merged)) {
        throw new TypeError(`gates 不变量违反：${rule.describe}`);
      }
    }
    pointEntry.gates = { ...(pointEntry.gates || {}), ...patch.gates };
  }
  const pointsMap = new Map(Object.entries(doc.points || {}));
  pointsMap.set(point, pointEntry);
  doc.points = Object.fromEntries(pointsMap);
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  require('../../../vendor/std/atomic-file').atomicWriteJson(configPath(), doc, { trailingNewline: true }); // W5-03 原子写单源
  return getPointRuntime(point);
}

/**
 * 决策模型供给（BLOCK-116 P5 / W7-05）：baseUrl/model 在 decision-config.json，
 * apiKey 在 credential-store（enc:v1: 密文）——落盘零明文。
 * 存量明文迁移：旧版 doc.provider.apiKey 读到后写入凭据库并从配置擦除（fail-closed：
 * 凭据库写入失败即拒绝 Provider，不再暴露明文降级路径）。
 */
function getProvider() {
  const doc = readDoc();
  const store = decisionCredentialStore();
  let key = store.get(DECISION_CREDENTIAL_PROVIDER);
  let meta = doc.provider && typeof doc.provider === 'object' ? doc.provider : null;

  // 存量明文迁移（W7-05）：一次读即收编；写入失败不返回 provider（fail-closed）。
  if (meta && typeof meta.apiKey === 'string' && meta.apiKey) {
    if (!key) {
      if (!store.set(DECISION_CREDENTIAL_PROVIDER, meta.apiKey)) return null;
      key = store.get(DECISION_CREDENTIAL_PROVIDER);
    }
    const { apiKey: _legacy, ...rest } = meta;
    meta = rest;
    doc.provider = rest;
    persistDoc(doc);
  }

  // env 种子（旧语义：env 有 key 而配置未存 → 持久化一次）：现在只写凭据库。
  if (!key && process.env.TYPESAFE_API_KEY) {
    if (!store.set(DECISION_CREDENTIAL_PROVIDER, process.env.TYPESAFE_API_KEY)) return null;
    key = store.get(DECISION_CREDENTIAL_PROVIDER);
    doc.provider = meta || {
      baseUrl: process.env.TYPESAFE_BASE_URL || 'https://api.typesafe.ai',
      model: process.env.TYPESAFE_MODEL || 'jev-1.13.0',
    };
    persistDoc(doc);
  }
  if (!key) return null;
  return {
    baseUrl: (meta && meta.baseUrl) || process.env.TYPESAFE_BASE_URL || 'https://api.typesafe.ai',
    model: (meta && meta.model) || process.env.TYPESAFE_MODEL || 'jev-1.13.0',
    apiKey: key,
  };
}

/** 更新模型供给（PUT）。baseUrl 必须 http(s) 开头；apiKey 必填非空。返回打码视图。 */
function setProvider(patch) {
  if (!patch || typeof patch !== 'object') throw new TypeError('patch 必须是对象');
  const doc = readDoc();
  const store = decisionCredentialStore();
  const cur = getProvider() || {
    baseUrl: process.env.TYPESAFE_BASE_URL || 'https://api.typesafe.ai',
    model: 'jev-1.13.0',
  };
  const next = {
    baseUrl: patch.baseUrl !== undefined ? String(patch.baseUrl) : cur.baseUrl,
    apiKey: patch.apiKey !== undefined ? String(patch.apiKey) : store.get(DECISION_CREDENTIAL_PROVIDER),
    model: patch.model !== undefined ? String(patch.model) : cur.model,
  };
  if (!/^https?:\/\//i.test(next.baseUrl || '')) throw new TypeError('baseUrl 必须以 http(s):// 开头');
  if (!next.apiKey) throw new TypeError('apiKey 不能为空');
  if (!next.model) throw new TypeError('model 不能为空');
  // 先写凭据库（fail-closed：写失败即不落配置，避免配置与凭据脱节）。
  if (!store.set(DECISION_CREDENTIAL_PROVIDER, next.apiKey)) throw new TypeError('凭据库写入失败，apiKey 未保存');
  doc.provider = { baseUrl: next.baseUrl, model: next.model };
  persistDoc(doc);
  return { baseUrl: next.baseUrl, model: next.model, hasKey: true };
}

/** 打码视图（GET 用：永不回传 apiKey 原文）。 */
function getProviderMasked() {
  const p = getProvider();
  if (!p) return null;
  return { baseUrl: p.baseUrl, model: p.model, hasKey: Boolean(p.apiKey) };
}

/**
 * BLOCK-201 — 清空接点覆盖层（按区重置用）：只清 `points`，不动 `provider`。
 * 刻意不经过 `readDoc()`：文件缺失时它会返回 seedDoc（含默认值），拿种子回写等于把默认
 * 当成用户覆盖冻结进盘；这里直接写空覆盖层，读侧自然回落注册表默认。
 */
function clearPointOverrides() {
  const doc = readDoc();
  const next = { version: 1, points: {}, ...(doc.provider ? { provider: doc.provider } : {}) }; // W7-05：key 已外置，元数据不可随清覆盖丢失
  persistDoc(next);
  return {};
}

module.exports = {
  RUNTIME_POINTS,
  getPointRuntime,
  getAllPointConfigs,
  setPointConfig,
  clearPointOverrides,
  configPath,
  getProvider,
  setProvider,
  getProviderMasked,
};
