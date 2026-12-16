/**
 * RUNTIME-HOTSWAP P4 定向测试：切换前快照校验与恢复（src/main/runtime-snapshot.js）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as snap from '../src/main/runtime-snapshot.js';
const SQLITE_HEADER = 'SQLite format 3\u0000';

function writeFakeSqlite(file, payload) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([Buffer.from(SQLITE_HEADER, 'latin1'), Buffer.from(payload, 'utf8')]));
}

test('snapshotPathFor 命名与 verifySnapshotFile 校验', () => {
  const storeRoot = '/tmp/store';
  assert.equal(snap.snapshotPathFor(storeRoot, '1.0.0', '1.1.0'), path.join(storeRoot, 'snapshots', '1.0.0-to-1.1.0.db'));
  assert.equal(snap.snapshotPathFor(storeRoot, null, '1.1.0'), path.join(storeRoot, 'snapshots', 'none-to-1.1.0.db'));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-snap-'));
  const missing = snap.verifySnapshotFile(path.join(dir, 'nope.db'));
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'snapshot_missing');

  const junk = path.join(dir, 'junk.db');
  fs.writeFileSync(junk, 'not sqlite content at all');
  const bad = snap.verifySnapshotFile(junk);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'snapshot_not_sqlite');

  const good = path.join(dir, 'good.db');
  writeFakeSqlite(good, 'payload-v1');
  const ok = snap.verifySnapshotFile(good);
  assert.equal(ok.ok, true);
  assert.match(ok.sha256, /^[0-9a-f]{64}$/);
  assert.ok(ok.bytes > SQLITE_HEADER.length);
});

test('restoreSnapshotFile：替换目标库并清理 -wal/-shm 侧车；坏快照不触碰目标', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-snap-'));
  const snapshotPath = path.join(dir, 'snap.db');
  writeFakeSqlite(snapshotPath, 'snapshot-content');
  const dbPath = path.join(dir, 'data', 'petri.db');
  writeFakeSqlite(dbPath, 'current-content');
  fs.writeFileSync(`${dbPath}-wal`, 'wal');
  fs.writeFileSync(`${dbPath}-shm`, 'shm');

  const restored = snap.restoreSnapshotFile({ snapshotPath, dbPath });
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.equal(restored.dbPath, dbPath);
  assert.ok(fs.readFileSync(dbPath).toString('latin1').endsWith('snapshot-content'));
  assert.equal(fs.existsSync(`${dbPath}-wal`), false);
  assert.equal(fs.existsSync(`${dbPath}-shm`), false);

  const badSnap = path.join(dir, 'bad.db');
  fs.writeFileSync(badSnap, 'garbage-not-a-sqlite-file-content');
  const refused = snap.restoreSnapshotFile({ snapshotPath: badSnap, dbPath });
  assert.equal(refused.ok, false);
  assert.equal(refused.error, 'snapshot_not_sqlite');
  assert.ok(fs.readFileSync(dbPath).toString('latin1').endsWith('snapshot-content'));

  assert.equal(snap.restoreSnapshotFile({ snapshotPath, dbPath: '' }).error, 'db_path_required');
});
