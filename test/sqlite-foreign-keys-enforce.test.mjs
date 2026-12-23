/**
 * sqlite-foreign-keys-enforce.test.mjs — 2026-12-23 用户裁决：
 * canonical SQLite 策略统一 foreign_keys = ON，真实阻断孤儿插入并激活 ON DELETE CASCADE / SET NULL，
 * 启动期只读 foreign_key_check 对老库孤儿行仅告警不删行。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Database = require_(path.join(ROOT, 'server/node_modules/better-sqlite3'));
const { openDatabase } = require_(path.join(ROOT, 'libs/libcore/db-connection-policy.js'));

function applyMigrations(db) {
  const dir = path.join(ROOT, 'src/migrations');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(fs.readFileSync(path.join(dir, file), 'utf8'));
  }
}

test('openDatabase 强制拦截孤儿插入并生效 CASCADE / SET NULL', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-fk-on-'));
  t.after(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} });
  const dbPath = path.join(tmp, 'test.db');
  const db = openDatabase(dbPath, { ctor: Database });
  t.after(() => { try { db.close(); } catch {} });
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);

  applyMigrations(db);

  // 孤儿分支 / 消息插入必须被拒绝
  assert.throws(
    () => db.prepare('INSERT INTO branches (id, project_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('b_orphan', 'p_missing', 'orphan', 1, 1),
    /FOREIGN KEY constraint failed/,
  );

  // 合法树：project -> parent branch -> child branch + message
  db.prepare('INSERT INTO projects (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run('p1', 'proj', 1, 1);
  db.prepare('INSERT INTO branches (id, project_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run('b_parent', 'p1', 'parent', 1, 1);
  db.prepare('INSERT INTO branches (id, project_id, name, parent_branch_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run('b_child', 'p1', 'child', 'b_parent', 1, 1);
  db.prepare('INSERT INTO messages (id, branch_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)').run('m1', 'b_parent', 'user', 'hi', 1);
  db.prepare('INSERT INTO messages (id, branch_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)').run('m2', 'b_child', 'assistant', 'ok', 2);

  // 删除父分支：消息 CASCADE 删除，子分支 parent_branch_id SET NULL 保留
  db.prepare('DELETE FROM branches WHERE id = ?').run('b_parent');
  assert.equal(db.prepare('SELECT count(*) c FROM messages WHERE id = ?').get('m1').c, 0);
  const child = db.prepare('SELECT parent_branch_id FROM branches WHERE id = ?').get('b_child');
  assert.equal(child.parent_branch_id, null);

  // 删除项目：剩余子分支与消息全部 CASCADE 删除
  db.prepare('DELETE FROM projects WHERE id = ?').run('p1');
  assert.equal(db.prepare('SELECT count(*) c FROM branches').get().c, 0);
  assert.equal(db.prepare('SELECT count(*) c FROM messages').get().c, 0);
});

test('server/db/connection.js 启动期只读 foreign_key_check 对存量孤儿告警不删行', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-fk-warn-'));
  t.after(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} });
  const dbPath = path.join(tmp, 'legacy.db');

  // 构造一个带孤儿行的老库（临时关闭外键写入）
  const seed = new Database(dbPath);
  seed.pragma('foreign_keys = OFF');
  applyMigrations(seed);
  seed.prepare('INSERT INTO branches (id, project_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('b_legacy', 'p_gone', 'legacy', 1, 1);
  seed.close();

  const connPath = path.join(ROOT, 'server/db/connection.js');
  const script = `
    const conn = require(${JSON.stringify(connPath)});
    console.log('FK=' + conn.db.pragma('foreign_keys', { simple: true }));
    console.log('ROWS=' + conn.db.prepare("SELECT count(*) c FROM branches WHERE id = 'b_legacy'").get().c);
    conn.db.close();
  `;
  const r = spawnSync(process.execPath, ['-e', script], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, PETRI_DB_PATH: dbPath },
  });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /FK=1/);
  assert.match(r.stdout, /ROWS=1/, '启动期只读体检不得自动删除存量用户行');
  assert.match(`${r.stdout}\n${r.stderr}`, /foreign_key_check 发现 1 条存量违约/);
});
