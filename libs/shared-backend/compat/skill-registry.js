// MAIN-REPO-EXTRACT E3：兼容 adapter — 源码真源在本地独立仓 ../petri-skill-kit（pin 见 skill-kit-repo.pin.json）。
// 宿主注入见 skill-kit-config.js（内置目录 / installed 目录 / pack 读取）。
// 显式命名导出：保证 ESM 动态 import 可静态识别命名导出（cjs-module-lexer）。
const kit = require('./skill-kit-config');
const {
  SkillRegistry, createRegistry, parseSkillManifest, parseSkillMd, normalizeDependencies, validateSkillManifest, loadSkillFromDir, loadBuiltInSkills, loadInstalledSkills, loadPackSkills, installSkillFromDir, uninstallImportedSkill, loadSkillMdEntry, discoverSkills, SOURCE_PRIORITY, SKILL_MANIFEST_VERSION,
} = kit.registry;

module.exports = {
  SkillRegistry, createRegistry, parseSkillManifest, parseSkillMd, normalizeDependencies, validateSkillManifest, loadSkillFromDir, loadBuiltInSkills, loadInstalledSkills, loadPackSkills, installSkillFromDir, uninstallImportedSkill, loadSkillMdEntry, discoverSkills, SOURCE_PRIORITY, SKILL_MANIFEST_VERSION,
};
