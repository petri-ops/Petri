'use strict';

/**
 * skill-archive-install.js — `.skill` 压缩包与技能目录统一安全安装入口（M4-ECOSYSTEM-CLOSEOUT）。
 * - 目录输入直通既有 compat/skill-registry.js#installSkillFromDir（单源，不改 vendor/skill-sdk）；
 * - `.skill` 归档使用系统自带 tar 零依赖解压，先 list 逐条硬拒绝对路径与 `..` 穿越；
 * - 解包后自动查找根目录或单子目录中的 skill.json / SKILL.md，finally 清理临时目录。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { deriveHostPlatform } = require('../../../libs/libcore/host-platform');

const MAX_ARCHIVE_ENTRIES = 500;
const WIN_ABS_RE = /^[A-Za-z]:/;

/**
 * @param {string} filePath
 * @returns {boolean}
 */
function isSupportedSkillArchive(filePath) {
  return typeof filePath === 'string' && /\.skill$/i.test(filePath.trim());
}

/**
 * @param {string} entry
 * @returns {boolean}
 */
function isSafeArchiveEntry(entry) {
  const raw = String(entry || '').trim();
  if (!raw || raw.includes('\0')) return false;
  if (raw.startsWith('/') || raw.startsWith('\\') || WIN_ABS_RE.test(raw)) return false;
  const parts = raw.split(/[\\/]+/);
  return parts.every((seg) => seg !== '..');
}

/**
 * @param {string[]} baseArgs
 * @returns {string[]}
 */
function tarFlags(baseArgs) {
  return deriveHostPlatform() === 'windows-x64' ? ['--force-local', ...baseArgs] : [...baseArgs];
}

/**
 * 安全解压 `.skill` 归档并返回含 manifest 的目录路径。
 * @param {string} archivePath
 * @param {string} destDir
 * @returns {{ ok: true, skillDir: string } | { ok: false, error: string, message: string }}
 */
function extractSkillArchiveSafely(archivePath, destDir) {
  let listing;
  try {
    listing = execFileSync('tar', tarFlags(['-tf', archivePath]), {
      encoding: 'utf8',
      timeout: 15_000,
      maxBuffer: 4 * 1024 * 1024,
    });
  } catch (err) {
    return {
      ok: false,
      error: 'skill_archive_unreadable',
      message: `无法读取 .skill 归档：${err && err.message ? err.message : String(err)}`,
    };
  }
  const entries = String(listing || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (entries.length === 0) {
    return { ok: false, error: 'skill_archive_empty', message: '.skill 归档为空。' };
  }
  if (entries.length > MAX_ARCHIVE_ENTRIES) {
    return { ok: false, error: 'skill_archive_too_many_entries', message: `.skill 归档条目超过上限 ${MAX_ARCHIVE_ENTRIES}。` };
  }
  for (const entry of entries) {
    if (!isSafeArchiveEntry(entry)) {
      return { ok: false, error: 'archive_path_traversal', message: `检测到不安全的归档路径：${entry}` };
    }
  }
  try {
    execFileSync('tar', tarFlags(['-xf', archivePath, '-C', destDir]), {
      timeout: 15_000,
      stdio: 'ignore',
    });
  } catch (err) {
    return {
      ok: false,
      error: 'skill_archive_extract_failed',
      message: `解压 .skill 失败：${err && err.message ? err.message : String(err)}`,
    };
  }

  const hasManifest = (dir) =>
    fs.existsSync(path.join(dir, 'skill.json')) || fs.existsSync(path.join(dir, 'SKILL.md'));
  if (hasManifest(destDir)) {
    return { ok: true, skillDir: destDir };
  }
  const children = fs.readdirSync(destDir, { withFileTypes: true }).filter((d) => d.name !== '__MACOSX');
  if (children.length === 1 && children[0].isDirectory()) {
    const sub = path.join(destDir, children[0].name);
    if (hasManifest(sub)) return { ok: true, skillDir: sub };
  }
  return {
    ok: false,
    error: 'skill_manifest_missing',
    message: '归档内未找到 skill.json 或 SKILL.md。',
  };
}

/**
 * 从目录或 `.skill` 归档安装技能（目录直通 installSkillFromDir）。
 * @param {string} inputPath
 * @param {{ installDirFn?: (dir: string) => any }} [deps]
 */
function installSkillFromPath(inputPath, deps = {}) {
  if (!inputPath || typeof inputPath !== 'string' || !inputPath.trim()) {
    return { ok: false, error: 'dir_required', message: '未提供技能目录或 .skill 路径。' };
  }
  const resolved = path.resolve(inputPath.trim());
  if (!fs.existsSync(resolved)) {
    return { ok: false, error: 'skill_path_not_found', message: `路径不存在：${resolved}` };
  }
  const installFn = typeof deps.installDirFn === 'function'
    ? deps.installDirFn
    : require('../../compat/skill-registry.js').installSkillFromDir;

  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) {
    return installFn(resolved);
  }
  if (!stat.isFile() || !isSupportedSkillArchive(resolved)) {
    return {
      ok: false,
      error: 'unsupported_skill_format',
      message: '仅支持含 skill.json 的技能目录或 .skill 技能包。',
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-skill-drop-'));
  try {
    const extracted = extractSkillArchiveSafely(resolved, tmpDir);
    if (!extracted.ok) return extracted;
    return installFn(extracted.skillDir);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // 临时解压目录清理失败不影响安装返回值
    }
  }
}

module.exports = {
  MAX_ARCHIVE_ENTRIES,
  isSupportedSkillArchive,
  isSafeArchiveEntry,
  extractSkillArchiveSafely,
  installSkillFromPath,
};
