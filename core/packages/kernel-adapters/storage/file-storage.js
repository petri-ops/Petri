'use strict';

/**
 * 文件存储 adapter（实现 @petri/kernel Storage port）。
 * 仅依赖 node:fs/path + kernel.state 规范化；路径由宿主传入，不读宿主环境。
 */
const fs = require('fs');
const path = require('path');
const kernel = require('../../kernel/index.js');

function loadStoreData(storePath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.tasks)) return kernel.state.normalizeStateData(parsed);
  } catch (error) {
    if (!error || error.code !== 'ENOENT') {
      // 损坏/不可读的本地 store 按空状态起点继续（CLI 宿主边界，不阻断任务运行）
    }
  }
  return kernel.state.normalizeStateData({});
}

function saveStoreData(storePath, data) {
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  const tmp = `${storePath}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  fs.renameSync(tmp, storePath);
}

function createFileStorage(storePath) {
  const data = loadStoreData(storePath);
  return {
    data,
    get(key) {
      const found = Object.entries(data).find(([entryKey]) => entryKey === key);
      return found ? found[1] : null;
    },
    set(key, value) {
      Object.defineProperty(data, key, { value, writable: true, enumerable: true, configurable: true });
      saveStoreData(storePath, data);
      return true;
    },
    delete(key) {
      Reflect.deleteProperty(data, key);
      saveStoreData(storePath, data);
      return true;
    },
    list() { return Object.keys(data); },
  };
}

module.exports = { createFileStorage, loadStoreData, saveStoreData };
