/**
 * BLOCK-511 S2.3 — petri-pack-bio 兄弟仓 pack.json 的可移植解析。
 *
 * 四个 P6 测试此前写死 `/Users/zhangdiandian/...` 个人绝对路径，换机必红。
 * 统一改走 PETRI_PACK_BIO_ROOT（缺省=仓库同级 petri-pack-bio）；
 * 路径不存在时返回 null，由调用方显式 t.skip 并写明原因（不用 try/catch 掩盖）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function packBioRoot() {
  return process.env.PETRI_PACK_BIO_ROOT
    ? path.resolve(process.env.PETRI_PACK_BIO_ROOT)
    : path.resolve(ROOT, '..', 'petri-pack-bio');
}

export function packBioPackPath() {
  return path.join(packBioRoot(), 'pack.json');
}

/** 返回 pack.json 文本；不存在返回 null（调用方显式 skip）。 */
export function readPackBioJson() {
  const file = packBioPackPath();
  if (!fs.existsSync(file)) return null;
  return fs.readFileSync(file, 'utf8');
}

export const PACK_BIO_SKIP_REASON =
  'petri-pack-bio 兄弟仓未配置（设 PETRI_PACK_BIO_ROOT=<path> 启用 P6 pack 声明断言）';

/**
 * W3-06（2026-12-07）：兄弟仓版本陈旧检测——pack.json 仍声明 resultSurfaces（带
 * artifactTypes）或 requires.runtimes = P6 停用契约（方向 B）落地前的旧口径。
 * 此时断言「不应有」必然红，但修复属兄弟仓自己的 roadmap（跨仓更新），不属 petri 侧
 * ——返回陈旧原因串，调用方据此显式 skip 留票（环境型跨仓票，非产品缺陷）。
 */
export function packBioStaleReason() {
  const raw = readPackBioJson();
  if (raw === null) return null;
  let pack;
  try { pack = JSON.parse(raw); } catch { return null; }
  const provides = pack.provides || {};
  const surfaces = provides.resultSurfaces || [];
  const claiming = surfaces.filter((s) => (s.artifactTypes || []).length > 0);
  if (claiming.length > 0) {
    return `sibling petri-pack-bio 仍声明 resultSurfaces（${claiming.map((s) => s.id).join(',')}）——P6 停用契约（方向 B）跨仓更新未同步，留票归兄弟仓 roadmap`;
  }
  if (Array.isArray(pack.requires?.runtimes) && pack.requires.runtimes.length > 0) {
    return `sibling petri-pack-bio 仍声明 requires.runtimes（${pack.requires.runtimes.map((r) => r.pluginId).join(',')}）——item 94 纯内容瘦身跨仓更新未同步，留票归兄弟仓 roadmap`;
  }
  return null;
}
