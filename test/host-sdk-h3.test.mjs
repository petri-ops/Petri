/**
 * HOST-SDK-H3 HK-01：@petri/host-runtime 0.x 包契约测试
 * （迁移器/备份恢复 + host_* stores + host-policy/host-tools 集成 + 边界正负例）。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const Database = require(path.join(ROOT, 'core/petri-server/node_modules/better-sqlite3'));
const hostRuntime = require(path.join(ROOT, 'core/packages/host-runtime/index.js'));
const hostPolicy = require(path.join(ROOT, 'core/packages/host-policy/index.js'));
const hostTools = require(path.join(ROOT, 'core/packages/host-tools/index.js'));

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function createSqliteDriver(overrides = {}) {
  return {
    open(databasePath, options = {}) {
      const raw = new Database(databasePath, { readonly: options.readOnly === true });
      if (options.busyTimeoutMs) raw.pragma(`busy_timeout = ${Math.floor(options.busyTimeoutMs)}`);
      const db = {
        exec(sql) { raw.exec(sql); },
        prepare(sql) {
          const stmt = raw.prepare(sql);
          return {
            run: (...params) => stmt.run(...params),
            get: (...params) => stmt.get(...params),
            all: (...params) => stmt.all(...params),
          };
        },
        transaction(fn) { return raw.transaction(fn)(); },
        backup(destinationPath) { return raw.backup(destinationPath); },
        pragma(statement) { return raw.pragma(statement); },
        close() { raw.close(); },
      };
      if (overrides.failBackup) {
        db.backup = async () => { throw new Error('backup driver exploded'); };
      }
      if (overrides.failAuditInsert) {
        const originalPrepare = db.prepare;
        db.prepare = (sql) => {
          const stmt = originalPrepare(sql);
          if (/INSERT INTO host_audit_log/i.test(sql)) {
            return { ...stmt, run() { throw new Error('disk full'); } };
          }
          return stmt;
        };
      }
      if (overrides.afterOpen) overrides.afterOpen(db);
      return db;
    },
  };
}

function makeTmpDir(prefix = 'petri-h3-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sqliteQuery(databasePath, sql, params = []) {
  const db = new Database(databasePath, { readonly: true });
  try {
    return db.prepare(sql).all(...params);
  } finally {
    db.close();
  }
}

test('H3 包面与边界：0.x 元数据/导出/文档、冻结 schema 未改、边界门禁正负例与依赖隔离', async () => {
  const pkg = readJson('core/packages/host-runtime/package.json');
  assert.equal(pkg.name, '@petri/host-runtime');
  assert.equal(pkg.version, '0.1.0-preview.0');
  assert.equal(pkg.private, true);
  assert.equal(pkg.main, 'index.js');
  assert.equal(pkg.types, 'index.d.ts');
  assert.equal(pkg.exports['.'].default, './index.js');
  assert.ok(read('core/packages/host-runtime/README.md').trim().length > 80);
  assert.ok(read('core/packages/host-runtime/CHANGELOG.md').includes('0.1.0-preview.0'));
  assert.equal(hostRuntime.HOST_RUNTIME_API_VERSION, 1);
  assert.equal(hostRuntime.HOST_RUNTIME_SCHEMA_VERSION, 1);
  assert.equal(typeof hostRuntime.createHostRuntime, 'function');

  const freeze = readJson('core/packages/kernel/sdk/protocol.v1.freeze.json');
  const schemaSha = sha256Hex(fs.readFileSync(path.join(ROOT, 'core/packages/kernel/sdk/protocol.v1.schema.json')));
  assert.equal(schemaSha, freeze.schemaSha256, 'protocol v1 schema 冻结 sha 不得变化');
  assert.equal(schemaSha, 'ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483');

  const runtimeFiles = [
    'core/packages/host-runtime/index.js',
    'core/packages/host-runtime/lib/common.js',
    'core/packages/host-runtime/lib/migrations.js',
    'core/packages/host-runtime/lib/stores/run-store.js',
    'core/packages/host-runtime/lib/stores/tool-job-store.js',
    'core/packages/host-runtime/lib/stores/local-event-store.js',
    'core/packages/host-runtime/lib/stores/approval-store.js',
    'core/packages/host-runtime/lib/stores/idempotency-store.js',
    'core/packages/host-runtime/lib/stores/artifact-store.js',
    'core/packages/host-runtime/lib/stores/audit-store.js',
  ];
  const runtimeSource = runtimeFiles.map(read).join('\n');
  assert.equal(/require\(['"](?:better-sqlite3|electron|express|petri-server|shared-backend)[^'"]*['"]\)/.test(runtimeSource), false, 'host-runtime 不得绑定宿主或具体 SQLite 包');
  assert.equal(/require\(['"](?:\.\.\/)*kernel\/(?!.*lib\/)/.test(runtimeSource), false, 'host-runtime 不得依赖 kernel 运行时');
  assert.equal(/process\.env/.test(runtimeSource), false, 'host-runtime 不读 env');
  assert.equal(/\bPETRI_[A-Z0-9_]+\b/.test(runtimeSource), false, 'host-runtime 不读取 PETRI_* env');

  const boundary = await import(pathToFileURL(path.join(ROOT, 'scripts/host-sdk-boundary-check.mjs')).href);
  const current = boundary.scanHostSdkBoundary();
  assert.equal(current.ok, true, JSON.stringify(current.violations));
  assert.deepEqual(current.violations, []);
  assert.ok(current.filesScanned >= 30, `expected >=30 host sdk files, got ${current.filesScanned}`);

  const tmp = makeTmpDir('petri-h3-boundary-');
  try {
    const badDir = path.join(tmp, 'core/packages/host-runtime');
    fs.mkdirSync(badDir, { recursive: true });
    fs.writeFileSync(path.join(badDir, 'bad.js'), "const db = require('better-sqlite3');\nconst secret = process.env.PETRI_SECRET;\nconst petri = require('../../petri-server/db');\n");
    const negative = boundary.scanHostSdkBoundary(tmp);
    assert.equal(negative.ok, false);
    assert.ok(negative.violations.some((v) => v.includes('bad.js: forbidden require better-sqlite3')));
    assert.ok(negative.violations.some((v) => v.includes('bad.js: forbidden token process.env')));
    assert.ok(negative.violations.some((v) => v.includes('bad.js: forbidden token PETRI_* env')));
    assert.ok(negative.violations.some((v) => v.includes('bad.js: forbidden relative require')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('host-runtime：选项校验、默认迁移/幂等、生命周期 store_closed/store_unavailable', async () => {
  assert.throws(() => hostRuntime.createHostRuntime(), (error) => error.code === 'invalid_runtime_options');
  assert.throws(() => hostRuntime.createHostRuntime({ dataDir: '', driver: createSqliteDriver() }), (error) => error.code === 'invalid_runtime_options');
  assert.throws(() => hostRuntime.createHostRuntime({ dataDir: '/tmp/x' }), (error) => error.code === 'invalid_runtime_options');
  assert.throws(() => hostRuntime.createHostRuntime({ dataDir: '/tmp/x', driver: createSqliteDriver(), databaseFileName: 'nested/host.db' }), (error) => error.code === 'invalid_runtime_options');
  assert.throws(() => hostRuntime.createHostRuntime({ dataDir: '/tmp/x', driver: createSqliteDriver(), migrations: {} }), (error) => error.code === 'invalid_runtime_options');
  assert.throws(() => hostRuntime.createHostRuntime({ dataDir: '/tmp/x', driver: createSqliteDriver(), clock: 'bad' }), (error) => error.code === 'invalid_runtime_options');
  assert.throws(() => hostRuntime.createHostRuntime({ dataDir: '/tmp/x', driver: createSqliteDriver(), eventRetentionDays: -1 }), (error) => error.code === 'invalid_runtime_options');

  const dir = makeTmpDir();
  const runtime = hostRuntime.createHostRuntime({ dataDir: dir, driver: createSqliteDriver(), databaseFileName: 'custom-host.db' });
  try {
    assert.equal(runtime.apiVersion, 1);
    assert.equal(runtime.dataDir, dir);
    await assert.rejects(() => runtime.runs.get('t1'), (error) => error.code === 'store_unavailable');
    await assert.rejects(() => runtime.backup(), (error) => error.code === 'store_unavailable');
    assert.deepEqual(await runtime.listBackups(), []);
    assert.equal(fs.existsSync(path.join(dir, 'custom-host.db')), false, 'createHostRuntime 不自动建库/迁移');

    const report = await runtime.migrate();
    assert.equal(report.fromVersion, 0);
    assert.equal(report.toVersion, 1);
    assert.deepEqual(report.applied, [{ version: 1, name: 'host_runtime_core' }]);
    assert.equal(report.backupPath, null);
    assert.equal(fs.existsSync(path.join(dir, 'custom-host.db')), true);
    const again = await runtime.migrate();
    assert.deepEqual(again, { fromVersion: 1, toVersion: 1, applied: [], backupPath: null });
    const tables = sqliteQuery(path.join(dir, 'custom-host.db'), "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'host_%' ORDER BY name").map((row) => row.name);
    for (const table of [
      'host_approvals', 'host_artifacts', 'host_audit_log', 'host_idempotency', 'host_local_event_cursors',
      'host_local_events', 'host_runs', 'host_schema_migrations', 'host_tool_jobs',
    ]) assert.ok(tables.includes(table), `missing table ${table}`);
    const ledger = sqliteQuery(path.join(dir, 'custom-host.db'), 'SELECT version, name, checksum, applied_at FROM host_schema_migrations');
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0].name, 'host_runtime_core');
    assert.match(ledger[0].checksum, /^[0-9a-f]{64}$/);
    assert.equal(typeof ledger[0].applied_at, 'string');
  } finally {
    await runtime.close();
    await runtime.close();
    await assert.rejects(() => runtime.runs.get('t1'), (error) => error.code === 'store_closed');
    await assert.rejects(() => runtime.migrate(), (error) => error.code === 'store_closed');
    await assert.rejects(() => runtime.audit.append({ kind: 'x' }), (error) => error.code === 'store_closed');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('host-runtime 迁移器：SQL/up 迁移、checksum、缺迁移、降级、版本冲突、失败回滚与迁移前备份', async () => {
  const v1 = { version: 1, name: 'create_t1', sql: 'CREATE TABLE custom_t1 (id TEXT PRIMARY KEY)' };
  const v2 = {
    version: 2,
    name: 'create_t2_up',
    checksum: 'checksum-v2-fixed',
    up: async ({ db }) => {
      await Promise.resolve();
      db.exec('CREATE TABLE custom_t2 (id TEXT PRIMARY KEY)');
    },
  };
  const v3 = { version: 3, name: 'create_t3', sql: 'CREATE TABLE custom_t3 (id TEXT PRIMARY KEY)' };

  const dir = makeTmpDir();
  let runtime = hostRuntime.createHostRuntime({
    dataDir: dir,
    driver: createSqliteDriver(),
    migrations: [v1, v2],
    clock: () => new Date('2026-01-01T00:00:00.000Z'),
  });
  try {
    const report = await runtime.migrate({ now: new Date('2026-01-02T03:04:05.000Z') });
    assert.equal(report.fromVersion, 0);
    assert.equal(report.toVersion, 2);
    assert.deepEqual(report.applied, [{ version: 1, name: 'create_t1' }, { version: 2, name: 'create_t2_up' }]);
    assert.equal(report.backupPath, null);
    const applied = sqliteQuery(path.join(dir, 'host.db'), 'SELECT version, checksum, applied_at FROM host_schema_migrations ORDER BY version');
    assert.equal(applied.length, 2);
    assert.equal(applied[0].checksum, sha256Hex(v1.sql));
    assert.equal(applied[1].checksum, 'checksum-v2-fixed');
    assert.equal(applied[0].applied_at, '2026-01-02T03:04:05.000Z');
    assert.equal(sqliteQuery(path.join(dir, 'host.db'), "SELECT name FROM sqlite_master WHERE type='table' AND name='custom_t2'").length, 1);
    await runtime.close();

    const mismatch = hostRuntime.createHostRuntime({
      dataDir: dir,
      driver: createSqliteDriver(),
      migrations: [{ version: 1, name: 'create_t1', sql: 'CREATE TABLE custom_t1 (id TEXT PRIMARY KEY, extra TEXT)' }, v2],
    });
    await assert.rejects(() => mismatch.migrate(), (error) => error.code === 'migration_checksum_mismatch' && error.details.version === 1);
    await mismatch.close();

    const downgraded = hostRuntime.createHostRuntime({ dataDir: dir, driver: createSqliteDriver(), migrations: [v1] });
    await assert.rejects(() => downgraded.migrate(), (error) => error.code === 'schema_downgrade_rejected' && error.details.appliedVersion === 2);
    await downgraded.close();

    const next = hostRuntime.createHostRuntime({
      dataDir: dir,
      driver: createSqliteDriver(),
      migrations: [v1, v2, v3],
      clock: () => new Date('2026-02-01T00:00:00.000Z'),
    });
    const nextReport = await next.migrate({ now: new Date('2026-02-01T00:00:00.000Z') });
    assert.equal(nextReport.fromVersion, 2);
    assert.equal(nextReport.toVersion, 3);
    assert.ok(nextReport.backupPath && fs.existsSync(nextReport.backupPath), '已有非空库的后续迁移必须先备份');
    assert.equal(nextReport.backupPath.includes('v2.db'), true);
    const backups = await next.listBackups();
    assert.equal(backups.length, 1);
    assert.equal(backups[0].label, 'pre-migration');
    assert.equal(backups[0].schemaVersion, 2);
    await next.close();

    const dirNoBackup = makeTmpDir();
    let runtimeFirst = hostRuntime.createHostRuntime({ dataDir: dirNoBackup, driver: createSqliteDriver(), migrations: [v1] });
    await runtimeFirst.migrate();
    await runtimeFirst.close();
    const runtimeSecond = hostRuntime.createHostRuntime({ dataDir: dirNoBackup, driver: createSqliteDriver(), migrations: [v1, v2] });
    const noBackupReport = await runtimeSecond.migrate({ backup: false });
    assert.equal(noBackupReport.backupPath, null);
    assert.equal(noBackupReport.toVersion, 2);
    await runtimeSecond.close();
    fs.rmSync(dirNoBackup, { recursive: true, force: true });
  } finally {
    await runtime.close();
  }

  const invalidLists = [
    [null],
    [{ version: 0, name: 'zero', sql: 'SELECT 1' }],
    [{ version: 1, name: 'a', sql: 'SELECT 1' }, { version: 1, name: 'b', sql: 'SELECT 2' }],
    [{ version: 2, name: 'gap', sql: 'SELECT 1' }],
    [{ version: 1, name: 'none' }],
    [{ version: 1, name: 'up-no-checksum', up: () => {} }],
    [{ version: 1, name: 'bad-checksum', sql: 'SELECT 1', checksum: '' }],
    'not-array',
  ];
  for (const migrations of invalidLists) {
    const rt = hostRuntime.createHostRuntime({ dataDir: dir, driver: createSqliteDriver(), migrations: Array.isArray(migrations) ? migrations : undefined });
    if (!Array.isArray(migrations)) {
      assert.throws(() => hostRuntime.createHostRuntime({ dataDir: dir, driver: createSqliteDriver(), migrations }), (error) => error.code === 'invalid_runtime_options');
      await rt.close();
      continue;
    }
    await assert.rejects(() => rt.migrate(), (error) => error.code === 'invalid_migration');
    await rt.close();
  }

  const failDir = makeTmpDir();
  const failing = hostRuntime.createHostRuntime({
    dataDir: failDir,
    driver: createSqliteDriver(),
    migrations: [
      { version: 1, name: 'ok_table', sql: 'CREATE TABLE ok_table (id TEXT)' },
      {
        version: 2,
        name: 'boom_up',
        checksum: 'boom-checksum',
        up: async ({ db }) => {
          db.exec('CREATE TABLE rolled_back_table (id TEXT)');
          await Promise.resolve();
          throw new Error('up exploded');
        },
      },
    ],
  });
  try {
    await assert.rejects(() => failing.migrate(), (error) => error.code === 'migration_failed' && error.details.version === 2 && error.details.name === 'boom_up');
  } finally {
    await failing.close();
  }
  const failTables = sqliteQuery(path.join(failDir, 'host.db'), "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('ok_table','rolled_back_table') ORDER BY name").map((row) => row.name);
  assert.deepEqual(failTables, ['ok_table'], '失败迁移必须回滚且不记录 v2');
  const failLedger = sqliteQuery(path.join(failDir, 'host.db'), 'SELECT version FROM host_schema_migrations ORDER BY version').map((row) => row.version);
  assert.deepEqual(failLedger, [1]);

  const sqlFailDir = makeTmpDir();
  const sqlFail = hostRuntime.createHostRuntime({
    dataDir: sqlFailDir,
    driver: createSqliteDriver(),
    migrations: [
      { version: 1, name: 'ok', sql: 'CREATE TABLE sql_ok (id TEXT)' },
      { version: 2, name: 'bad_sql', sql: 'CREATE TABLE sql_partial (id TEXT); SELECT * FROM missing_table;' },
    ],
  });
  try {
    await assert.rejects(() => sqlFail.migrate(), (error) => error.code === 'migration_failed' && error.details.version === 2);
  } finally {
    await sqlFail.close();
  }
  const partialTables = sqliteQuery(path.join(sqlFailDir, 'host.db'), "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('sql_ok','sql_partial') ORDER BY name").map((row) => row.name);
  assert.deepEqual(partialTables, ['sql_ok']);

  const conflictDir = makeTmpDir();
  const conflictRuntime = hostRuntime.createHostRuntime({
    dataDir: conflictDir,
    driver: createSqliteDriver(),
    migrations: [{ version: 1, name: 'v1', sql: 'CREATE TABLE conflict_v1 (id TEXT)' }],
  });
  try {
    await conflictRuntime.migrate();
  } finally {
    await conflictRuntime.close();
  }
  const raw = new Database(path.join(conflictDir, 'host.db'));
  raw.prepare('INSERT INTO host_schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)').run(3, 'v3', 'manual', '2026-01-01T00:00:00.000Z');
  raw.close();
  const conflict = hostRuntime.createHostRuntime({
    dataDir: conflictDir,
    driver: createSqliteDriver(),
    migrations: [
      { version: 1, name: 'v1', sql: 'CREATE TABLE conflict_v1 (id TEXT)' },
      { version: 2, name: 'v2', sql: 'CREATE TABLE conflict_v2 (id TEXT)' },
      { version: 3, name: 'v3', sql: 'CREATE TABLE conflict_v3 (id TEXT)' },
    ],
  });
  const v3Checksum = sha256Hex('CREATE TABLE conflict_v3 (id TEXT)');
  const rawUpdate = new Database(path.join(conflictDir, 'host.db'));
  rawUpdate.prepare('UPDATE host_schema_migrations SET checksum = ? WHERE version = 3').run(v3Checksum);
  rawUpdate.close();
  try {
    await assert.rejects(() => conflict.migrate(), (error) => error.code === 'migration_version_conflict' && error.details.version === 2);
  } finally {
    await conflict.close();
  }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(failDir, { recursive: true, force: true });
  fs.rmSync(sqlFailDir, { recursive: true, force: true });
  fs.rmSync(conflictDir, { recursive: true, force: true });
});

test('host-runtime backup/list/restore：快照元数据、确认门、完整性/降级拒绝、安全备份与恢复后可用', async () => {
  const dir = makeTmpDir();
  let runtime = hostRuntime.createHostRuntime({
    dataDir: dir,
    driver: createSqliteDriver(),
    clock: () => new Date('2026-03-01T00:00:00.000Z'),
  });
  try {
    await runtime.migrate();
    await runtime.runs.upsert({ taskId: 't1', status: 'completed', createdAt: '2026-03-01T00:00:00.000Z', updatedAt: '2026-03-01T00:00:01.000Z' });
    await runtime.audit.append({ kind: 'before_backup', taskId: 't1', payload: { ok: true } });
    const backup1 = await runtime.backup({ label: 'first', now: new Date('2026-03-02T00:00:00.000Z') });
    assert.match(backup1.path, /backups\/host-2026-03-02T00-00-00-000Z-v1\.db$/);
    assert.match(backup1.sha256, /^[0-9a-f]{64}$/);
    assert.equal(backup1.bytes, fs.statSync(backup1.path).size);
    assert.equal(backup1.schemaVersion, 1);
    assert.equal(backup1.label, 'first');
    assert.ok(fs.existsSync(`${backup1.path}.meta.json`));
    const backup2 = await runtime.backup({ now: new Date('2026-03-02T00:00:00.000Z') });
    assert.notEqual(backup2.path, backup1.path, '同毫秒备份文件名必须避让');
    const listed = await runtime.listBackups();
    assert.equal(listed.length, 2);
    assert.ok(listed.some((item) => item.path === backup1.path && item.label === 'first'));
    assert.equal(listed[0].createdAt >= listed[1].createdAt, true);
    fs.writeFileSync(`${backup1.path}.meta.json`, 'not-json');
    const listedAfterBadMeta = await runtime.listBackups();
    assert.equal(listedAfterBadMeta.some((item) => item.path === backup1.path), false, '损坏 meta 的备份不得列出');
    fs.writeFileSync(`${backup1.path}.meta.json`, `${JSON.stringify({ schemaVersion: 1, createdAt: '2026-03-02T00:00:00.000Z', label: 'first', sha256: backup1.sha256, bytes: backup1.bytes }, null, 2)}\n`);

    await assert.rejects(() => runtime.restoreBackup({ backupPath: backup1.path }), (error) => error.code === 'backup_restore_confirmation_required');
    await assert.rejects(() => runtime.restoreBackup({ backupPath: backup1.path, confirmReplace: false }), (error) => error.code === 'backup_restore_confirmation_required');
    await assert.rejects(() => runtime.restoreBackup({ backupPath: path.join(dir, 'backups', 'missing.db'), confirmReplace: true }), (error) => error.code === 'backup_not_found');
    const outsidePath = path.join(dir, 'outside.db');
    fs.writeFileSync(outsidePath, 'x');
    await assert.rejects(() => runtime.restoreBackup({ backupPath: outsidePath, confirmReplace: true }), (error) => error.code === 'backup_integrity_failed');

    await runtime.audit.append({ kind: 'after_backup_1', payload: {} });
    await runtime.runs.upsert({ taskId: 't2', status: 'running' });
    await runtime.audit.append({ kind: 'after_backup_2', payload: {} });
    assert.equal((await runtime.audit.query()).length, 3);
    assert.equal(await runtime.runs.get('t2') !== null, true);
    await runtime.restoreBackup({ backupPath: backup1.path, confirmReplace: true });
    const afterRestoreAudit = await runtime.audit.query();
    assert.equal(afterRestoreAudit.length, 1);
    assert.equal(afterRestoreAudit[0].kind, 'before_backup');
    assert.equal(await runtime.runs.get('t2'), null);
    assert.equal((await runtime.runs.get('t1')).status, 'completed');
    const backupsAfterRestore = await runtime.listBackups();
    assert.ok(backupsAfterRestore.some((item) => item.label === 'pre-restore'), '恢复前必须生成本地安全备份');
    await runtime.audit.append({ kind: 'post_restore', payload: { ok: true } });
    assert.equal((await runtime.audit.verifyChain()).ok, true);

    const tampered = await runtime.backup({ label: 'tamper-me' });
    const bytes = fs.readFileSync(tampered.path);
    bytes[bytes.length - 1] = bytes[bytes.length - 1] ^ 0xff;
    fs.writeFileSync(tampered.path, bytes);
    await assert.rejects(() => runtime.restoreBackup({ backupPath: tampered.path, confirmReplace: true }), (error) => error.code === 'backup_integrity_failed');
  } finally {
    await runtime.close();
  }

  const failDriver = createSqliteDriver({ failBackup: true });
  const failRuntime = hostRuntime.createHostRuntime({ dataDir: dir, driver: failDriver });
  try {
    await failRuntime.migrate();
    await assert.rejects(() => failRuntime.backup({ label: 'will-fail' }), (error) => error.code === 'backup_failed');
    const backups = await failRuntime.listBackups();
    assert.equal(backups.some((item) => item.label === 'will-fail'), false, '失败备份不得留下可识别条目');
  } finally {
    await failRuntime.close();
  }
  fs.rmSync(dir, { recursive: true, force: true });

  const downgradeDir = makeTmpDir();
  const v1 = { version: 1, name: 'v1', sql: 'CREATE TABLE d_v1 (id TEXT)' };
  const v2 = { version: 2, name: 'v2', sql: 'CREATE TABLE d_v2 (id TEXT)' };
  const runtimeV2 = hostRuntime.createHostRuntime({ dataDir: downgradeDir, driver: createSqliteDriver(), migrations: [v1, v2] });
  let backupV2;
  try {
    await runtimeV2.migrate();
    backupV2 = await runtimeV2.backup();
    assert.equal(backupV2.schemaVersion, 2);
  } finally {
    await runtimeV2.close();
  }
  const runtimeV1 = hostRuntime.createHostRuntime({ dataDir: downgradeDir, driver: createSqliteDriver(), migrations: [v1] });
  try {
    await assert.rejects(() => runtimeV1.restoreBackup({ backupPath: backupV2.path, confirmReplace: true }), (error) => error.code === 'schema_downgrade_rejected' || error.code === 'backup_not_found');
  } finally {
    await runtimeV1.close();
    fs.rmSync(downgradeDir, { recursive: true, force: true });
  }
});

test('host-runtime stores：runs/toolJobs/localEvents（seq/retention/剪枝游标）/approvals 持久化/idempotency/artifacts', async () => {
  const dir = makeTmpDir();
  let now = new Date('2026-04-01T00:00:00.000Z');
  const runtime = hostRuntime.createHostRuntime({
    dataDir: dir,
    driver: createSqliteDriver(),
    clock: () => now,
    idGenerator: (prefix) => `${prefix}_fixed_${Math.random().toString(16).slice(2, 8)}`,
  });
  try {
    await runtime.migrate();
    const run1 = await runtime.runs.upsert({ taskId: 't1', status: 'running', phase: 'AwaitingModel', workspaceId: 'w1', metadata: { a: 1 } });
    assert.equal(run1.status, 'running');
    assert.equal(run1.phase, 'AwaitingModel');
    assert.equal(run1.workspaceId, 'w1');
    assert.equal(run1.metadata.a, 1);
    assert.equal(run1.finishedAt, null);
    const runUpdated = await runtime.runs.upsert({ taskId: 't1', status: 'completed', finishedAt: '2026-04-01T00:00:05.000Z', error: null });
    assert.equal(runUpdated.createdAt, run1.createdAt);
    assert.equal(runUpdated.status, 'completed');
    assert.equal(runUpdated.metadata.a, 1);
    assert.equal(runUpdated.finishedAt, '2026-04-01T00:00:05.000Z');
    await runtime.runs.upsert({ taskId: 't2', status: 'failed', error: { code: 'boom', message: 'bad' }, metadata: { b: 2 } });
    await runtime.runs.upsert({ taskId: 't3', status: 'running' });
    assert.equal((await runtime.runs.get('missing')), null);
    assert.equal((await runtime.runs.list()).length, 3);
    assert.deepEqual((await runtime.runs.list({ status: 'failed' })).map((r) => r.taskId), ['t2']);
    assert.equal((await runtime.runs.list({ limit: 1 })).length, 1);
    await assert.rejects(() => runtime.runs.upsert({ taskId: 't4', status: 'bogus' }), (error) => error.code === 'invalid_store_input');
    await assert.rejects(() => runtime.runs.upsert({ status: 'running' }), (error) => error.code === 'invalid_store_input');
    await assert.rejects(() => runtime.runs.list({ status: 'bogus' }), (error) => error.code === 'invalid_store_input');

    const job1 = await runtime.toolJobs.upsert({ taskId: 't1', callId: 'c1', tool: 'workspace_read', status: 'running', pid: 1234, metadata: { m: 1 } });
    assert.equal(job1.pid, 1234);
    assert.equal(job1.status, 'running');
    const jobUpdated = await runtime.toolJobs.upsert({ taskId: 't1', callId: 'c1', status: 'failed', finishedAt: '2026-04-01T00:00:03.000Z', error: { code: 'timeout', message: 'slow' } });
    assert.equal(jobUpdated.tool, 'workspace_read');
    assert.equal(jobUpdated.status, 'failed');
    assert.equal(jobUpdated.error.code, 'timeout');
    await runtime.toolJobs.upsert({ taskId: 't1', callId: 'c2', tool: 'workspace_write', status: 'completed' });
    assert.equal((await runtime.toolJobs.get('t1', 'c1')).status, 'failed');
    assert.equal((await runtime.toolJobs.get('t1', 'missing')), null);
    assert.deepEqual((await runtime.toolJobs.listByTask('t1')).map((j) => j.callId).sort(), ['c1', 'c2']);
    await assert.rejects(() => runtime.toolJobs.upsert({ taskId: 't1', callId: 'c3', tool: 'x', status: 'bogus' }), (error) => error.code === 'invalid_store_input');

    const ev1 = await runtime.localEvents.append({ taskId: 't1', type: 'tool_call', data: { callId: 'c1' } });
    assert.equal(ev1.localSeq, 1);
    const ev2 = await runtime.localEvents.append({ taskId: 't1', type: 'tool_result', data: { ok: true }, localSeq: 2 });
    assert.equal(ev2.localSeq, 2);
    await assert.rejects(() => runtime.localEvents.append({ taskId: 't1', type: 'bad_seq', localSeq: 4 }), (error) => error.code === 'event_sequence_conflict');
    await assert.rejects(() => runtime.localEvents.append({ type: 'no-task' }), (error) => error.code === 'task_required');
    assert.deepEqual((await runtime.localEvents.listAfter('t1', 1)).map((e) => e.localSeq), [2]);
    assert.equal((await runtime.localEvents.latest('t1')).localSeq, 2);
    assert.equal((await runtime.localEvents.latest('missing')), null);
    await runtime.localEvents.append({ taskId: 't2', type: 'old_event', ts: '2026-03-01T00:00:00.000Z' });
    await runtime.runs.upsert({ taskId: 't2', status: 'completed' });
    await runtime.localEvents.append({ taskId: 't2', type: 'new_event', ts: '2026-04-01T00:00:00.000Z' });
    await runtime.localEvents.append({ taskId: 't3', type: 'old_event', ts: '2026-03-01T00:00:00.000Z' });
    const pruned = await runtime.localEvents.prune({ retentionDays: 10, now: new Date('2026-04-01T12:00:00.000Z') });
    assert.equal(pruned.removed, 1, '默认只清终态任务的旧事件');
    await assert.rejects(() => runtime.localEvents.listAfter('t2', 0), (error) => error.code === 'event_cursor_unavailable' && error.details.prunedThroughSeq === 1);
    assert.deepEqual((await runtime.localEvents.listAfter('t2', 1)).map((e) => e.type), ['new_event']);
    const afterPrune = await runtime.localEvents.append({ taskId: 't2', type: 'after_prune', ts: '2026-04-01T13:00:00.000Z' });
    assert.equal(afterPrune.localSeq, 3, '剪枝后 localSeq 继续单调递增');
    const prunedAll = await runtime.localEvents.prune({ before: '2026-05-01T00:00:00.000Z', terminalOnly: false });
    assert.ok(prunedAll.removed >= 3);
    await assert.rejects(() => runtime.localEvents.listAfter('t3', 0), (error) => error.code === 'event_cursor_unavailable');

    const approvalService = hostPolicy.createApprovalService({ store: runtime.approvals });
    const pending = await approvalService.create({ taskId: 't1', toolName: 'workspace_write', args: { path: 'a.txt', token: 'secret-approval' } });
    assert.equal(pending.status, 'pending');
    assert.equal((await runtime.approvals.listPending('t1')).length, 1);
    assert.equal((await runtime.approvals.get(pending.requestId)).requestId, pending.requestId);
    await approvalService.decide({ requestId: pending.requestId, decision: 'approved', reason: 'ok' });
    assert.equal((await runtime.approvals.get(pending.requestId)).status, 'approved');
    assert.deepEqual(await runtime.approvals.listPending('t1'), []);
    await runtime.approvals.save({ requestId: 'apr_manual', taskId: 't9', status: 'pending', createdAt: '2026-04-01T00:00:00.000Z' });
    assert.equal((await runtime.approvals.get('apr_manual')).requestId, 'apr_manual');
    await runtime.approvals.delete('apr_manual');
    assert.equal(await runtime.approvals.get('apr_manual'), null);
    await runtime.approvals.save({ requestId: 'apr_manual2', taskId: 't9', status: 'pending' });
    await runtime.approvals.clearTask('t9');
    assert.equal(await runtime.approvals.get('apr_manual2'), null);

    const ikMeta = { taskId: 't1', callId: 'c1', tool: 'workspace_write' };
    assert.deepEqual(await runtime.idempotency.claim('t1:k1', ikMeta), { claimed: true });
    const inProgress = await runtime.idempotency.claim('t1:k1', ikMeta);
    assert.equal(inProgress.claimed, false);
    assert.equal(inProgress.value, undefined);
    await runtime.idempotency.complete('t1:k1', { ok: true, data: { x: 1 } });
    assert.deepEqual(await runtime.idempotency.get('t1:k1'), { ok: true, data: { x: 1 } });
    assert.deepEqual(await runtime.idempotency.claim('t1:k1', ikMeta), { claimed: false, value: { ok: true, data: { x: 1 } } });
    await runtime.idempotency.set('t1:k2', { ok: true, data: { y: 2 } }, { taskId: 't1', state: 'completed' });
    assert.deepEqual(await runtime.idempotency.get('t1:k2'), { ok: true, data: { y: 2 } });
    await runtime.idempotency.fail('t1:k3', { code: 'tool_failed', message: 'bad' });
    assert.deepEqual(await runtime.idempotency.get('t1:k3'), { code: 'tool_failed', message: 'bad' });
    await runtime.idempotency.delete('t1:k2');
    assert.equal(await runtime.idempotency.get('t1:k2'), null);
    await assert.rejects(() => runtime.idempotency.claim('t1:k4', {}), (error) => error.code === 'invalid_store_input');
    await assert.rejects(() => runtime.idempotency.set('t1:k5', {}, { state: 'bad' }), (error) => error.code === 'invalid_store_input');

    const artifact = await runtime.artifacts.record({ taskId: 't1', path: 'out/a.txt', sha256: 'abc', sizeBytes: 12, metadata: { kind: 'report' } });
    assert.equal(artifact.taskId, 't1');
    assert.equal(artifact.path, 'out/a.txt');
    assert.equal(artifact.sha256, 'abc');
    assert.match(artifact.id, /^art_/);
    const artifact2 = await runtime.artifacts.record({ taskId: 't1', path: 'out/b.txt' });
    assert.equal(artifact2.sha256, null);
    const listedArtifacts = await runtime.artifacts.listByTask('t1');
    assert.equal(listedArtifacts.length, 2);
    assert.deepEqual(listedArtifacts.find((a) => a.path === 'out/a.txt').metadata, { kind: 'report' });
    assert.equal(listedArtifacts.find((a) => a.path === 'out/b.txt').sha256, null);
    assert.equal(listedArtifacts.find((a) => a.path === 'out/b.txt').sizeBytes, null);
    await assert.rejects(() => runtime.artifacts.record({ taskId: 't1', path: '' }), (error) => error.code === 'invalid_store_input');

    // 重启持久化：approvals/idempotency/runs/localEvents/artifacts 均可恢复
    await runtime.close();
    const reopened = hostRuntime.createHostRuntime({ dataDir: dir, driver: createSqliteDriver() });
    try {
      await reopened.migrate();
      assert.deepEqual(await reopened.idempotency.get('t1:k1'), { ok: true, data: { x: 1 } });
      assert.equal((await reopened.approvals.get(pending.requestId)).status, 'approved');
      assert.equal((await reopened.runs.get('t1')).status, 'completed');
      assert.equal((await reopened.artifacts.listByTask('t1')).length, 2);
      assert.deepEqual(await reopened.localEvents.listAfter('t2', 3), []);
      await assert.rejects(() => reopened.localEvents.listAfter('t2', 0), (error) => error.code === 'event_cursor_unavailable' && error.details.prunedThroughSeq === 3);
    } finally {
      await reopened.close();
    }
  } finally {
    await runtime.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('host-runtime audit：脱敏/链式 hash/query/export/verifyChain/篡改检测/写入失败 fail-closed', async () => {
  const dir = makeTmpDir();
  let seqCounter = 0;
  const runtime = hostRuntime.createHostRuntime({
    dataDir: dir,
    driver: createSqliteDriver(),
    clock: () => new Date('2026-05-01T00:00:00.000Z'),
    idGenerator: (prefix) => `${prefix}_${(seqCounter += 1)}`,
  });
  try {
    await runtime.migrate();
    const first = await runtime.audit.append({
      kind: 'tool_call', taskId: 't1', actor: 'user',
      payload: { path: 'a.txt', token: 'super-secret-audit-token' },
      at: '2026-05-01T00:00:01.000Z',
    });
    assert.equal(first.seq, 1);
    assert.equal(first.prevHash, null);
    assert.equal(first.payload.token, '[REDACTED]');
    assert.equal(JSON.stringify(first).includes('super-secret-audit-token'), false);
    assert.match(first.hash, /^[0-9a-f]{64}$/);
    const second = await runtime.audit.append({ kind: 'tool_result', taskId: 't1', payload: { ok: true } });
    assert.equal(second.seq, 2);
    assert.equal(second.prevHash, first.hash);
    assert.equal((await runtime.audit.verifyChain()).ok, true);
    assert.deepEqual((await runtime.audit.query({ kind: 'tool_call' })).map((r) => r.seq), [1]);
    assert.deepEqual((await runtime.audit.query({ taskId: 't1', since: '2026-05-01T00:00:01.000Z' })).length, 1);
    assert.equal((await runtime.audit.query({ limit: 1 })).length, 1);
    const jsonExport = await runtime.audit.export({ format: 'json' });
    const parsed = JSON.parse(jsonExport);
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.records.length, 2);
    assert.equal(JSON.stringify(parsed).includes('super-secret-audit-token'), false);
    const jsonl = await runtime.audit.export({ format: 'jsonl' });
    const lines = jsonl.trim().split('\n');
    assert.equal(lines.length, 3);
    assert.equal(JSON.parse(lines[0]).schemaVersion, 1);
    assert.equal(JSON.parse(lines[1]).seq, 1);
    await assert.rejects(() => runtime.audit.append({ kind: '' }), (error) => error.code === 'invalid_store_input');
    await assert.rejects(() => runtime.audit.append({ kind: 'x', payload: 'bad' }), (error) => error.code === 'invalid_store_input');
    await assert.rejects(() => runtime.audit.export({ format: 'xml' }), (error) => error.code === 'invalid_store_input');
    await runtime.close();

    const raw = new Database(path.join(dir, 'host.db'));
    raw.prepare('UPDATE host_audit_log SET payload_json = ? WHERE seq = 2').run(JSON.stringify({ ok: false }));
    raw.close();
    const reopened = hostRuntime.createHostRuntime({ dataDir: dir, driver: createSqliteDriver() });
    try {
      await reopened.migrate();
      const broken = await reopened.audit.verifyChain();
      assert.equal(broken.ok, false);
      assert.equal(broken.brokenAtSeq, 2);
      assert.equal(broken.checked, 2);
    } finally {
      await reopened.close();
    }
  } finally {
    await runtime.close();
  }
  fs.rmSync(dir, { recursive: true, force: true });

  const failDir = makeTmpDir();
  const failingAudit = hostRuntime.createHostRuntime({ dataDir: failDir, driver: createSqliteDriver({ failAuditInsert: true }) });
  try {
    await failingAudit.migrate();
    await assert.rejects(() => failingAudit.audit.append({ kind: 'will_fail', payload: { ok: true } }), (error) => error.code === 'audit_write_failed');
    assert.equal((await failingAudit.audit.query()).length, 0, '审计写失败不得留下部分记录');
  } finally {
    await failingAudit.close();
    fs.rmSync(failDir, { recursive: true, force: true });
  }
});

test('host-runtime 与 host-policy/host-tools 集成：runtime.approvals 驱动审批、runtime.idempotency/audit 驱动 dispatcher', async () => {
  const dir = makeTmpDir();
  const runtime = hostRuntime.createHostRuntime({
    dataDir: dir,
    driver: createSqliteDriver(),
    clock: () => new Date('2026-06-01T00:00:00.000Z'),
  });
  try {
    await runtime.migrate();
    let presented = null;
    const approvals = hostPolicy.createApprovalService({
      store: runtime.approvals,
      presenter: {
        async requestApproval(presentation) {
          presented = presentation;
          return { approved: true, reason: 'ok' };
        },
      },
    });
    const resolution = await approvals.requestAndWait({
      taskId: 't_int', toolName: 'workspace_write', args: { path: 'a.txt', token: 'secret' },
    });
    assert.equal(resolution.approved, true);
    assert.equal(presented.toolName, 'workspace_write');
    assert.equal((await runtime.approvals.listPending('t_int')).length, 0);

    const policy = hostPolicy.createPolicyEngine({
      rules: [
        { id: 'allow-read', priority: 10, match: { readOnly: true }, action: 'allow' },
        { id: 'ask-write', priority: 20, match: { toolName: 'idem_write' }, action: 'ask', reason: 'ask write' },
      ],
      defaultDecision: 'approval',
    });
    let executions = 0;
    const idemWrite = hostTools.defineTool({
      manifestVersion: 1,
      name: 'idem_write',
      description: 'idem write',
      inputSchema: { type: 'object' },
      source: { kind: 'host', id: 'h3-test' },
      permission: { capability: 'workspace.write', readOnly: false, destructive: false, needsApproval: true, riskTier: 'R2', sideEffect: 'workspace-write' },
      idempotency: { mode: 'keyed', keyStrategy: 'explicit-confirmation' },
      execution: { timeoutMs: 5000, cancellable: true, concurrentSafe: false },
      errorModel: 'tool-contract-v2',
      audit: { eventTypes: ['tool_call', 'tool_result'], replayable: true },
    }, async (args) => {
      executions += 1;
      return { ok: true, data: { args } };
    });
    const readTool = hostTools.defineTool({
      manifestVersion: 1,
      name: 'read_tool',
      description: 'read',
      inputSchema: { type: 'object' },
      source: { kind: 'host', id: 'h3-test' },
      permission: { capability: 'workspace.read', readOnly: true, destructive: false, needsApproval: false, riskTier: 'R0', sideEffect: 'none' },
      idempotency: { mode: 'pure', keyStrategy: 'none' },
      execution: { timeoutMs: 5000, cancellable: true, concurrentSafe: true },
      errorModel: 'tool-contract-v2',
      audit: { eventTypes: ['tool_call', 'tool_result'], replayable: true },
    }, async () => ({ ok: true, data: { read: true } }));
    const registry = hostTools.createToolRegistry([idemWrite, readTool]);
    const dispatcher = hostTools.createProtocolToolDispatcher({
      registry,
      policy,
      approval: approvals,
      idempotencyStore: runtime.idempotency,
      audit: runtime.audit,
    });
    const call1 = await dispatcher.dispatch({
      callId: 'call_1', tool: 'idem_write', arguments: { path: 'a.txt' }, idempotencyKey: 't_int:call_1',
    }, { taskId: 't_int' });
    assert.equal(call1.ok, true);
    const call2 = await dispatcher.dispatch({
      callId: 'call_2', tool: 'idem_write', arguments: { path: 'a.txt' }, idempotencyKey: 't_int:call_1',
    }, { taskId: 't_int' });
    assert.equal(call2.ok, true);
    assert.equal(executions, 1, 'runtime.idempotency 持久化 claim/complete 驱动重放不重复执行');
    const readCall = await dispatcher.dispatch({
      callId: 'call_3', tool: 'read_tool', arguments: {},
    }, { taskId: 't_int' });
    assert.equal(readCall.ok, true);
    const auditRecords = await runtime.audit.query();
    assert.ok(auditRecords.some((record) => record.kind === 'tool_call' && record.payload.tool === 'idem_write'));
    assert.ok(auditRecords.some((record) => record.kind === 'tool_result'));
    assert.equal((await runtime.audit.verifyChain()).ok, true);
    assert.equal((await runtime.idempotency.get('t_int:call_1')).ok, true);
  } finally {
    await runtime.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
