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
const kit = require('../../vendor/skill-sdk/src/index.js');

function resolvePetriInstalledSkillsDir() {
  const envPath = process.env.PETRI_USER_DATA_DIR;
  if (envPath) return path.join(envPath, 'skills');
  return path.join(os.homedir(), '.petri', 'skills');
}

// 抽仓后真源在 ../petri-shared-backend，__dirname 不再指向主仓 resources/。
// 内置技能目录属宿主注入面：优先 PETRI_RESOURCES_DIR / 打包 resourcesPath，
// 回退 <宿主根>/resources（宿主根 = PETRI_HOST_ROOT 或 cwd，开发态从 Petri 仓根运行）。
function resolveBuiltInSkillsDir() {
  if (process.env.PETRI_RESOURCES_DIR) return path.join(process.env.PETRI_RESOURCES_DIR, 'skills');
  const resourcesPath = /** @type {NodeJS.Process & { resourcesPath?: string }} */ (process).resourcesPath;
  if (resourcesPath) return path.join(resourcesPath, 'skills');
  return path.join(process.env.PETRI_HOST_ROOT || process.cwd(), 'resources', 'skills');
}

kit.configure({
  builtInSkillsDir: resolveBuiltInSkillsDir(),
  resolveInstalledSkillsDir: resolvePetriInstalledSkillsDir,
  readInstalledPacks: () => require('../domain/pack-registry').readInstalledPacks(require('../../libs/libcore/data-paths').resolveDataDir()),
  resolveUserStateDir: () => require('../../libs/libcore/data-paths').resolveUserStateDir(),
  prefsSchema: require('../../vendor/shared-config/config-schema.js'),
  logger: require('../../vendor/kernel-adapters/lib/logger.js'),
});

module.exports = kit;
