// MAIN-REPO-EXTRACT E3：兼容 adapter — 源码真源在本地独立仓 ../petri-skill-kit（pin 见 skill-kit-repo.pin.json）。
// 宿主注入见 skill-kit-config.js（registry / prefs / runtime / schema）。
// 显式命名导出：保证 ESM 动态 import 可静态识别命名导出（cjs-module-lexer）。
const kit = require('./skill-kit-config');
const {
  SkillsSDK, createSkillsSDK, createDefaultSDK, defaultRuntimeFactory, SkillRegistry, createRegistry, discoverSkills, loadBuiltInSkills, loadInstalledSkills, SkillSchema, validateSchemaManifest, applySkillDefaults, SkillRuntime, createSkillRuntime, EXECUTION_STATES, SOURCE_PRIORITY, PARAM_TYPES, SOURCE_TYPES, OUTPUT_TYPES, ERROR_CODES,
} = kit;

module.exports = {
  SkillsSDK, createSkillsSDK, createDefaultSDK, defaultRuntimeFactory, SkillRegistry, createRegistry, discoverSkills, loadBuiltInSkills, loadInstalledSkills, SkillSchema, validateSchemaManifest, applySkillDefaults, SkillRuntime, createSkillRuntime, EXECUTION_STATES, SOURCE_PRIORITY, PARAM_TYPES, SOURCE_TYPES, OUTPUT_TYPES, ERROR_CODES,
};
