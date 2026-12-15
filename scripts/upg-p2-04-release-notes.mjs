#!/usr/bin/env node
/**
 * scripts/upg-p2-04-release-notes.mjs — 更新说明注入/校验（UPG-P2-04）。
 *
 * 用法：
 *   node scripts/upg-p2-04-release-notes.mjs --inject --manifest dist/latest-mac.yml --tag v0.0.5 [--optional]
 *   node scripts/upg-p2-04-release-notes.mjs --inject --manifest dist/latest-mac.yml --doc docs/releases/v0.0.5.md
 *   node scripts/upg-p2-04-release-notes.mjs --print --doc docs/releases/v0.0.5.md
 *
 * 说明：从 docs/releases/v<version>.md 抽取「本版范围/候选范围」要点，注入 latest-*.yml
 * 顶层 releaseNotes（electron-updater 同字段）；版本不符即失败；--optional 时产物/文档
 * 缺席按 skipped exit 0（不阻塞既有发布流水）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { injectReleaseNotes, parseReleaseDoc } = require(path.join(ROOT, 'src', 'release-notes.js'));

const args = process.argv.slice(2);
function argValue(name) {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : '';
}
const optional = args.includes('--optional');
const printMode = args.includes('--print');
const injectMode = args.includes('--inject');
const manifestPath = path.resolve(ROOT, argValue('--manifest') || '');
const tag = argValue('--tag');
const explicitDoc = argValue('--doc');
let docPath = explicitDoc ? path.resolve(ROOT, explicitDoc) : '';
if (!docPath && tag) docPath = path.join(ROOT, 'docs', 'releases', `${tag.startsWith('v') ? tag : `v${tag}`}.md`);

function skip(reason) {
  if (optional) {
    console.log(`[release-notes] skipped: ${reason}`);
    process.exit(0);
  }
  console.error(`[release-notes] failed: ${reason}`);
  process.exit(1);
}

if (!printMode && !injectMode) {
  console.error('用法：--inject --manifest <latest-*.yml> (--tag vX | --doc <md>) | --print --doc <md>');
  process.exit(2);
}

if (printMode) {
  if (!docPath || !fs.existsSync(docPath)) skip(`release doc missing: ${docPath || '(unset)'}`);
  const parsed = parseReleaseDoc(fs.readFileSync(docPath, 'utf8'));
  console.log(parsed.notes);
  process.exit(0);
}

if (!fs.existsSync(manifestPath)) skip(`manifest missing: ${manifestPath}`);
if (!docPath) {
  const manifestText = fs.readFileSync(manifestPath, 'utf8');
  const version = (manifestText.match(/^version:\s*(.+)$/m) || [])[1];
  if (!version) {
    console.error('[release-notes] manifest missing version');
    process.exit(1);
  }
  docPath = path.join(ROOT, 'docs', 'releases', `v${String(version).trim()}.md`);
}
if (!fs.existsSync(docPath)) skip(`release doc missing: ${docPath}`);

try {
  const manifestText = fs.readFileSync(manifestPath, 'utf8');
  const docText = fs.readFileSync(docPath, 'utf8');
  const next = injectReleaseNotes(manifestText, docText);
  const parsed = parseReleaseDoc(docText);
  if (next !== manifestText) {
    const tmp = `${manifestPath}.tmp`;
    fs.writeFileSync(tmp, next);
    fs.renameSync(tmp, manifestPath);
  }
  console.log(`[release-notes] injected v${parsed.version} into ${path.relative(ROOT, manifestPath)}`);
} catch (error) {
  console.error(`[release-notes] failed: ${error.message}`);
  process.exit(1);
}
