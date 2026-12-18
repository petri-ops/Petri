'use strict';

/**
 * BLOCK-216 Q5 — 领域包工作面贡献投影（只读）。
 *
 * 包作者在 pack.json `provides` 里声明 views / resultSurfaces / uiActions；
 * 核心只把**已安装且启用**的包投影成 host 可消费的描述符。这里不维护第二套
 * 安装注册表（安装记录仍归 pack-registry），也不执行包内代码。
 *
 * 安全边界：
 * - entry 必须是 packRoot 内真实存在的相对文件；绝对路径/`..`/盘符/协议/符号
 *   链接逃逸一律丢弃（diagnostic 回传，不 500）。
 * - 数量/字符串长度有上限；未知字段忽略；非法条目只丢该条。
 * - pack 停用/卸载 → 投影中消失，根级读取失败返回空 + diagnostic。
 */

const fs = require('node:fs');
const path = require('node:path');
const packRegistry = require('../../shared-backend/domain/pack-registry');
const { resolveDataDir } = require('../../shared-backend/core/data-paths');
const { validateSurfaceWritesDecl } = require('../../shared-backend/domain/pack-write-bridge-contract');
const {
  resolvePackAssetPath,
  mimeForPackAsset,
} = require('../../shared-packages/shared-pack-assets');
const {
  MAX_EXTENSION_MODALITIES,
  normalizeModalities,
} = require('../../shared-backend/domain/project-modality');

const LIMITS = Object.freeze({
  views: 50,
  resultSurfaces: 50,
  uiActions: 200,
  // BLOCK-339 P1 — 领域快捷意图（cue）：让核心零域词，领域语汇由包声明
  quickIntents: 20,
  // BLOCK-464 P4-C — 领域包 compose spec 模板贡献（catalog 扩展点 v1：消费面=模型可读，
  // 经 /api/packs/contributions 透出；前端 UI/组件 kind 扩展=v2 候选）。
  composeTemplates: 8,
  composeTemplateSpecBytes: 4096,
  quickIntentCues: 12,
  idLength: 64,
  titleLength: 120,
  entryLength: 300,
  artifactTypes: 32,
  modes: 4,
  emptyStateLength: 500,
  modalities: MAX_EXTENSION_MODALITIES,
});

const RESULT_SURFACE_MODES = new Set(['result', 'code', 'compare', 'history']);
// BLOCK-236 — tab 级接管白名单必须与前端 registry 同源；后端不做这一层透出，
// 前端永远看不到声明（BLOCK-252 实机抓真：code/compare 必回落核心）。
const RESULT_SURFACE_TABS = new Set(['lineage', 'history', 'revisions-source', 'compare']);

const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

function diagnostic(packId, contribution, code, detail) {
  return { packId, contribution, code, ...(detail ? { detail: String(detail).slice(0, 200) } : {}) };
}

function asSmallString(value, limit) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, limit) : '';
}

function normalizeId(value) {
  const id = asSmallString(value, LIMITS.idLength);
  return id && ID_PATTERN.test(id) ? id : '';
}

function readPackManifest(packRoot) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(packRoot, 'pack.json'), 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function normalizePackModalities(packId, provides, diagnostics) {
  if (provides.modalities === undefined) return [];
  if (!Array.isArray(provides.modalities)) {
    diagnostics.push(diagnostic(packId, 'modalities', 'invalid_shape'));
    return [];
  }
  return normalizeModalities(provides.modalities, LIMITS.modalities);
}

/**
 * BLOCK-464 P4-C — compose spec 模板贡献投影（catalog 扩展点 v1）。
 * 白名单字段 {id,title,description?,spec}；spec 做投影侧轻校验（version=1/root 字符串/
 * nodes 对象同构 compose spec），完整校验归消费侧 parseComposeSpec（双闸）；
 * 非法条目丢弃 + diagnostic；上限 8 条、spec 4KB（LIMITS）。
 */
function normalizeComposeTemplates(packId, provides, diagnostics) {
  if (provides.composeTemplates === undefined) return [];
  if (!Array.isArray(provides.composeTemplates)) {
    diagnostics.push(diagnostic(packId, 'composeTemplates', 'invalid_shape'));
    return [];
  }
  const raw = provides.composeTemplates.slice(0, LIMITS.composeTemplates);
  const templates = [];
  const seen = new Set();
  for (const item of raw) {
    const id = normalizeId(item && item.id);
    const title = asSmallString(item && item.title, LIMITS.titleLength);
    const description = asSmallString(item && item.description, LIMITS.emptyStateLength);
    if (!id || !title) {
      diagnostics.push(diagnostic(packId, 'composeTemplates', 'missing_id_or_title'));
      continue;
    }
    if (seen.has(id)) {
      diagnostics.push(diagnostic(packId, 'composeTemplates', 'duplicate_id'));
      continue;
    }
    const spec = item && item.spec;
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
      diagnostics.push(diagnostic(packId, 'composeTemplates', 'missing_spec'));
      continue;
    }
    const specText = JSON.stringify(spec);
    if (specText.length > LIMITS.composeTemplateSpecBytes) {
      diagnostics.push(diagnostic(packId, 'composeTemplates', 'spec_too_large'));
      continue;
    }
    const shapeOk = spec.version === 1
      && typeof spec.root === 'string' && spec.root.trim()
      && spec.nodes && typeof spec.nodes === 'object' && !Array.isArray(spec.nodes);
    if (!shapeOk) {
      diagnostics.push(diagnostic(packId, 'composeTemplates', 'invalid_spec_shape'));
      continue;
    }
    seen.add(id);
    templates.push({ id, title, ...(description ? { description } : {}), spec });
  }
  return templates;
}

function normalizeViews(packId, packRoot, provides, diagnostics) {  const raw = Array.isArray(provides.views) ? provides.views.slice(0, LIMITS.views) : [];
  if (provides.views !== undefined && !Array.isArray(provides.views)) {
    diagnostics.push(diagnostic(packId, 'views', 'invalid_shape'));
    return [];
  }
  const views = [];
  const seen = new Set();
  for (const item of raw) {
    const id = normalizeId(item && item.id);
    const title = asSmallString(item && item.title, LIMITS.titleLength);
    const entry = asSmallString(item && item.entry, LIMITS.entryLength);
    if (!id || !title || !entry) {
      diagnostics.push(diagnostic(packId, 'views', 'missing_id_title_or_entry'));
      continue;
    }
    if (seen.has(id)) {
      diagnostics.push(diagnostic(packId, `views/${id}`, 'duplicate_id'));
      continue;
    }
    if (!resolvePackAssetPath(packRoot, entry)) {
      diagnostics.push(diagnostic(packId, `views/${id}`, 'entry_missing_or_unsafe', entry));
      continue;
    }
    seen.add(id);
    views.push({
      id,
      publicId: `pack:${packId}:${id}`,
      title,
      entry: entry.replace(/\\/g, '/'),
      singleton: item.singleton !== false,
      order: Number.isFinite(item.order) ? item.order : 1000,
      ...(typeof item.emptyState === 'string'
        ? { emptyState: item.emptyState.slice(0, LIMITS.emptyStateLength) }
        : {}),
    });
  }
  return views;
}

function normalizeResultSurfaces(packId, packRoot, provides, diagnostics) {
  const raw = Array.isArray(provides.resultSurfaces) ? provides.resultSurfaces.slice(0, LIMITS.resultSurfaces) : [];
  if (provides.resultSurfaces !== undefined && !Array.isArray(provides.resultSurfaces)) {
    diagnostics.push(diagnostic(packId, 'resultSurfaces', 'invalid_shape'));
    return [];
  }
  const surfaces = [];
  const seen = new Set();
  for (const item of raw) {
    const id = normalizeId(item && item.id);
    const artifactTypes = Array.isArray(item && item.artifactTypes)
      ? item.artifactTypes
        .slice(0, LIMITS.artifactTypes)
        .filter((kind) => typeof kind === 'string' && kind.trim())
        .map((kind) => kind.trim().slice(0, 64))
      : [];
    if (!id || artifactTypes.length === 0) {
      diagnostics.push(diagnostic(packId, 'resultSurfaces', 'missing_id_or_artifact_types'));
      continue;
    }
    if (seen.has(id)) {
      diagnostics.push(diagnostic(packId, `resultSurfaces/${id}`, 'duplicate_id'));
      continue;
    }
    if (item.entry !== undefined) {
      if (typeof item.entry !== 'string' || !resolvePackAssetPath(packRoot, item.entry)) {
        diagnostics.push(diagnostic(packId, `resultSurfaces/${id}`, 'entry_missing_or_unsafe'));
        continue;
      }
    }
    const rawModes = Array.isArray(item.modes)
      ? item.modes
        .slice(0, LIMITS.modes)
        .filter((mode) => typeof mode === 'string' && RESULT_SURFACE_MODES.has(mode))
      : [];
    const modes = rawModes.length > 0 ? [...new Set(rawModes)] : ['result'];
    const tabs = [];
    if (item.tabs !== undefined) {
      if (!Array.isArray(item.tabs)) {
        diagnostics.push(diagnostic(packId, `resultSurfaces/${id}`, 'tabs_not_array'));
      } else {
        for (const rawTab of item.tabs.slice(0, 12)) {
          const tabId = asSmallString(rawTab && rawTab.id, LIMITS.idLength);
          if (!RESULT_SURFACE_TABS.has(tabId)) {
            diagnostics.push(diagnostic(packId, `resultSurfaces/${id}`, 'tab_unknown_id', tabId || ''));
            continue;
          }
          if (tabs.some((tab) => tab.id === tabId)) continue;
          tabs.push({
            id: tabId,
            label: asSmallString(rawTab && rawTab.label, 24) || tabId,
          });
        }
      }
    }
    seen.add(id);
    // RW-02（C-44 扩展）— 写能力声明透传：v2 writes（bridgeVersion 门）+ v1 annotations 兼容。
    // 校验失败=丢弃声明 + diagnostic（fail-closed，写动作不出现），manifest 原文不修改。
    let normalizedWrites = null;
    if (item.writes !== undefined) {
      const writesCheck = validateSurfaceWritesDecl(item.writes);
      if (writesCheck.ok) {
        normalizedWrites = item.writes;
      } else {
        diagnostics.push(diagnostic(packId, `resultSurfaces/${id}`, `writes_decl_invalid:${writesCheck.code}`));
      }
    }
    const legacyAnnotationsWrite = Boolean(
      item.annotations && typeof item.annotations === 'object' && item.annotations.write === true,
    );
    surfaces.push({
      id,
      publicId: `pack:${packId}:result:${id}`,
      title: asSmallString(item.title, LIMITS.titleLength) || id,
      ...(typeof item.entry === 'string' ? { entry: item.entry.replace(/\\/g, '/') } : {}),
      artifactTypes,
      modes,
      ...(tabs.length > 0 ? { tabs } : {}),
      ...(legacyAnnotationsWrite ? { annotations: { write: true } } : {}),
      ...(normalizedWrites ? { writes: normalizedWrites } : {}),
      priority: Number.isFinite(item.priority) ? item.priority : 0,
      ...(typeof item.emptyState === 'string'
        ? { emptyState: item.emptyState.slice(0, LIMITS.emptyStateLength) }
        : {}),
    });
  }
  return surfaces;
}

function normalizeUiActions(packId, provides, diagnostics) {
  const raw = Array.isArray(provides.uiActions) ? provides.uiActions.slice(0, LIMITS.uiActions) : [];
  if (provides.uiActions !== undefined && !Array.isArray(provides.uiActions)) {
    diagnostics.push(diagnostic(packId, 'uiActions', 'invalid_shape'));
    return [];
  }
  const actions = [];
  const seen = new Set();
  for (const item of raw) {
    const id = normalizeId(item && item.id);
    const label = asSmallString(item && item.label, LIMITS.titleLength);
    if (!id || !label) {
      diagnostics.push(diagnostic(packId, 'uiActions', 'missing_id_or_label'));
      continue;
    }
    if (seen.has(id)) {
      diagnostics.push(diagnostic(packId, `uiActions/${id}`, 'duplicate_id'));
      continue;
    }
    seen.add(id);
    const surfaceId = normalizeId(item && item.surfaceId);
    actions.push({
      id,
      publicId: `pack:${packId}:action:${id}`,
      label,
      ...(surfaceId ? { surfaceId: `pack:${packId}:${surfaceId}` } : {}),
    });
  }
  return actions;
}

/**
 * BLOCK-339 P1 — 领域快捷意图：`provides.quickIntents = [{ id, cues: string[], tool? }]`。
 * 核心据此判定「用户这句是否在要求某领域的结果动作」，不再硬编码任何领域词。
 * 无声明 = 核心零域词 = 不启用快捷判定（功能仍在工具清单里）。
 */
function normalizeQuickIntents(packId, provides, diagnostics) {
  const raw = Array.isArray(provides.quickIntents) ? provides.quickIntents.slice(0, LIMITS.quickIntents) : [];
  if (provides.quickIntents !== undefined && !Array.isArray(provides.quickIntents)) {
    diagnostics.push(diagnostic(packId, 'quickIntents', 'invalid_shape'));
    return [];
  }
  const intents = [];
  const seen = new Set();
  for (const item of raw) {
    const id = normalizeId(item && item.id);
    if (!id) {
      diagnostics.push(diagnostic(packId, 'quickIntents', 'missing_id'));
      continue;
    }
    if (seen.has(id)) {
      diagnostics.push(diagnostic(packId, `quickIntents/${id}`, 'duplicate_id'));
      continue;
    }
    seen.add(id);
    const cues = (Array.isArray(item.cues) ? item.cues : [])
      .map((cue) => asSmallString(cue, 40))
      .filter(Boolean)
      .slice(0, LIMITS.quickIntentCues);
    if (cues.length === 0) {
      diagnostics.push(diagnostic(packId, `quickIntents/${id}`, 'cues_empty'));
      continue;
    }
    const tool = normalizeId(item && item.tool);
    intents.push({ id, cues, ...(tool ? { tool } : {}) });
  }
  return intents;
}

/**
 * 读取当前安装记录并投影工作面贡献。
 * 根级失败（安装记录不可读等）返回空 packs + diagnostic，不抛错阻断前端。
 */
function loadPackContributions(options = {}) {
  const dataDir = options.dataDir || resolveDataDir();
  const diagnostics = [];
  let installed = [];
  try {
    if (options.testRoot) {
      // 测试 seam（BLOCK-464）：扫目录下含 pack.json 的子目录伪造 installed 记录——
      // 生产路径零变化（不传 testRoot 即走既有 pack-registry 读数）。
      installed = fs.readdirSync(options.testRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => ({ packId: entry.name, packRoot: path.join(options.testRoot, entry.name), enabled: true }))
        .filter((record) => readPackManifest(record.packRoot) !== null);
    } else {
      installed = packRegistry.readInstalledPacks(dataDir);
    }
  } catch (error) {
    return {
      packs: [],
      diagnostics: [diagnostic('unknown', 'packs', 'installed_read_failed', error.message)],
    };
  }

  const packs = [];
  for (const record of installed) {
    if (!record || record.enabled === false) continue;
    const packId = normalizeId(record.packId);
    if (!packId || !record.packRoot) continue;
    const manifest = readPackManifest(record.packRoot);
    if (!manifest) {
      diagnostics.push(diagnostic(packId, 'pack.json', 'manifest_unreadable'));
      continue;
    }
    const provides = manifest.provides;
    if (!provides || typeof provides !== 'object' || Array.isArray(provides)) {
      continue;
    }
    const views = normalizeViews(packId, record.packRoot, provides, diagnostics);
    const resultSurfaces = normalizeResultSurfaces(packId, record.packRoot, provides, diagnostics);
    const uiActions = normalizeUiActions(packId, provides, diagnostics);
    const modalities = normalizePackModalities(packId, provides, diagnostics);
    const quickIntents = normalizeQuickIntents(packId, provides, diagnostics);
    const composeTemplates = normalizeComposeTemplates(packId, provides, diagnostics);
    if (views.length === 0 && resultSurfaces.length === 0 && uiActions.length === 0 && modalities.length === 0 && quickIntents.length === 0 && composeTemplates.length === 0) continue;
    packs.push({
      packId,
      name: asSmallString(manifest.name, LIMITS.titleLength) || packId,
      version: asSmallString(manifest.version, 32) || record.version || '0.0.0',
      views,
      resultSurfaces,
      uiActions,
      modalities,
      quickIntents,
      composeTemplates,
    });
  }
  return { packs, diagnostics };
}

/**
 * 模型/act 执行面使用的扁平 UI action 清单（同一贡献投影，不另建缓存）。
 * 只有带 publicId 的 action/view 可被公共 id 寻址。
 */
function listPackUiActions(options = {}) {
  const { packs } = loadPackContributions(options);
  const actions = [];
  const viewIds = new Set();
  for (const pack of packs) {
    for (const view of pack.views || []) {
      if (view.publicId) viewIds.add(view.publicId);
    }
    for (const action of pack.uiActions || []) {
      if (!action.publicId) continue;
      actions.push({
        id: action.publicId,
        label: action.label,
        packId: pack.packId,
        surfaceId: action.surfaceId || null,
      });
    }
  }
  return { actions, viewIds };
}

module.exports = {
  LIMITS,
  loadPackContributions,
  listPackUiActions,
  resolvePackAssetPath,
  mimeForPackAsset,
};
