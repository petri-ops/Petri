// MAIN-REPO-EXTRACT E1：兼容 adapter — 源码真源在本地独立仓 ../petri-pack-kit（pin 见 pack-kit-repo.pin.json）。
// 宿主注入：kernelVersion 取 Petri 根 package.json 版本（与迁移前 KERNEL_VERSION 行为一致）。
// 抽仓后 __dirname/../../../ 不再指向主仓 package.json：宿主根 = PETRI_HOST_ROOT || cwd。
const kit = require('../../host/packages/pack-sdk/src/index.js');
try { kit.configure({ kernelVersion: require(require('node:path').join(process.env.PETRI_HOST_ROOT || process.cwd(), 'package.json')).version }); } catch { /* 沿用 kit 默认 */ }
module.exports = kit;
