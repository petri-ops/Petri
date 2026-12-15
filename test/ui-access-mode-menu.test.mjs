import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'frontend/src/components/copilot/SimpleChat/SimpleChatComposer.tsx');

function accessMenuSource() {
  const src = fs.readFileSync(SRC, 'utf8');
  const start = src.indexOf('{accessMenuOpen && (');
  // W3-REM（2026-12-07）右界重锚：PromptEnhanceControls 已上移 textarea 行（位于本块之前），
  // 旧 end 标记 end<start 恒假红。改锚 access 菜单后的稳定注释行（BLOCK-69 知识空间开关）。
  const end = src.indexOf('{/* BLOCK-69 / UI-318', start);
  assert.ok(start >= 0 && end > start, 'access menu block not found');
  return src.slice(start, end);
}

test('UI-303 加映一 — 访问模式菜单只保留完全访问与计划模式', () => {
  const menu = accessMenuSource();
  assert.match(menu, /完全访问/);
  assert.match(menu, /计划模式/);
  assert.doesNotMatch(menu, /项目写/);
  assert.doesNotMatch(menu, /只读模式/);
  assert.doesNotMatch(menu, /setAccessMode\('workspace-write'\)/);
  assert.doesNotMatch(menu, /setAccessMode\('read'\)/);
  assert.equal((menu.match(/<button type="button"/g) || []).length, 2);
});
