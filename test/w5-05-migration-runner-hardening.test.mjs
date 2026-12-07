/**
 * W5-05 — 迁移运行器加固（repair-roadmap-2026-12-07 §W5-05 · HK-01）。
 *
 * 缺陷（2026-12-06 审查实测）：迁移失败静默放行（主进程只打一行日志继续启动，packaged 态
 * 无人看见）；runner 只比 MAX(version)（缺中间行不补跑）；库版本高于代码不检测；
 * 已应用文件被改写不校验；无迁移前备份。
 *
 * 契约（runMigrations 逐项）：
 *  1) 缺中间行补跑：schema_migrations 缺 v1 但 v1/v2 文件在 → v1 被补跑；
 *  2) 已应用文件改写检测：checksum 不符 → fail（不继续跑 pending）；
 *  3) 库版本高于代码（降级）→ fail；
 *  4) 有 pending 时先落迁移前备份（.pre-migration-*.bak 在场）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require_ = createRequire(import.meta.url);
const { runMigrations, loadDatabaseConstructor } = require_(path.join(ROOT, 'src', 'migration-runner.js'));
const Database = loadDatabaseConstructor();
const crypto = require_('node:crypto');

function fixture(opts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w5-05-mig-'));
  const dbPath = path.join(dir, 'petri.db');
  const migDir = path.join(dir, 'migrations');
  fs.mkdirSync(migDir, { recursive: true });
  if (opts.v1) fs.writeFileSync(path.join(migDir, '001_w5_a.sql'), opts.v1);
  if (opts.v2) fs.writeFileSync(path.join(migDir, '002_w5_b.sql'), opts.v2);
  // 预置已应用状态
  const db = new Database(dbPath);
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')), checksum TEXT)");
  for (const v of opts.applied || []) {
    const file = v === 1 ? opts.v1 : opts.v2;
    const checksum = opts.noChecksum ? null : crypto.createHash('sha256').update(file).digest('hex');
    db.prepare('INSERT INTO schema_migrations(version, checksum) VALUES(?, ?)').run(v, checksum);
  }
  db.close();
  return { dir, dbPath, migDir };
}

test('W5-05 契约 1：缺中间行补跑（applied={2}、文件 1+2 在 → v1 被补跑）', async () => {
  const f = fixture({
    v1: 'CREATE TABLE w5_t1 (id INTEGER PRIMARY KEY);',
    v2: 'CREATE TABLE w5_t2 (id INTEGER PRIMARY KEY);',
    applied: [2],
  });
  const version = await runMigrations(f.dbPath, f.migDir);
  assert.equal(version, 2);
  const db = new Database(f.dbPath, { readonly: true });
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'w5_%'").all().map((r) => r.name).sort();
  db.close();
  // fixture 只登记了 v2 的 applied 行（未真跑其 SQL），故补跑面=v1 → w5_t1 在场；
  // 旧 MAX(version)=2 口径会跳过 v1（实读恒 ['w5_t2'] 缺席）——这正是被修的缺陷形态。
  assert.deepEqual(tables, ['w5_t1'], `v1 必须被补跑（实读 ${JSON.stringify(tables)}）`);
});

test('W5-05 契约 2：已应用文件被改写 → fail（checksum 不符，不继续）', async () => {
  const f = fixture({
    v1: 'CREATE TABLE w5_t1 (id INTEGER PRIMARY KEY);',
    v2: 'CREATE TABLE w5_t2 (id INTEGER PRIMARY KEY);',
    applied: [1],
  });
  // 篡改已应用的 v1 文件内容（checksum 失配）
  fs.writeFileSync(path.join(f.migDir, '001_w5_a.sql'), f.v1 + '\n-- tampered');
  await assert.rejects(() => runMigrations(f.dbPath, f.migDir), /checksum/);
});

test('W5-05 契约 3：库版本高于随包文件（降级）→ fail', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w5-05-down-'));
  const dbPath = path.join(dir, 'petri.db');
  const migDir = path.join(dir, 'migrations');
  fs.mkdirSync(migDir, { recursive: true });
  fs.writeFileSync(path.join(migDir, '001_only.sql'), 'CREATE TABLE w5_x (id INTEGER PRIMARY KEY);');
  const db = new Database(dbPath);
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')), checksum TEXT)");
  db.prepare('INSERT INTO schema_migrations(version) VALUES(?)').run(9); // 库声称已到 v9，文件只到 v1
  db.close();
  await assert.rejects(() => runMigrations(dbPath, migDir), /高于随包迁移文件/);
});

test('W5-05 契约 4：有 pending 时先落迁移前备份', async () => {
  const f = fixture({
    v1: 'CREATE TABLE w5_t1 (id INTEGER PRIMARY KEY);',
    applied: [],
  });
  await runMigrations(f.dbPath, f.migDir);
  const backups = fs.readdirSync(f.dir).filter((n) => n.includes('.pre-migration-'));
  assert.equal(backups.length, 1, `迁移前备份必须在场（实读 ${JSON.stringify(fs.readdirSync(f.dir))}）`);
});

test('W5-05 契约 4b：无 pending 时不产生新备份（幂等 boot 零垃圾）', async () => {
  const f = fixture({ v1: 'CREATE TABLE w5_t1 (id INTEGER PRIMARY KEY);', applied: [1] });
  await runMigrations(f.dbPath, f.migDir);
  const backups = fs.readdirSync(f.dir).filter((n) => n.includes('.pre-migration-'));
  assert.deepEqual(backups, [], '无 pending 不得产备份');
});
