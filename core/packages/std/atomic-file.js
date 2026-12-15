'use strict';

/**
 * atomic-file.js — 登记表原子写单源（W5-03 / UPG-P0-04 D1 收编至 core/packages/std）。
 *
 * 缺陷（2026-12-06 审查实测）：登记表（领域包/插件/MCP 配置/AI 设置/决策配置/
 * 技能/功能开关/键位/信任策略等）此前多为 writeFileSync 直写——进程中途被杀/
 * 断电/磁盘满会把文件截断成半截 JSON；下一次读取失败按「空」处理后再写入，
 * 整份清单被覆盖成只剩新条目（实测：3 个已装包登记表截断后再装 1 个 → 清单只剩 1）。
 *
 * 语义：同目录唯一临时名（pid 隔离防并发互踩）→ 写全量 → 可选 chmod → rename 覆盖。
 * rename 同目录原子性由 OS 保证（Windows 为 MoveFileEx REPLACE_EXISTING）。
 * 读取侧配合：读失败时保留坏文件并报警（各 store 自行处理，本模块只管写）。
 *
 * 收编注记（W8-08 / UPG-P0-04 D1）：本模块自 core/shared-backend/atomic-file.js 迁入
 * core/packages/std 单源；旧路径保留薄 re-export 兼容既有消费者。新增登记表写路径直接
 * require 本模块；不要再复制 tmp+rename。
 *
 * 跨平台诚实边界（W7-12）：Windows 上无 0600 语义，mode/chmod 仅为最佳努力；
 * 详见 docs/block-446-credential-file-encryption-plan.md §10（Windows 上无 0600 语义）。
 */

const fs = require('fs');
const path = require('path');

/**
 * 原子写 JSON 文件。
 * @param {string} file 目标绝对路径
 * @param {unknown} value 可 JSON 序列化值
 * @param {{ mode?: number, trailingNewline?: boolean, indent?: number }} [opts]
 *   mode: POSIX 权限位（Windows 上无 0600 语义，仅为最佳努力；
 *         诚实边界见 docs/block-446-credential-file-encryption-plan.md §10 / W7-12）
 */
function atomicWriteJson(file, value, opts = {}) {
  const { mode = null, trailingNewline = false, indent = 2 } = opts;
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const text = JSON.stringify(value, null, indent) + (trailingNewline ? '\n' : '');
  fs.writeFileSync(tmp, text, mode != null ? { mode } : undefined);
  if (mode != null && process.platform !== 'win32') {
    try { fs.chmodSync(tmp, mode); } catch { /* 平台差异不阻断 */ }
  }
  fs.renameSync(tmp, file);
  if (mode != null && process.platform !== 'win32') {
    try { fs.chmodSync(file, mode); } catch { /* 同上 */ }
  }
}

module.exports = { atomicWriteJson };
