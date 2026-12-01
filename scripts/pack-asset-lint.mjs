#!/usr/bin/env node
/**
 * scripts/pack-asset-lint.mjs — 领域包内容资产离线校验脚本（item 94 从运行时迁出收敛）。
 *
 * 原由 core/shared-backend/do-sources.js 与 citation-discipline.js 承载；
 * 领域包重构为纯内容容器后，sources.yaml 解析、引用纪律与三件套自洽检查收敛为
 * 离线资产 lint 脚本（不进入运行时请求链）。
 *
 * 用法：node scripts/pack-asset-lint.mjs [packRoot]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const AUTHORITY_LEVELS = Object.freeze(['official', 'peer-reviewed', 'preprint', 'community']);
export const FRESHNESS_VALUES = Object.freeze(['stable', 'fast']);
export const SOURCE_STATUSES = Object.freeze(['draft', 'confirmed']);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 去注释（整行/行尾 # 前有空格才算注释；URL 里的 # 片段是合法形态）。 */
function stripComment(line) {
  const hashAt = line.indexOf(' #');
  return (hashAt >= 0 ? line.slice(0, hashAt) : line).trimEnd();
}

function parseScalar(value) {
  const trimmed = value.trim();
  if (trimmed === 'null' || trimmed === '') return null;
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function setMapField(map, key, value, lineNo) {
  switch (key) {
    case 'domain': map.domain = value; break;
    case 'status': map.status = value; break;
    case 'updated': map.updated = value; break;
    case 'confirmed_by': map.confirmed_by = value; break;
    default:
      throw new Error(`sources.yaml 第 ${lineNo} 行未知键：${key}（meta 允许 domain/status/updated/confirmed_by）`);
  }
}

function setItemField(item, pair, lineNo) {
  const key = pair[1];
  const value = parseScalar(pair[2]);
  switch (key) {
    case 'id': item.id = value; break;
    case 'name': item.name = value; break;
    case 'url': item.url = value; break;
    case 'authority_level': item.authority_level = value; break;
    case 'freshness': item.freshness = value; break;
    case 'verified_date': item.verified_date = value; break;
    case 'notes': item.notes = value; break;
    default:
      throw new Error(`sources.yaml 第 ${lineNo} 行未知来源字段：${key}（白名单 id/name/url/authority_level/freshness/verified_date/notes）`);
  }
}

/**
 * 严格子集 YAML 解析。遇到 tab 或未知缩进形态 fail-closed 抛错。
 */
export function parseSourcesYaml(text) {
  if (typeof text !== 'string') throw new Error('sources.yaml 内容缺失');
  if (/\t/.test(text)) throw new Error('sources.yaml 含 tab 缩进——只允许空格（严格子集解析拒绝）');
  const lines = text.split('\n').map(stripComment).filter((line) => !line.trim().startsWith('#'));
  const root = {};
  let currentKey = null;
  let currentItem = null;

  for (const [index, raw] of lines.entries()) {
    if (!raw.trim()) continue;
    const indent = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();

    if (indent === 0) {
      const match = trimmed.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
      if (!match) throw new Error(`sources.yaml 第 ${index + 1} 行无法解析（顶层形态）：${trimmed}`);
      currentKey = match[1];
      currentItem = null;
      if (currentKey !== 'meta' && currentKey !== 'sources') {
        throw new Error(`sources.yaml 第 ${index + 1} 行未知顶层键：${currentKey}（只允许 meta/sources）`);
      }
      if (currentKey === 'meta') root.meta = match[2] === '' ? null : parseScalar(match[2]);
      else root.sources = match[2] === '' ? null : parseScalar(match[2]);
      continue;
    }

    if (indent !== 2 && indent !== 4) {
      throw new Error(`sources.yaml 第 ${index + 1} 行缩进异常（只允许 2/4 空格）：${trimmed}`);
    }

    if (indent === 2) {
      const listItem = trimmed.match(/^-\s+(.*)$/);
      if (listItem) {
        if (currentKey !== 'sources') throw new Error(`第 ${index + 1} 行：列表只允许出现在 sources 键下`);
        if (root.sources === null) root.sources = [];
        currentItem = {};
        root.sources.push(currentItem);
        const pair = listItem[1].match(/^([A-Za-z0-9_]+):\s*(.*)$/);
        if (!pair) throw new Error(`sources.yaml 第 ${index + 1} 行无法解析（列表项形态）：${trimmed}`);
        setItemField(currentItem, pair, index + 1);
        continue;
      }
      const pair = trimmed.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
      if (!pair) throw new Error(`sources.yaml 第 ${index + 1} 行无法解析（第 2 层形态）：${trimmed}`);
      if (!currentKey) throw new Error(`第 ${index + 1} 行：键 ${pair[1]} 缺少第 1 层宿主`);
      if (currentKey === 'sources') throw new Error(`第 ${index + 1} 行：sources 下不允许键值对（只允许 - 列表项）`);
      if (currentKey === 'meta') {
        if (root.meta === null) root.meta = {};
        if (typeof root.meta !== 'object') throw new Error(`第 ${index + 1} 行：键 meta 已是标量，不能再挂子键`);
        setMapField(root.meta, pair[1], parseScalar(pair[2]), index + 1);
      } else {
        throw new Error(`第 ${index + 1} 行：sources 下不允许键值对（只允许 - 列表项）`);
      }
      currentItem = null;
      continue;
    }

    if (!currentItem) throw new Error(`第 ${index + 1} 行字段缺少所属列表项：${trimmed}`);
    const pair = trimmed.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (!pair) throw new Error(`sources.yaml 第 ${index + 1} 行无法解析（列表字段形态）：${trimmed}`);
    setItemField(currentItem, pair, index + 1);
  }
  return root;
}

/** sources.yaml 结构校验。返回 { ok, meta, sources, error?, violations? }。 */
export function validateSourcesFile(text) {
  let parsed;
  try {
    parsed = parseSourcesYaml(text);
  } catch (error) {
    return { ok: false, error: error.message };
  }
  const violations = [];
  const meta = parsed && typeof parsed.meta === 'object' && parsed.meta ? parsed.meta : null;
  if (!meta) violations.push('缺 meta 段');
  if (meta) {
    if (!meta.domain) violations.push('meta.domain 缺失');
    if (!SOURCE_STATUSES.includes(meta.status)) violations.push(`meta.status 必须是 ${SOURCE_STATUSES.join('/')}，实际：${meta.status}`);
    if (meta.updated && !ISO_DATE_RE.test(meta.updated)) violations.push('meta.updated 需为 YYYY-MM-DD');
  }
  const sources = Array.isArray(parsed.sources) ? parsed.sources : null;
  if (!sources || sources.length === 0) violations.push('sources 段缺失或为空');
  const seen = new Set();
  for (const source of sources || []) {
    const missingField =
      source.id === undefined || source.id === null || source.id === '' ? 'id'
      : source.name === undefined || source.name === null || source.name === '' ? 'name'
      : source.url === undefined || source.url === null || source.url === '' ? 'url'
      : source.authority_level === undefined || source.authority_level === null || source.authority_level === '' ? 'authority_level'
      : source.freshness === undefined || source.freshness === null || source.freshness === '' ? 'freshness'
      : source.verified_date === undefined || source.verified_date === null || source.verified_date === '' ? 'verified_date'
      : null;
    if (missingField) {
      violations.push(`来源 ${source.id || '(无 id)'} 缺字段 ${missingField}`);
    }
    if (source.authority_level !== undefined && !AUTHORITY_LEVELS.includes(source.authority_level)) {
      violations.push(`来源 ${source.id} authority_level 未知：${source.authority_level}`);
    }
    if (source.freshness !== undefined && !FRESHNESS_VALUES.includes(source.freshness)) {
      violations.push(`来源 ${source.id} freshness 未知：${source.freshness}`);
    }
    if (source.verified_date && !ISO_DATE_RE.test(source.verified_date)) {
      violations.push(`来源 ${source.id} verified_date 需为 YYYY-MM-DD`);
    }
    if (source.id) {
      if (seen.has(source.id)) violations.push(`来源 id 重复：${source.id}`);
      seen.add(source.id);
    }
    if (source.url && !/^https?:\/\//i.test(String(source.url))) {
      violations.push(`来源 ${source.id} url 必须是 http(s)`);
    }
  }
  if (violations.length > 0) return { ok: false, violations, meta: meta || null, sources: sources || [] };
  return { ok: true, meta, sources };
}

/** id → source 索引。 */
export function buildSourceIndex(sources) {
  const index = new Map();
  for (const source of sources || []) {
    if (source && source.id) index.set(source.id, source);
  }
  return index;
}

/** 断言数组逐条核验。返回 { ok, violations: [{ statement, reason }] }。 */
export function checkCitationDiscipline(assertions, sourceIndex) {
  const violations = [];
  for (const assertion of assertions || []) {
    if (!assertion || typeof assertion.statement !== 'string' || !assertion.statement.trim()) {
      violations.push({ statement: String(assertion && assertion.statement), reason: '断言内容缺失' });
      continue;
    }
    const sourceId = typeof assertion.sourceId === 'string' ? assertion.sourceId.trim() : '';
    if (!sourceId) {
      violations.push({ statement: assertion.statement, reason: '领域断言无来源=红' });
      continue;
    }
    if (!sourceIndex || !sourceIndex.has(sourceId)) {
      violations.push({ statement: assertion.statement, reason: `来源不在真理源清单：${sourceId}` });
    }
  }
  return { ok: violations.length === 0, violations };
}

/** 从 SKILL.md / playbook Markdown 提取「依据: <source-id>」行。 */
export function extractPlaybookSourceRefs(markdownText) {
  const refs = [];
  for (const match of String(markdownText || '').matchAll(/^(?:[-*]\s+)?依据:\s*(\S+)\s*$/gm)) {
    refs.push(match[1]);
  }
  return refs;
}

/** 从 taste-samples.md 提取「来源: <source-id>」行。 */
export function extractTasteSampleSourceRefs(markdownText) {
  const refs = [];
  for (const match of String(markdownText || '').matchAll(/^来源:\s*(\S+)\s*$/gm)) {
    refs.push(match[1]);
  }
  return refs;
}

/** 对一个技能参考目录执行三件套（sources.yaml + SKILL.md + taste-samples.md）自洽校验。 */
export function lintPackSkillAssets({ sourcesPath, skillMdPath, tastePath }) {
  const errors = [];
  for (const [label, filePath] of [['sources.yaml', sourcesPath], ['SKILL.md', skillMdPath], ['taste-samples.md', tastePath]]) {
    if (!filePath || !fs.existsSync(filePath)) errors.push(`缺少资产文件 ${label}: ${filePath}`);
  }
  if (errors.length > 0) return { ok: false, errors };

  const sourcesText = fs.readFileSync(sourcesPath, 'utf8');
  const parsed = validateSourcesFile(sourcesText);
  if (!parsed.ok) {
    return { ok: false, errors: parsed.violations || [parsed.error || 'sources.yaml 校验失败'] };
  }
  const index = buildSourceIndex(parsed.sources);

  const skillRefs = extractPlaybookSourceRefs(fs.readFileSync(skillMdPath, 'utf8'));
  if (skillRefs.length === 0) errors.push('SKILL.md 未包含「依据:」来源引用');
  const skillCheck = checkCitationDiscipline(
    skillRefs.map((sourceId) => ({ statement: `SKILL.md 依据 ${sourceId}`, sourceId })),
    index,
  );
  if (!skillCheck.ok) {
    for (const v of skillCheck.violations) errors.push(`${v.statement}: ${v.reason}`);
  }

  const tasteRefs = extractTasteSampleSourceRefs(fs.readFileSync(tastePath, 'utf8'));
  if (tasteRefs.length === 0) errors.push('taste-samples.md 未包含「来源:」标注');
  const tasteCheck = checkCitationDiscipline(
    tasteRefs.map((sourceId) => ({ statement: `品味样本来源 ${sourceId}`, sourceId })),
    index,
  );
  if (!tasteCheck.ok) {
    for (const v of tasteCheck.violations) errors.push(`${v.statement}: ${v.reason}`);
  }

  return {
    ok: errors.length === 0,
    errors,
    meta: parsed.meta,
    sourceCount: parsed.sources.length,
    skillRefCount: skillRefs.length,
    tasteRefCount: tasteRefs.length,
  };
}

function main() {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const argRoot = process.argv[2] || process.env.PETRI_BIO_PACK_ROOT;
  const packRoot = argRoot ? path.resolve(argRoot) : path.resolve(ROOT, '..', 'petri-pack-bio');
  if (!fs.existsSync(packRoot)) {
    console.error(`[pack-asset-lint] SKIP — 领域包目录不存在：${packRoot}`);
    process.exit(0);
  }
  const skillDir = path.join(packRoot, 'skills', 'deseq2-differential-analysis');
  const result = lintPackSkillAssets({
    sourcesPath: path.join(skillDir, 'references', 'sources.yaml'),
    skillMdPath: path.join(skillDir, 'SKILL.md'),
    tastePath: path.join(skillDir, 'references', 'taste-samples.md'),
  });
  if (!result.ok) {
    console.error('[pack-asset-lint] FAIL:');
    for (const err of result.errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  console.log(
    `[pack-asset-lint] PASS (${result.sourceCount} sources, ${result.skillRefCount} SKILL refs, ${result.tasteRefCount} taste refs)`,
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
