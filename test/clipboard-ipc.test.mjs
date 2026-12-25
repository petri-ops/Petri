/**
 * 试用反馈⑫续（owner msg_67a61cb96b68）：复制 ✓ 假成功——execCommand 在 Electron 渲染进程不可靠。
 * 根治=主进程 clipboard IPC：通道登记 + preload 暴露 + copyText 优先 IPC。HK-01 静态契约。
 */
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const channels = read('src/ipc/channels.js');
const preload = read('src/preload.js');
const ipcApp = fs.existsSync(path.join(ROOT, 'src/ipc/app.js')) ? read('src/ipc/app.js') : '';
const helper = read('frontend/src/lib/conversationActions.ts');

test('HK-01-1：剪贴板写通道在唯一注册表登记', () => {
  assert.match(channels, /writeClipboard:\s*['"]app:write-clipboard['"]/);
});

test('HK-01-2：preload 暴露 writeClipboard 包装（invoke 同名通道）', () => {
  assert.match(preload, /writeClipboard:[\s\S]{0,120}ipcRenderer\.invoke\(['"]app:write-clipboard['"]/);
});

test('HK-01-3：copyText 优先走 IPC bridge，execCommand 退为 web 兜底', () => {
  const at = helper.indexOf('export async function copyText');
  assert.ok(at > -1);
  const fn = helper.slice(at, helper.indexOf('\n}', at));
  assert.match(fn, /getBridge\(['"]app['"]\)/);
  assert.ok(fn.indexOf('.writeClipboard(') < fn.indexOf('execCommand('), 'IPC 调用必须先于 execCommand 兜底调用');
});

test('HK-01-4：app:write-clipboard 经 clipboard-write 单点（W3C writeText，必须 await）', () => {
  const shell = read('src/ipc/desktop-shell.js');
  const adapter = read('src/ipc/clipboard-write.js');
  assert.match(shell, /ipcMain\.handle\(CHANNELS\.app\.writeClipboard,\s*async/);
  assert.match(shell, /await writeClipboardText\(text\)/);
  assert.match(shell, /CHANNELS\.app\.writeClipboard/);
  assert.match(adapter, /await requireClipboard\(\)\.writeText\(text\)/);
});

// item 83 打磨批：产物图复制（image 分支）走主进程 clipboard，路径 fail-closed。
test('HK-01-5：app.copyImage 通道登记且 preload 暴露同名包装', () => {
  assert.match(channels, /copyImage:\s*['"]app:copy-image['"]/);
  assert.match(preload, /copyImage:[\s\S]{0,140}ipcRenderer\.invoke\(['"]app:copy-image['"]/);
});

test('HK-01-6：copyImage handler 主进程写图，路径经 fail-closed 校验', () => {
  const shell = read('src/ipc/desktop-shell.js');
  assert.match(shell, /CHANNELS\.app\.copyImage/);
  // Electron 44 已移除 clipboard.writeImage——写图统一经 clipboard-write 单点适配。
  assert.match(shell, /writeClipboardImage\(image\)/);
  assert.doesNotMatch(shell, /clipboard\.writeImage/);
  assert.match(shell, /nativeImage\.createFromPath/);
  assert.match(shell, /resolveGeneratedArtifactPath/);
});
