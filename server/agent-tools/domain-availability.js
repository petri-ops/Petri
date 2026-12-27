'use strict';

/**
 * packs/domain-availability.js — W10-02 领域工具下发裁剪的可用性注册表（领域桶基建）。
 *
 * 背景：124 个工具契约全量下发（~70K 字符/请求）。领域域中 model3d/godot 依赖外部
 * 运行时（blender/godot 可执行文件）——未装时模型调用也必然失败，下发是纯浪费。
 * 本注册表按「明确不可用才裁」原则返回可用性（fail-open：探测异常/不确定=发）。
 *
 * 语义：
 *  - 未登记的域一律可用（核心域零感知）；
 *  - 探测惰性缓存（进程内 TTL），失败=可用（fail-open，不因探测 bug 砍能力）；
 *  - env PETRI_TOOL_DEFS_FULL=1 强制全量下发（审计/调试面，绕过一切裁剪）；
 *  - accessMode 维度：函数签名预留（_accessMode），当前所有域恒可用——accessMode
 *    在现架构是 policy 拒绝制（全量下发+审批门拦截，BLOCK-31 裁决），下发裁剪属
 *    行为变更，策略待产品数据定后在此注册，不在本批启用；
 *  - FEATURE-SLIMMING-S4（2026-12-18）：注册表由硬编码 3 域改为 manifest/触发条件驱动
 *    （DOMAIN_AVAILABILITY_MANIFEST：domain + trigger + probe）；行为与 fail-open 语义不变。
 */

const path = require('path');
const fs = require('fs');

const AVAILABILITY_TTL_MS = 60 * 1000;
const _cache = new Map(); // domain -> { value, at }

function _isFullOverride() {
  return process.env.PETRI_TOOL_DEFS_FULL === '1';
}

function _probeBlender() {
  try {
    const { findBlenderBinary } = require('../helpers/model3d/blender-provider');
    return Boolean(findBlenderBinary());
  } catch {
    return true; // fail-open
  }
}

function _probeGodot() {
  try {
    const { findGodotBinary } = require('../helpers/godot/godot-provider');
    return Boolean(findGodotBinary());
  } catch {
    return true; // fail-open
  }
}

/**
 * 内置包在位判定：registry 目录存在且含已装插件清单。
 */
function _probeBuiltinPack() {
  try {
    const dir = path.join(__dirname, '..', '..', 'resources', 'built-in-packs');
    if (!fs.existsSync(dir)) return true; // fail-open（目录形态不确定时不裁）
    const packs = fs.readdirSync(dir).filter((d) => {
      const stat = fs.statSync(path.join(dir, d));
      return stat.isDirectory() && fs.existsSync(path.join(dir, d, 'pack.json'));
    });
    return packs.length > 0;
  } catch {
    return true; // fail-open
  }
}

/**
 * manifest/触发条件驱动（S4）：只登记「有真实未装态」的域——内核内置域
 * （result-studio/svg 等）恒可用不在此表。新增域只补 manifest 条目，不改探测逻辑。
 */
const DOMAIN_AVAILABILITY_MANIFEST = Object.freeze([
  Object.freeze({ domain: 'model3d', trigger: 'runtime-binary:blender', probe: _probeBlender }),
  Object.freeze({ domain: 'godot', trigger: 'runtime-binary:godot', probe: _probeGodot }),
  Object.freeze({ domain: 'generate', trigger: 'builtin-pack:resources/built-in-packs', probe: _probeBuiltinPack }),
]);

// 域可用性表：键=DOMAIN_TOOL_DEFS 域名；值=() => boolean（由 manifest 派生，保持导出形状）。
const DOMAIN_AVAILABILITY = Object.freeze(
  Object.fromEntries(DOMAIN_AVAILABILITY_MANIFEST.map((entry) => [entry.domain, entry.probe])),
);

// 动态键访问走 Map 视图（detect-object-injection 静态豁免口径外；键均为受控常量）
const _PROBE_MAP = new Map(DOMAIN_AVAILABILITY_MANIFEST.map((entry) => [entry.domain, entry.probe]));

/**
 * 查询域可用性（带 TTL 缓存）。available(domain, accessMode) → boolean。
 * probeOverrides：测试注入探针（域→boolean，绕过真实探测与缓存），生产不传。
 */
function available(domain, _accessMode, probeOverrides) {
  if (_isFullOverride()) return true;
  const overrideMap = probeOverrides ? new Map(Object.entries(probeOverrides)) : null;
  if (overrideMap && overrideMap.has(domain)) return overrideMap.get(domain) !== false;
  const probe = _PROBE_MAP.get(domain);
  if (!probe) return true;
  const cached = _cache.get(domain);
  const now = Date.now();
  if (cached && now - cached.at < AVAILABILITY_TTL_MS) return cached.value;
  let value;
  try {
    value = probe() !== false;
  } catch {
    value = true; // fail-open
  }
  _cache.set(domain, { value, at: now });
  return value;
}

/**
 * 测试/审计用：清缓存。
 */
function clearCache() {
  _cache.clear();
}

/**
 * 审计明细：当前各登记域的可用性快照（供证据/日志）。
 */
function snapshot() {
  const collected = new Map();
  for (const domain of _PROBE_MAP.keys()) {
    collected.set(domain, available(domain));
  }
  return { fullOverride: _isFullOverride(), domains: Object.fromEntries(collected) };
}

/**
 * W10-02 — 按域可用性过滤工具定义（fail-open）。
 * 工具→域映射从 tool-defs 聚合（DOMAIN_TOOL_DEFS 键=域）惰性构建；未登记域/映射
 * 缺失的工具一律保留。返回 { defs, pruned }（pruned=审计明细 [{tool, domain}]）。
 * probeOverrides：测试注入探针表（域→boolean）。
 */
function filterToolDefsByAvailability(allDefs, probeOverrides) {
  if (_isFullOverride()) return { defs: allDefs, pruned: [] };
  let domainOf = null;
  try {
    const { DOMAIN_TOOL_DEFS } = require('../agent-tools/tool-defs');
    domainOf = new Map();
    for (const [domain, arr] of Object.entries(DOMAIN_TOOL_DEFS || {})) {
      for (const def of arr) {
        if (def && def.function && def.function.name) domainOf.set(def.function.name, domain);
      }
    }
  } catch {
    return { defs: allDefs, pruned: [] }; // 映射不可用=全量（fail-open）
  }
  const pruned = [];
  const defs = allDefs.filter((def) => {
    const name = def && def.function && def.function.name;
    if (!name) return true;
    const domain = domainOf.get(name);
    if (!domain || !_PROBE_MAP.has(domain)) return true; // 未登记域=保留
    const ok = available(domain, undefined, probeOverrides);
    if (!ok) pruned.push({ tool: name, domain });
    return ok;
  });
  return { defs, pruned };
}

module.exports = { available, clearCache, snapshot, filterToolDefsByAvailability, DOMAIN_AVAILABILITY };
