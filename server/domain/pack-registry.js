// MAIN-REPO-EXTRACT E1：兼容 adapter — 源码真源在本地独立仓 ../petri-pack-kit（pin 见 pack-kit-repo.pin.json）。
// 宿主发现面（兄弟仓 petri-pack-bio / 内置包 resources/built-in-packs / PETRI_PACK_DIRS）留在本 adapter；
// kit 只提供 discoverPacksInDirs 纯函数（不读环境变量、不猜宿主目录约定）。
const fs = require('fs');
const path = require('path');
const kit = require('../../host/packages/pack-sdk/src/registry.js');

function resolveDiscoveryDirs({ projectRoot, extraDirs = [] } = {}) {
  const candidates = [];
  if (projectRoot) {
    candidates.push(path.resolve(projectRoot, '..', 'petri-pack-bio'));
    try {
      const builtInRoot = path.resolve(projectRoot, 'resources', 'built-in-packs');
      if (fs.existsSync(builtInRoot)) {
        const dirs = fs.readdirSync(builtInRoot, { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(builtInRoot, entry.name, 'pack.json')))
          .map((entry) => entry.name)
          .sort();
        for (const name of dirs) candidates.push(path.join(builtInRoot, name));
      }
    } catch { /* 仓内 built-in-packs 不可读：按既有候选继续 */ }
  }
  const envDirs = String(process.env.PETRI_PACK_DIRS || '')
    .split(path.delimiter)
    .map((item) => item.trim())
    .filter(Boolean);
  for (const dir of [...envDirs, ...extraDirs]) candidates.push(path.resolve(dir));
  return candidates;
}

module.exports = {
  ...kit,
  discoverAvailablePacks: (opts = {}) => kit.discoverPacksInDirs(resolveDiscoveryDirs(opts)),
};
