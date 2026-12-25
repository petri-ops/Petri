'use strict';

/**
 * ipc/clipboard-write.js — 主进程剪贴板写单点适配（Electron 44 W3C clipboard API）。
 *
 * 根因（2026-12-25）：Electron 44.7.0 移除了 clipboard.writeImage 等旧同步 API，
 * 只保留 has/read/readText/write/writeText（全部返回 Promise；图像经 ClipboardItem + Blob）。
 * app:write-clipboard / app:copy-image / gen-ui:copy-image 三处曾直接调旧 API，
 * 运行时抛 "clipboard.writeImage is not a function"（writeText 未 await 则假成功）。
 * 三个调用点共用本模块；静态+运行时回归门禁见 test/clipboard-w3c-write.test.mjs。
 */

/** 取主进程 clipboard（W3C 写接口必须齐全，缺一即抛，不静默降级）。 */
function requireClipboard() {
  const { clipboard } = require('electron');
  if (!clipboard || typeof clipboard.write !== 'function' || typeof clipboard.writeText !== 'function') {
    throw new Error('electron clipboard W3C write API unavailable');
  }
  return clipboard;
}

/** 写纯文本。Electron 44 的 writeText 返回 Promise，失败会 reject——调用方必须 await。 */
async function writeClipboardText(text) {
  await requireClipboard().writeText(text);
}

/** 写图像：nativeImage → PNG 字节 → Blob → ClipboardItem('image/png') → clipboard.write。 */
async function writeClipboardImage(image) {
  const { clipboard, ClipboardItem } = require('electron');
  if (!clipboard || typeof clipboard.write !== 'function') {
    throw new Error('electron clipboard W3C write API unavailable');
  }
  if (typeof ClipboardItem !== 'function') {
    throw new Error('electron ClipboardItem unavailable');
  }
  const png = image && typeof image.toPNG === 'function' ? image.toPNG() : null;
  if (!png || png.length === 0) {
    throw new Error('image has no PNG payload');
  }
  const blob = new Blob([png], { type: 'image/png' });
  await clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

module.exports = { writeClipboardText, writeClipboardImage };
