'use strict';

/**
 * pack-registry.js — 领域包安装注册表（BLOCK-84：产品级一键装/卸）
 *
 * 职责：领域包的发现（available）、安装记录（installed record）、校验与卸载。
 * 安装记录 = `<dataDir>/packs/installed.json`（数组），与插件 installed.json 先例同构。
 * 本模块只管记录与校验；boot 接线（插件源追加 + tool-registry 注册）由 server 启动时消费记录完成。
 *
 * 包契约（pack.json）：packId 必填；plugins/installed.json、skills/、promptFragments/ 至少存在其一。
 * BLOCK-86 P1 — `requires.runtimes` 契约：数据驱动声明依赖的运行时插件
 * （[{ pluginId, version? }]），装卸编排由契约推导（src/pack-lifecycle.js），
 * 本模块只做形状校验与记录，不写死任何领域/运行时字样。
 */

const fs = require('fs');
const path = require('path');

function packsRecordFile(dataDir) {
  return path.join(dataDir, 'packs', 'installed.json');
}

function readInstalledPacks(dataDir) {
  const file = packsRecordFile(dataDir);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (!Array.isArray(parsed)) return [];
    // BLOCK-157 加映（UI-481）— 整包启停：enabled 缺省 = 启用（存量零破坏），仅 false = 停用。
    return parsed
      .filter((item) => item && item.packId && item.packRoot)
      .map((item) => ({ ...item, enabled: item.enabled !== false }));
  } catch {
    return [];
  }
}

/**
 * BLOCK-157 加映（UI-481）— 整包启停：翻转 packs/installed.json 记录级 enabled 标志。
 * 停用 = 包文件不动（免重装），core 装配循环跳过该包（插件源与 tool-registry 注册整体不生效）。
 */
function setPackEnabled(dataDir, packId, enabled) {
  const packs = readInstalledPacks(dataDir);
  const row = packs.find((p) => p.packId === packId);
  if (!row) return { ok: false, error: 'pack_not_installed', message: `未安装领域包：${packId}` };
  writeInstalledPacks(dataDir, packs.map((p) => (p.packId === packId ? { ...p, enabled: enabled !== false } : p)));
  return { ok: true, packId, enabled: enabled !== false, restartRequired: true };
}

function writeInstalledPacks(dataDir, packs) {
  const file = packsRecordFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(packs, null, 2) + '\n', 'utf-8');
}

/**
 * BLOCK-86 P1 — 归一化 `requires.runtimes` 契约声明。
 * 合法形态：缺省 = []；数组，每项 { pluginId: 非空字符串, version?: 字符串 }。
 * 字段存在但形状错误 → 拒绝（fail loudly，不静默忽略包作者的笔误）。
 * 返回 { ok: true, runtimes } 或 { ok: false, error: 'pack_requires_runtimes_invalid' }。
 */
function normalizeRequiresRuntimes(requires) {
  if (!requires || requires.runtimes === undefined) return { ok: true, runtimes: [] };
  if (!Array.isArray(requires.runtimes)) return { ok: false, error: 'pack_requires_runtimes_invalid' };
  const runtimes = [];
  for (const item of requires.runtimes) {
    if (!item || typeof item !== 'object' || typeof item.pluginId !== 'string' || !item.pluginId.trim()) {
      return { ok: false, error: 'pack_requires_runtimes_invalid' };
    }
    if (item.version !== undefined && typeof item.version !== 'string') {
      return { ok: false, error: 'pack_requires_runtimes_invalid' };
    }
    runtimes.push(item.version !== undefined
      ? { pluginId: item.pluginId, version: item.version }
      : { pluginId: item.pluginId });
  }
  return { ok: true, runtimes };
}

// BLOCK-163 W3 P6（DIST-3⇄CAP-5）— 插件权限词表（预裁决六词）：pack.json 可选
// permissions[]；不声明=现状全权（存量零破坏）；未知词/形状错=拒装（fail-closed）。
const PERMISSION_VOCABULARY = new Set([
  'filesystem:read', 'filesystem:write', 'network',
  'process:spawn', 'runtime-install', 'data:demo',
]);

function normalizePermissions(permissions) {
  if (permissions === undefined) return { ok: true, permissions: undefined };
  if (!Array.isArray(permissions)) return { ok: false, error: 'pack_permissions_invalid' };
  for (const item of permissions) {
    if (typeof item !== 'string' || !PERMISSION_VOCABULARY.has(item)) {
      return { ok: false, error: 'pack_permissions_unknown:' + String(item) };
    }
  }
  return { ok: true, permissions: permissions.slice() };
}

function isDirectory(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

/** 校验一个包目录：pack.json 契约 + 可装载性硬证据。返回 { ok, pack?, error? }。 */
function validatePackDir(packRoot) {
  const packJsonPath = path.join(packRoot, 'pack.json');
  if (!fs.existsSync(packJsonPath)) {
    return { ok: false, error: 'pack_json_missing' };
  }
  let pack;
  try {
    pack = JSON.parse(fs.readFileSync(packJsonPath, 'utf-8'));
  } catch (error) {
    return { ok: false, error: 'pack_json_invalid:' + error.message };
  }
  if (!pack || typeof pack.packId !== 'string' || !pack.packId.trim()) {
    return { ok: false, error: 'pack_id_missing' };
  }
  const hasPluginsIndex = fs.existsSync(path.join(packRoot, 'plugins', 'installed.json'));
  const hasSkillsDir = isDirectory(path.join(packRoot, 'skills'));
  const hasPromptFragmentsDir = isDirectory(path.join(packRoot, 'promptFragments'));
  if (!hasPluginsIndex && !hasSkillsDir && !hasPromptFragmentsDir) {
    return { ok: false, error: 'pack_content_missing' };
  }
  const runtimes = normalizeRequiresRuntimes(pack.requires);
  if (!runtimes.ok) return runtimes;
  // BLOCK-163 W3 P6（DIST-3⇄CAP-5）— 权限词表校验（未知词拒装）
  const perms = normalizePermissions(pack.permissions);
  if (!perms.ok) return perms;
  return {
    ok: true,
    pack: {
      packId: pack.packId,
      name: pack.name || pack.packId,
      nameEn: pack.nameEn || null,
      version: pack.version || '0.0.0',
      description: pack.description || '',
      provides: pack.provides || {},
      requiresRuntimes: runtimes.runtimes,
      permissions: perms.permissions,
      packRoot: path.resolve(packRoot),
    },
  };
}

/** 发现可用包：兄弟仓 petri-pack-bio（dev 便利）+ 调用方给定的候选目录。 */
function discoverAvailablePacks({ projectRoot, extraDirs = [] } = {}) {
  const candidates = [];
  if (projectRoot) {
    candidates.push(path.resolve(projectRoot, '..', 'petri-pack-bio'));
    // UPG-P2-02 — 仓内标杆/内置领域包可发现（resources/built-in-packs/*，需有效 pack.json）。
    try {
      const builtInRoot = path.resolve(projectRoot, 'resources', 'built-in-packs');
      if (fs.existsSync(builtInRoot)) {
        const dirs = fs.readdirSync(builtInRoot, { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(builtInRoot, entry.name, 'pack.json')))
          .map((entry) => entry.name)
          .sort();
        for (const name of dirs) candidates.push(path.join(builtInRoot, name));
      }
    } catch { /* 仓内 built-in-packs 不可读：按既有候选继续 */ }
  }
  // BLOCK-213/C-33 — 外部领域包显式指路：`PETRI_PACK_DIRS`（path.delimiter 分隔，可多个）。
  // 起因：docs 里 skills:check 的 5 红=pack 仓未检出（fail-closed by design），但把 pack 放在
  // 别处的机器只能靠"拷到 ../petri-pack-bio"绕过——那是靠位置约定而不是配置。加这个 env
  // 后：pack 在哪都能被承认，判据不变（仍 validatePackDir 全量校验）。
  const envDirs = String(process.env.PETRI_PACK_DIRS || '')
    .split(path.delimiter)
    .map((item) => item.trim())
    .filter(Boolean);
  for (const dir of [...envDirs, ...extraDirs]) candidates.push(path.resolve(dir));
  const seen = new Set();
  const available = [];
  for (const dir of candidates) {
    if (seen.has(dir) || !fs.existsSync(dir)) continue;
    seen.add(dir);
    const validated = validatePackDir(dir);
    if (validated.ok) available.push(validated.pack);
  }
  return available;
}

/** 安装（幂等）：校验 → 记录 upsert。返回 { ok, pack, installed } 或 { ok:false, error }。 */
function installPack(dataDir, packRoot) {
  const validated = validatePackDir(packRoot);
  if (!validated.ok) return validated;
  const packs = readInstalledPacks(dataDir);
  const existing = packs.findIndex((p) => p.packId === validated.pack.packId);
  const record = {
    packId: validated.pack.packId,
    ...(validated.pack.permissions ? { permissions: validated.pack.permissions } : {}),
    // BLOCK-86 P2 — 显示名随记录存档（缺失提示文案挂包名用；旧记录无此字段回退 packId）
    name: validated.pack.name,
    packRoot: validated.pack.packRoot,
    version: validated.pack.version,
    // BLOCK-86 P1 — 契约随记录存档：卸载编排由它推导（不重读包源也能推导）
    requiresRuntimes: validated.pack.requiresRuntimes,
    installedAt: new Date().toISOString(),
  };
  if (existing >= 0) {
    writeInstalledPacks(dataDir, packs.map((p, i) => (i === existing ? record : p)));
  } else {
    packs.push(record);
    writeInstalledPacks(dataDir, packs);
  }
  return { ok: true, pack: validated.pack, installed: true, updated: existing >= 0 };
}

/** 卸载：移除安装记录（包文件本身不动——用户资产）。返回 { ok, removed } 或 { ok:false, error }。 */
function uninstallPack(dataDir, packId) {
  const packs = readInstalledPacks(dataDir);
  const next = packs.filter((p) => p.packId !== packId);
  if (next.length === packs.length) return { ok: false, error: 'pack_not_installed' };
  writeInstalledPacks(dataDir, next);
  return { ok: true, removed: packId };
}

function snapshotInstalledRecord(record) {
  if (!record || typeof record !== 'object') return null;
  const snapshot = {
    packId: record.packId,
    name: record.name,
    packRoot: record.packRoot,
    version: record.version,
    installedAt: record.installedAt,
    ...(record.permissions ? { permissions: record.permissions } : {}),
    ...(Array.isArray(record.requiresRuntimes) ? { requiresRuntimes: record.requiresRuntimes } : {}),
    ...(typeof record.enabled === 'boolean' ? { enabled: record.enabled } : {}),
  };
  return snapshot;
}

/**
 * UPG-P2-01 — 升级（semver 必须严格更高；旧记录存档到 previous 供回滚）。
 * 同版本视为已是最新（幂等，不覆盖 previous）；降级/非法版本拒绝。
 */
function upgradePack(dataDir, packRoot) {
  const validated = validatePackDir(packRoot);
  if (!validated.ok) return validated;
  let semver = null;
  try { semver = require('./pack-semver'); } catch { semver = null; }
  if (!semver || typeof semver.compareSemver !== 'function') return { ok: false, error: 'pack_semver_unavailable' };
  const packs = readInstalledPacks(dataDir);
  const existing = packs.find((p) => p.packId === validated.pack.packId);
  if (!existing) return { ok: false, error: 'pack_not_installed' };
  const cmp = semver.compareSemver(validated.pack.version, existing.version);
  if (cmp === null) return { ok: false, error: 'pack_version_invalid' };
  if (cmp === 0) {
    return { ok: true, pack: validated.pack, updated: false, alreadyCurrent: true, version: existing.version };
  }
  if (cmp < 0) return { ok: false, error: 'pack_version_not_newer', message: `${validated.pack.version} < ${existing.version}` };
  const record = {
    packId: validated.pack.packId,
    ...(validated.pack.permissions ? { permissions: validated.pack.permissions } : {}),
    name: validated.pack.name,
    packRoot: validated.pack.packRoot,
    version: validated.pack.version,
    requiresRuntimes: validated.pack.requiresRuntimes,
    installedAt: new Date().toISOString(),
    previous: snapshotInstalledRecord(existing),
  };
  writeInstalledPacks(dataDir, packs.map((p) => (p.packId === validated.pack.packId ? record : p)));
  return {
    ok: true,
    pack: validated.pack,
    updated: true,
    upgraded: true,
    fromVersion: existing.version,
    toVersion: record.version,
  };
}

/** UPG-P2-01 — 回滚到安装记录存档的上一版本；无上版本/未安装诚实拒绝。 */
function rollbackPack(dataDir, packId) {
  const packs = readInstalledPacks(dataDir);
  const current = packs.find((p) => p.packId === packId);
  if (!current) return { ok: false, error: 'pack_not_installed' };
  if (!current.previous || typeof current.previous !== 'object') {
    return { ok: false, error: 'pack_no_previous_version' };
  }
  const restored = {
    ...current.previous,
    installedAt: new Date().toISOString(),
    rolledBackFrom: current.version,
  };
  writeInstalledPacks(dataDir, packs.map((p) => (p.packId === packId ? restored : p)));
  return {
    ok: true,
    packId,
    fromVersion: current.version,
    version: restored.version,
    restored,
  };
}

/**
 * BLOCK-86 P1 — 卸载运行时移除计划（纯记录推导，主进程编排层的输入）。
 * 可移除 = 本包契约声明 且 不被任何其他已装包声明（运行时槽位按声明共享，
 * 单领域包前提下 removable 恒等于其全部声明，多包时诚实保留共享项）。
 * 返回 { ok, packId, removable: [pluginId], retained: [{ pluginId, requiredBy }] }
 * 或 { ok:false, error:'pack_not_installed' }。
 * 契约负例保障：无 requires.runtimes 的包 → removable 恒 []（编排层绝不触碰运行时）。
 */
function computeRuntimeRemovalPlan(dataDir, packId) {
  const packs = readInstalledPacks(dataDir);
  const target = packs.find((p) => p.packId === packId);
  if (!target) return { ok: false, error: 'pack_not_installed' };
  const declared = Array.isArray(target.requiresRuntimes) ? target.requiresRuntimes : [];
  const removable = [];
  const retained = [];
  for (const item of declared) {
    const others = packs
      .filter((p) => p.packId !== packId)
      .filter((p) => Array.isArray(p.requiresRuntimes) && p.requiresRuntimes.some((r) => r.pluginId === item.pluginId))
      .map((p) => p.packId);
    if (others.length > 0) retained.push({ pluginId: item.pluginId, requiredBy: others });
    else removable.push(item.pluginId);
  }
  return { ok: true, packId, removable, retained };
}

/**
 * BLOCK-86 P2 — 包内容清单概要（商店包卡片「功能模块」行与「分析工具」来源标注的数据源）。
 * 全部只读统计：缺目录/缺索引如实计 0，不抛错。
 */
function describePackContents(packRoot) {
  const result = {
    pluginCount: 0,
    plugins: [],
    pluginIds: [],
    scriptCount: 0,
    demoDataCount: 0,
    skillCount: 0,
    promptFragmentCount: 0,
  };
  try {
    const index = JSON.parse(fs.readFileSync(path.join(packRoot, 'plugins', 'installed.json'), 'utf-8'));
    if (Array.isArray(index)) {
      result.plugins = index
        .filter((item) => item && typeof item.id === 'string')
        .map((item) => ({ id: item.id, language: item.language || null, version: item.version || null }));
      result.pluginIds = result.plugins.map((p) => p.id);
      result.pluginCount = result.plugins.length;
    }
  } catch { /* 索引缺失 = 0 */ }
  try {
    result.scriptCount = fs.readdirSync(path.join(packRoot, 'scripts'), { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('_')).length;
  } catch { /* 目录缺失 = 0 */ }
  try {
    result.demoDataCount = fs.readdirSync(path.join(packRoot, 'demo-data'), { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('_')).length;
  } catch { /* 目录缺失 = 0 */ }
  try {
    const skillsDir = path.join(packRoot, 'skills');
    result.skillCount = fs.readdirSync(skillsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('_') && !e.name.startsWith('.'))
      .filter((e) => fs.existsSync(path.join(skillsDir, e.name, 'skill.json')) || fs.existsSync(path.join(skillsDir, e.name, 'SKILL.md')))
      .length;
  } catch { /* 目录缺失 = 0 */ }
  try {
    const pfDir = path.join(packRoot, 'promptFragments');
    let manifestFiles = null;
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(pfDir, 'manifest.json'), 'utf-8'));
      if (manifest && Array.isArray(manifest.files)) manifestFiles = manifest.files;
    } catch { /* 无 manifest.json 则直扫目录 */ }
    if (manifestFiles) {
      result.promptFragmentCount = manifestFiles
        .filter((f) => typeof f === 'string' && f.endsWith('.md') && fs.existsSync(path.join(pfDir, f)))
        .length;
    } else {
      result.promptFragmentCount = fs.readdirSync(pfDir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.md'))
        .length;
    }
  } catch { /* 目录缺失 = 0 */ }
  return result;
}

/**
 * BLOCK-234 S6 — 包声明式示例卡（`provides.examplePrompts` 指向一个 JSON 数组）。
 * 只读、有界、路径限 packRoot；坏形状/缺失如实返回 []，不阻断宿主渲染。
 */
const MAX_EXAMPLE_PROMPTS = 6;
const MAX_EXAMPLE_TEXT = 600;

function clippedString(value, limit) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function describePackExamplePrompts(packRoot) {
  try {
    const root = path.resolve(packRoot);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'pack.json'), 'utf-8'));
    const relative = manifest && manifest.provides && manifest.provides.examplePrompts;
    if (typeof relative !== 'string' || !relative.trim()) return [];
    const resolved = path.resolve(root, relative.trim());
    if (resolved !== root && !resolved.startsWith(root + path.sep)) return [];
    const stat = fs.statSync(resolved);
    if (!stat.isFile() || stat.size > 64 * 1024) return [];
    const parsed = JSON.parse(fs.readFileSync(resolved, 'utf-8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_EXAMPLE_PROMPTS).flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const title = clippedString(item.title, 120);
      const prompt = clippedString(item.prompt, MAX_EXAMPLE_TEXT);
      if (!title || !prompt) return [];
      return [{
        icon: clippedString(item.icon, 60) || 'zap',
        title,
        description: clippedString(item.description, 240),
        prompt,
      }];
    });
  } catch {
    return [];
  }
}

module.exports = {
  packsRecordFile,
  readInstalledPacks,
  setPackEnabled,
  writeInstalledPacks,
  normalizeRequiresRuntimes,
  validatePackDir,
  discoverAvailablePacks,
  describePackContents,
  describePackExamplePrompts,
  installPack,
  upgradePack,
  rollbackPack,
  uninstallPack,
  computeRuntimeRemovalPlan,
  PERMISSION_VOCABULARY,
  normalizePermissions,
};
