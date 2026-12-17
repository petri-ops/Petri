// MAIN-REPO-EXTRACT E3：兼容 adapter — 源码真源在本地独立仓 ../petri-skill-kit（pin 见 skill-kit-repo.pin.json）。
// 纯自检模块（无宿主注入面）。
// 显式命名导出：保证 ESM 动态 import 可静态识别命名导出（cjs-module-lexer）。
const kit = require('./skill-kit-config');
const {
  checkSkillDeps, probeBinSync, preflightSkill, preflightAll, DEPS_STATUS_LABELS,
} = kit.preflight;

module.exports = {
  checkSkillDeps, probeBinSync, preflightSkill, preflightAll, DEPS_STATUS_LABELS,
};
