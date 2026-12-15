'use strict';

// 安装包瘦身：打包末尾移除 source map 与 lockfile（运行时不消费；保留 LICENSE.md 等许可文件）。
const fs = require('fs');
const path = require('path');

const PRUNE_BASENAMES = new Set(['package-lock.json', 'npm-shrinkwrap.json']);

function isPrunableFile(name) {
  return /\.map$/i.test(name) || PRUNE_BASENAMES.has(name);
}

function prunePayloadTree(rootDir, { fsMod = fs } = {}) {
  let removedFiles = 0;
  let removedBytes = 0;
  const walk = (dir) => {
    for (const entry of fsMod.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile() || !isPrunableFile(entry.name)) continue;
      const size = fsMod.statSync(full).size;
      fsMod.rmSync(full, { force: true });
      removedFiles += 1;
      removedBytes += size;
    }
  };
  if (fsMod.existsSync(rootDir)) walk(rootDir);
  return { removedFiles, removedBytes };
}

module.exports = { isPrunableFile, prunePayloadTree };
