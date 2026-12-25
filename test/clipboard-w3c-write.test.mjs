/**
 * clipboard W3C 写回归门禁（2026-12-25）。
 *
 * 缺陷：Electron 44.7.0 移除 clipboard.writeImage（只留 W3C 风格
 * has/read/readText/write/writeText，全部 Promise），app:copy-image /
 * gen-ui:copy-image 运行时抛 "clipboard.writeImage is not a function"，
 * app:write-clipboard 未 await writeText 则在失败时也返回 true（假成功）。
 * 旧测试只做静态正则匹配 writeImage 字样，API 被删仍全绿——本文件补运行时 mock 覆盖。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const Module = require('node:module');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ── fake electron（精确模拟 Electron 44：clipboard 只有 W3C 写接口，没有 writeImage）──
const state = {
  writeTextCalls: [],
  writeCalls: [],
  failWriteText: false,
  failWrite: false,
};

class FakeClipboardItem {
  constructor(items) {
    this.items = items;
    this.types = Object.keys(items);
  }
}

const fakeElectron = {
  ipcMain: { handle() {} },
  clipboard: {
    writeText: async (text) => {
      state.writeTextCalls.push(text);
      if (state.failWriteText) throw new Error('clipboard unavailable');
    },
    write: async (items) => {
      state.writeCalls.push(items);
      if (state.failWrite) throw new Error('clipboard unavailable');
    },
    has: () => false,
    readText: async () => '',
  },
  ClipboardItem: FakeClipboardItem,
  nativeImage: {
    createFromPath: (filePath) => ({
      isEmpty: () => false,
      toPNG: () => fs.readFileSync(filePath),
    }),
  },
  shell: { openExternal: async () => {} },
  protocol: { registerSchemesAsPrivileged() {}, handle() {} },
};

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') return fakeElectron;
  return originalLoad.call(this, request, parent, isMain);
};
test.after(() => { Module._load = originalLoad; });

function resetState() {
  state.writeTextCalls.length = 0;
  state.writeCalls.length = 0;
  state.failWriteText = false;
  state.failWrite = false;
}

function loadHandlers() {
  const ipcMain = { handlers: new Map(), handle(channel, fn) { this.handlers.set(channel, fn); } };
  fakeElectron.ipcMain = ipcMain;
  const CHANNELS = require(path.join(ROOT, 'src/ipc/channels.js'));
  const { setupDesktopShellIpc } = require(path.join(ROOT, 'src/ipc/desktop-shell.js'));
  const { setupGenUiIpc } = require(path.join(ROOT, 'src/ipc/gen-ui.js'));
  setupDesktopShellIpc({
    desktopShell: {
      getActivitySummary: () => ({}),
      getStatus: () => ({}),
      updatePrefs: () => ({}),
      notify: () => ({}),
      respondQuit: () => ({}),
      previewQuitSummary: () => ({}),
      hideToTray: () => ({}),
      showMainWindow: () => ({}),
    },
    isTestInstance: false,
  });
  setupGenUiIpc();
  return { handlers: ipcMain.handlers, CHANNELS };
}

function listSrcJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listSrcJsFiles(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('静态门禁：src/ 不再调用已移除的 Electron clipboard 旧写 API，写剪贴板只经 clipboard-write 单点', () => {
  const removedCall = /\bclipboard\.(writeImage|writeHTML|writeRTF|writeBookmark|writeFindText|writeBuffer)\s*\(/;
  const directWrite = /\bclipboard\.(write|writeText)\s*\(/;
  const adapter = path.join(ROOT, 'src/ipc/clipboard-write.js');
  for (const file of listSrcJsFiles(path.join(ROOT, 'src'))) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(source, removedCall, `${path.relative(ROOT, file)} 仍调用已移除的 clipboard 旧 API`);
    if (file !== adapter) {
      assert.doesNotMatch(source, directWrite, `${path.relative(ROOT, file)} 绕过 clipboard-write 单点直接写剪贴板`);
    }
  }
});

test('app:write-clipboard：await writeText，成功返回 true', async () => {
  resetState();
  const { handlers, CHANNELS } = loadHandlers();
  const result = await handlers.get(CHANNELS.app.writeClipboard)({}, 'hello');
  assert.equal(result, true);
  assert.deepEqual(state.writeTextCalls, ['hello']);
});

test('app:write-clipboard：writeText reject 时返回 false（不再假成功）', async () => {
  resetState();
  state.failWriteText = true;
  const { handlers, CHANNELS } = loadHandlers();
  const result = await handlers.get(CHANNELS.app.writeClipboard)({}, 'hello');
  assert.equal(result, false);
});

test('app:copy-image：经 ClipboardItem(image/png Blob) 写入，返回 ok', async () => {
  resetState();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-clip-'));
  const prevDataDir = process.env.PETRI_LOCAL_DATA_DIR;
  process.env.PETRI_LOCAL_DATA_DIR = tmp;
  try {
    const dir = path.join(tmp, 'generated', 'generate-image');
    fs.mkdirSync(dir, { recursive: true });
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
    fs.writeFileSync(path.join(dir, 'shot.png'), png);

    const { handlers, CHANNELS } = loadHandlers();
    const result = await handlers.get(CHANNELS.app.copyImage)({}, { kind: 'image', filename: 'shot.png' });
    assert.deepEqual(result, { ok: true });
    assert.equal(state.writeCalls.length, 1);
    const items = state.writeCalls[0];
    assert.equal(items.length, 1);
    const blob = items[0].items['image/png'];
    assert.ok(blob instanceof Blob, 'image/png 必须是 Blob');
    assert.equal(blob.type, 'image/png');
    assert.equal(blob.size, png.length);
  } finally {
    if (prevDataDir === undefined) delete process.env.PETRI_LOCAL_DATA_DIR;
    else process.env.PETRI_LOCAL_DATA_DIR = prevDataDir;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('app:copy-image：clipboard.write reject 时返回 copy_image_failed', async () => {
  resetState();
  state.failWrite = true;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-clip-'));
  const prevDataDir = process.env.PETRI_LOCAL_DATA_DIR;
  process.env.PETRI_LOCAL_DATA_DIR = tmp;
  try {
    const dir = path.join(tmp, 'generated', 'generate-image');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'shot.png'), Buffer.from([1, 2, 3]));

    const { handlers, CHANNELS } = loadHandlers();
    const result = await handlers.get(CHANNELS.app.copyImage)({}, { kind: 'image', filename: 'shot.png' });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'copy_image_failed');
  } finally {
    if (prevDataDir === undefined) delete process.env.PETRI_LOCAL_DATA_DIR;
    else process.env.PETRI_LOCAL_DATA_DIR = prevDataDir;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('gen-ui:copy-image：capturePage 后经 ClipboardItem 写入，返回 ok', async () => {
  resetState();
  const { handlers, CHANNELS } = loadHandlers();
  const { createGenUiSession } = require(path.join(ROOT, 'src/main/gen-ui/scheme.js'));
  const session = createGenUiSession({ filePath: path.join(ROOT, 'tmp-fragment.html'), title: 't', ownerWebContentsId: 7 });
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 9, 9]);
  const event = {
    sender: {
      id: 7,
      isDestroyed: () => false,
      capturePage: async () => ({ isEmpty: () => false, toPNG: () => png }),
    },
  };
  const result = await handlers.get(CHANNELS.genUi.copyImage)(event, {
    sessionId: session.id,
    rect: { x: 0, y: 0, width: 100, height: 80 },
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(state.writeCalls.length, 1);
  const blob = state.writeCalls[0][0].items['image/png'];
  assert.ok(blob instanceof Blob);
  assert.equal(blob.size, png.length);
});

test('gen-ui:copy-image：clipboard.write reject 时返回 failed 而非假成功', async () => {
  resetState();
  state.failWrite = true;
  const { handlers, CHANNELS } = loadHandlers();
  const { createGenUiSession } = require(path.join(ROOT, 'src/main/gen-ui/scheme.js'));
  const session = createGenUiSession({ filePath: path.join(ROOT, 'tmp-fragment.html'), title: 't', ownerWebContentsId: 8 });
  const event = {
    sender: {
      id: 8,
      isDestroyed: () => false,
      capturePage: async () => ({ isEmpty: () => false, toPNG: () => Buffer.from([1]) }),
    },
  };
  const result = await handlers.get(CHANNELS.genUi.copyImage)(event, {
    sessionId: session.id,
    rect: { x: 0, y: 0, width: 10, height: 10 },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'failed');
});
