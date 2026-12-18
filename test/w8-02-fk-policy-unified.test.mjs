/**
 * W8-02 — 同一库文件两进程外键策略统一到 OFF（BLOCK-372 裁决：ON 曾致 179 fail）。
 * 策略模块成为唯一真相，后端/桌面/migration 三个 opener 不再各自声明。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('W8-02 策略模块统一声明 foreign_keys = OFF', () => {
  const src = read('host/shared-backend/core/db-connection-policy.js');
  assert.match(src, /pragma\(['"]foreign_keys = OFF['"]\)/);
  assert.match(src, /CANONICAL_PRAGMAS[\s\S]{0,400}foreign_keys = OFF/);
});

test('W8-02 三 opener 不再各自声明 FK（策略单源）', () => {
  for (const rel of [
    'host/server/db/connection.js',
    'src/database/_db-singleton.js',
    'src/migration-runner.js',
  ]) {
    assert.doesNotMatch(read(rel), /pragma\([`'"][\s]*foreign_keys\s*=/, `${rel} 仍有本地 FK 声明`);
  }
});

test('W8-02 运行时：openDatabase 产出的连接 FK=OFF', async (t) => {
  const os = await import('node:os');
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w802-fk-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
  const Database = require('better-sqlite3');
  const { openDatabase } = require(path.join(ROOT, 'host/shared-backend/core/db-connection-policy.js'));
  const db = openDatabase(path.join(dir, 'fk.db'), { ctor: Database });
  assert.equal(db.pragma('foreign_keys', { simple: true }), 0);
  db.close();
});
