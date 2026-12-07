/**
 * 品牌图标 B 案集成（owner msg_c125e225fb56）HK-01：
 * 全套文件就位、builder 引用不变、tray 优先单色 template（macOS 菜单栏规范）、旧图备份可回退。
 */
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const size = (rel) => fs.statSync(path.join(ROOT, rel)).size;

test('HK-01-1：新图标全套就位（含 icns/ico/tray/template/iconset）', () => {
  for (const f of ['icon-16.png', 'icon-32.png', 'icon-64.png', 'icon-128.png', 'icon-256.png',
    'icon-512.png', 'icon-1024.png', 'icon.png', 'icon.icns', 'icon.ico', 'icon-tray.png',
    'icon-tray-template.png', 'iconset.iconset', 'icon.iconset']) {
    assert.ok(exists(`icons/${f}`), `缺 icons/${f}`);
  }
});

test('HK-01-2：旧图标备份留档可一键回退（不删旧图）', () => {
  for (const f of ['icon-512.png', 'icon.icns', 'icon.ico', 'icon.png', 'icon.iconset']) {
    assert.ok(exists(`icons-legacy-backup/${f}`), `备份缺 ${f}`);
  }
});

test('HK-01-3：builder/窗口/tray 引用路径不变且文件已替换', () => {
  const builder = read('electron-builder.yml');
  assert.match(builder, /icon:\s*icons\/icon\.icns/);
  assert.match(builder, /icon:\s*icons\/icon\.ico/);
  assert.match(read('src/main/_window-create.js'), /icons.*icon\.png/);
  assert.ok(size('icons/icon.icns') > 100_000);
  assert.ok(size('icons/icon.png') > 100_000);
});

test('HK-01-4：tray 优先单色 template + setTemplateImage（macOS 菜单栏规范）', () => {
  const shell = read('src/main/desktop-shell.js');
  const candidates = shell.slice(shell.indexOf('const candidates'), shell.indexOf('const candidates') + 180);
  assert.match(candidates, /icon-tray-template\.png/);
  assert.ok(candidates.indexOf('icon-tray-template.png') < candidates.indexOf("'icon-tray.png'"));
  assert.match(shell, /setTemplateImage\(true\)/);
});
