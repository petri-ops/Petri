// MAIN-REPO-EXTRACT E1：兼容 adapter — 源码真源在本地独立仓 ../petri-pack-kit（pin 见 pack-kit-repo.pin.json）。
// 宿主注入：kernelVersion 取 Petri 根 package.json 版本（与迁移前 KERNEL_VERSION 行为一致）。
const kit = require('../../packages/pack-sdk/src/index.js');
try {
  kit.configure({ kernelVersion: require('../../../package.json').version });
} catch { /* 版本不可读：沿用 kit 默认 */ }
module.exports = kit;
