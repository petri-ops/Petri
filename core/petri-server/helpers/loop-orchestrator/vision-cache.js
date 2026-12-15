'use strict';

/**
 * helpers/loop-orchestrator/vision-cache.js — BLOCK-155 单 run 读图记忆化缓存。
 *
 * UPG-P0-04 从 loop-orchestrator.js 抽出。与 read_image 工具同源
 * （`readWorkspaceImageDataUrl`：本地/SSH 双变体 + 4MB/白名单守卫）；
 * data URL 按 attachment 相对路径记忆化，多轮迭代不重复读盘
 * （fail-soft：任何失败返回 null，跳过该图）。
 *
 * null 也记忆化：单 run 内瞬态读失败（如 SSH 抖动）不重试——read_image 兜底是
 * 不共享本缓存的独立链路，实际影响有限（换眼评审 Minor-4，取舍留痕）。
 * 不反向 require loop-orchestrator.js。
 */

const { readWorkspaceImageDataUrl } = require('../../agent-tools/vision-image-io');

/**
 * @param {{projectId?: string|null, userId?: string|null}} scope 读图上下文（一次 run 固定）
 * @returns {{read: (relativePath: string) => Promise<string|null>, get: (relativePath: string) => (string|null|undefined)}}
 */
function createVisionImageCache({ projectId, userId }) {
  const cache = new Map();
  const read = async (relativePath) => {
    if (!cache.has(relativePath)) {
      let dataUrl = null;
      try {
        dataUrl = await readWorkspaceImageDataUrl({ projectId, userId }, relativePath);
      } catch {
        dataUrl = null;
      }
      cache.set(relativePath, dataUrl);
    }
    return cache.get(relativePath);
  };
  return {
    read,
    /** 读取已缓存结果（未命中 / 读失败为 undefined / null；与旧 Map#get 同义）。 */
    get: (relativePath) => cache.get(relativePath),
  };
}

module.exports = { createVisionImageCache };
