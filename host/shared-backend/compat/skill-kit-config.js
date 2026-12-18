'use strict';

/**
 * skill-kit-config.js — MAIN-REPO-EXTRACT E3：Petri 宿主对本地独立仓 ../petri-skill-kit
 * （@petri/skill-sdk）的注入 adapter（pin 见 skill-kit-repo.pin.json）。
 *
 * 宿主专属配置集中在此注入，kit 源码零宿主字面量：
 *  - builtInSkillsDir          Petri 内置技能目录 resources/skills
 *  - resolveInstalledSkillsDir PETRI_USER_DATA_DIR/skills → ~/.petri/skills（原 skill-registry 口径）
 *  - readInstalledPacks        pack-registry.readInstalledPacks(resolveDataDir())
 *  - resolveUserStateDir       data-paths.resolveUserStateDir()（用户态根单源）
 *  - prefsSchema               shared-config/config-schema.js（skills-prefs 族形状真相单源）
 *  - logger                    kernel-adapters/lib/logger.js
 */

const os = require('os');
const path = require('path');
const kit = require('../../packages/skill-sdk/src/index.js');

function resolvePetriInstalledSkillsDir() {
  const envPath = process.env.PETRI_USER_DATA_DIR;
  if (envPath) return path.join(envPath, 'skills');
  return path.join(os.homedir(), '.petri', 'skills');
}

kit.configure({
  builtInSkillsDir: path.join(__dirname, '..', '..', '..', 'resources', 'skills'),
  resolveInstalledSkillsDir: resolvePetriInstalledSkillsDir,
  readInstalledPacks: () => require('../domain/pack-registry').readInstalledPacks(require('../core/data-paths').resolveDataDir()),
  resolveUserStateDir: () => require('../core/data-paths').resolveUserStateDir(),
  prefsSchema: require('../../packages/shared-config/config-schema.js'),
  logger: require('../../packages/kernel-adapters/lib/logger.js'),
});

module.exports = kit;
