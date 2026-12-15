'use strict';

/**
 * @petri/host-runtime — Host SDK 宿主无关本地持久化与生命周期（0.1.0-preview.0）。
 * SQLite driver 注入；不依赖 better-sqlite3/Electron/petri-server/PETRI_* env。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  HOST_RUNTIME_API_VERSION, HOST_RUNTIME_SCHEMA_VERSION, DEFAULT_DATABASE_FILE_NAME, DEFAULT_BUSY_TIMEOUT_MS, DEFAULT_EVENT_RETENTION_DAYS,
} = require('./lib/constants.js');
const {
  runtimeError, isPlainObject, toDate, nowDate, sha256Hex, runTransaction,
} = require('./lib/common.js');
const {
  CREATE_MIGRATIONS_TABLE_SQL, DEFAULT_MIGRATIONS, normalizeMigrations,
} = require('./lib/migrations.js');
const { createRunStore } = require('./lib/stores/run-store.js');
const { createToolJobStore } = require('./lib/stores/tool-job-store.js');
const { createLocalEventStore } = require('./lib/stores/local-event-store.js');
const { createApprovalStore } = require('./lib/stores/approval-store.js');
const { createIdempotencyStore } = require('./lib/stores/idempotency-store.js');
const { createArtifactStore } = require('./lib/stores/artifact-store.js');
const { createAuditStore } = require('./lib/stores/audit-store.js');

const BACKUP_FILE_RE = /\.db$/;
const BACKUP_META_SUFFIX = '.meta.json';

function isInsideDir(target, base) {
  const rel = path.relative(base, target);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function isCorruptionError(error) {
  const message = String(error && error.message ? error.message : error || '');
  return /not a database|malformed|corrupt/i.test(message) || (error && /SQLITE_NOTADB|SQLITE_CORRUPT/i.test(String(error.code || '')));
}

function integrityOk(result) {
  if (typeof result === 'string') return result.trim().toLowerCase() === 'ok';
  if (Array.isArray(result)) {
    if (result.length === 0) return false;
    return result.every((row) => {
      if (typeof row === 'string') return row.trim().toLowerCase() === 'ok';
      if (isPlainObject(row)) {
        const value = row.integrity_check;
        return typeof value === 'string' && value.trim().toLowerCase() === 'ok';
      }
      return false;
    });
  }
  if (isPlainObject(result)) {
    const value = result.integrity_check;
    return typeof value === 'string' && value.trim().toLowerCase() === 'ok';
  }
  return false;
}

function createHostRuntime(options = {}) {
  if (!isPlainObject(options)) throw runtimeError('invalid_runtime_options', 'createHostRuntime requires an options object');
  if (typeof options.dataDir !== 'string' || !options.dataDir.trim()) {
    throw runtimeError('invalid_runtime_options', 'dataDir must be a non-empty string', { field: 'dataDir' });
  }
  if (!options.driver || typeof options.driver !== 'object' || typeof options.driver.open !== 'function') {
    throw runtimeError('invalid_runtime_options', 'driver with open() is required', { field: 'driver' });
  }
  const databaseFileName = options.databaseFileName === undefined ? DEFAULT_DATABASE_FILE_NAME : options.databaseFileName;
  if (typeof databaseFileName !== 'string' || !databaseFileName.trim() || path.basename(databaseFileName) !== databaseFileName) {
    throw runtimeError('invalid_runtime_options', 'databaseFileName must be a file name without path separators', { field: 'databaseFileName' });
  }
  if (options.migrations !== undefined && !Array.isArray(options.migrations)) {
    throw runtimeError('invalid_runtime_options', 'migrations must be an array', { field: 'migrations' });
  }
  if (options.clock !== undefined && typeof options.clock !== 'function') {
    throw runtimeError('invalid_runtime_options', 'clock must be a function', { field: 'clock' });
  }
  if (options.idGenerator !== undefined && typeof options.idGenerator !== 'function') {
    throw runtimeError('invalid_runtime_options', 'idGenerator must be a function', { field: 'idGenerator' });
  }
  if (options.redact !== undefined && typeof options.redact !== 'function') {
    throw runtimeError('invalid_runtime_options', 'redact must be a function', { field: 'redact' });
  }
  if (options.eventRetentionDays !== undefined
    && (typeof options.eventRetentionDays !== 'number' || !Number.isFinite(options.eventRetentionDays) || options.eventRetentionDays < 0)) {
    throw runtimeError('invalid_runtime_options', 'eventRetentionDays must be a non-negative number', { field: 'eventRetentionDays' });
  }

  const dataDir = path.resolve(options.dataDir);
  const databasePath = path.join(dataDir, databaseFileName);
  const backupsDir = path.join(dataDir, 'backups');
  const driver = options.driver;
  const clock = options.clock;
  const idGenerator = options.idGenerator;
  const redact = options.redact;
  const eventRetentionDays = options.eventRetentionDays === undefined ? DEFAULT_EVENT_RETENTION_DAYS : options.eventRetentionDays;
  const migrationsInput = options.migrations === undefined ? DEFAULT_MIGRATIONS : options.migrations.slice();
  const state = { db: null, closed: false, migrated: false };

  function closeDbQuietly() {
    if (!state.db) return;
    try { state.db.close(); } catch { /* close is best effort */ }
    state.db = null;
    state.migrated = false;
  }

  function requireDb() {
    if (state.closed) throw runtimeError('store_closed', 'Host runtime is closed');
    if (!state.db || !state.migrated) throw runtimeError('store_unavailable', 'Host runtime is not migrated; call migrate() first');
    return state.db;
  }

  function openMainDatabase() {
    let db;
    try {
      db = driver.open(databasePath, { busyTimeoutMs: DEFAULT_BUSY_TIMEOUT_MS });
    } catch (error) {
      if (isCorruptionError(error)) throw runtimeError('database_corrupt_or_unreadable', 'Host database is corrupt or unreadable');
      throw runtimeError('store_unavailable', error && error.message ? error.message : 'Host database could not be opened');
    }
    if (!db || typeof db.exec !== 'function' || typeof db.prepare !== 'function' || typeof db.close !== 'function') {
      throw runtimeError('store_unavailable', 'SQLite driver returned an invalid database handle');
    }
    if (typeof db.pragma === 'function') {
      try {
        db.pragma(`busy_timeout = ${DEFAULT_BUSY_TIMEOUT_MS}`);
        db.pragma('journal_mode = WAL');
      } catch (error) {
        try { db.close(); } catch { /* ignore */ }
        if (isCorruptionError(error)) throw runtimeError('database_corrupt_or_unreadable', 'Host database pragma failed: corrupt database');
        throw runtimeError('store_unavailable', 'Host database pragma setup failed');
      }
    }
    return db;
  }

  function readMaxApplied(db) {
    try {
      const row = db.prepare('SELECT MAX(version) AS max_version FROM host_schema_migrations').get();
      if (!row || row.max_version === null || row.max_version === undefined) return 0;
      return Number(row.max_version);
    } catch {
      return 0;
    }
  }

  async function createBackupInternal(backupOptions = {}) {
    const db = state.db;
    if (!db) throw runtimeError('store_unavailable', 'Host runtime database is not open');
    const now = backupOptions.now === undefined ? nowDate(clock) : toDate(backupOptions.now);
    if (!now) throw runtimeError('backup_failed', 'Invalid backup timestamp');
    const schemaVersion = backupOptions.schemaVersionOverride !== undefined
      ? Number(backupOptions.schemaVersionOverride)
      : readMaxApplied(db);
    const label = backupOptions.label === undefined || backupOptions.label === null ? undefined : String(backupOptions.label);
    try {
      fs.mkdirSync(backupsDir, { recursive: true });
    } catch (error) {
      throw runtimeError('backup_failed', `Could not create backups directory: ${error && error.message ? error.message : 'error'}`);
    }
    const baseStamp = now.toISOString().replace(/[:.]/g, '-');
    let target = path.join(backupsDir, `host-${baseStamp}-v${schemaVersion}.db`);
    let bumpMs = 0;
    while (fs.existsSync(target)) {
      bumpMs += 1;
      const bumped = new Date(now.getTime() + bumpMs).toISOString().replace(/[:.]/g, '-');
      target = path.join(backupsDir, `host-${bumped}-v${schemaVersion}.db`);
    }
    const tempPath = `${target}.tmp-${crypto.randomBytes(6).toString('hex')}`;
    const metaPath = `${target}${BACKUP_META_SUFFIX}`;
    const tempMetaPath = `${metaPath}.tmp-${crypto.randomBytes(4).toString('hex')}`;
    let wroteTarget = false;
    let wroteMeta = false;
    try {
      await Promise.resolve(db.backup(tempPath));
      if (!fs.existsSync(tempPath)) throw new Error('driver backup produced no file');
      const buffer = fs.readFileSync(tempPath);
      const sha256 = sha256Hex(buffer);
      const bytes = buffer.length;
      const meta = {
        schemaVersion,
        createdAt: now.toISOString(),
        ...(label !== undefined ? { label } : {}),
        sha256,
        bytes,
      };
      fs.writeFileSync(tempMetaPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
      fs.renameSync(tempPath, target);
      wroteTarget = true;
      fs.renameSync(tempMetaPath, metaPath);
      wroteMeta = true;
      return {
        path: target,
        sha256,
        bytes,
        schemaVersion,
        createdAt: now.toISOString(),
        ...(label !== undefined ? { label } : {}),
      };
    } catch (error) {
      try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch { /* ignore */ }
      try { if (fs.existsSync(tempMetaPath)) fs.unlinkSync(tempMetaPath); } catch { /* ignore */ }
      try { if (wroteTarget && !wroteMeta && fs.existsSync(target)) fs.unlinkSync(target); } catch { /* ignore */ }
      try { if (wroteMeta) fs.rmSync(metaPath, { force: true }); } catch { /* ignore */ }
      if (error && error.code === 'backup_failed') throw error;
      throw runtimeError('backup_failed', `Backup failed: ${error && error.message ? error.message : 'error'}`);
    }
  }

  async function migrate(migrateOptions = {}) {
    if (state.closed) throw runtimeError('store_closed', 'Host runtime is closed');
    if (!isPlainObject(migrateOptions)) throw runtimeError('invalid_store_input', 'migrate options must be an object');
    const migrationList = normalizeMigrations(migrationsInput);
    let justOpened = false;
    let nonEmptyBefore = false;
    try {
      if (!state.db) {
        try {
          fs.mkdirSync(dataDir, { recursive: true });
        } catch (error) {
          throw runtimeError('store_unavailable', `Could not create dataDir: ${error && error.message ? error.message : 'error'}`);
        }
        try {
          const stat = fs.statSync(databasePath);
          nonEmptyBefore = stat.size > 0;
        } catch {
          nonEmptyBefore = false;
        }
        state.db = openMainDatabase();
        state.migrated = false;
        justOpened = true;
      } else {
        nonEmptyBefore = true;
      }
      const db = state.db;
      db.exec(CREATE_MIGRATIONS_TABLE_SQL);
      const rows = db.prepare('SELECT version, name, checksum, applied_at FROM host_schema_migrations ORDER BY version ASC').all();
      const codeByVersion = new Map(migrationList.map((m) => [m.version, m]));
      const appliedVersions = new Set();
      let maxApplied = 0;
      for (const row of rows) {
        const version = Number(row.version);
        if (!Number.isInteger(version) || version < 1) {
          throw runtimeError('database_corrupt_or_unreadable', 'Migration ledger contains an invalid version');
        }
        appliedVersions.add(version);
        if (version > maxApplied) maxApplied = version;
      }
      const maxCode = migrationList.length ? migrationList.at(-1).version : 0;
      if (maxApplied > maxCode) {
        throw runtimeError('schema_downgrade_rejected', `Database schema v${maxApplied} is newer than supported v${maxCode}`, {
          appliedVersion: maxApplied, supportedVersion: maxCode,
        });
      }
      for (const row of rows) {
        const version = Number(row.version);
        const code = codeByVersion.get(version);
        if (!code) throw runtimeError('migration_missing', `Applied migration v${version} is missing from code`, { version });
        const recorded = String(row.checksum === undefined || row.checksum === null ? '' : row.checksum);
        if (recorded !== code.checksum) {
          throw runtimeError('migration_checksum_mismatch', `Migration v${version} checksum mismatch`, {
            version, recorded, expected: code.checksum,
          });
        }
      }
      const pending = migrationList.filter((m) => !appliedVersions.has(m.version));
      for (const migration of pending) {
        if (migration.version < maxApplied) {
          throw runtimeError('migration_version_conflict', `Migration v${migration.version} is pending below applied v${maxApplied}`, {
            version: migration.version, appliedVersion: maxApplied,
          });
        }
      }
      if (pending.length === 0) {
        state.migrated = true;
        return { fromVersion: maxApplied, toVersion: maxApplied, applied: [], backupPath: null };
      }
      let backupPath = null;
      if (migrateOptions.backup !== false && nonEmptyBefore) {
        const backupInfo = await createBackupInternal({
          label: 'pre-migration',
          now: migrateOptions.now,
          schemaVersionOverride: maxApplied,
        });
        backupPath = backupInfo.path;
      }
      const applied = [];
      for (const migration of pending) {
        const now = migrateOptions.now === undefined ? nowDate(clock) : toDate(migrateOptions.now);
        if (!now) throw runtimeError('invalid_store_input', 'migrate now must be a valid Date');
        try {
          if (migration.up) {
            db.exec('BEGIN IMMEDIATE');
            try {
              await migration.up({ db, now });
              db.prepare('INSERT INTO host_schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)')
                .run(migration.version, migration.name, migration.checksum, now.toISOString());
              db.exec('COMMIT');
            } catch (upError) {
              try { db.exec('ROLLBACK'); } catch { /* ignore */ }
              throw upError;
            }
          } else {
            runTransaction(db, () => {
              db.exec(migration.sql);
              db.prepare('INSERT INTO host_schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)')
                .run(migration.version, migration.name, migration.checksum, now.toISOString());
            });
          }
        } catch (error) {
          throw runtimeError('migration_failed', `Migration v${migration.version} (${migration.name}) failed: ${error && error.message ? error.message : error}`, {
            version: migration.version, name: migration.name,
          });
        }
        applied.push({ version: migration.version, name: migration.name });
      }
      state.migrated = true;
      return {
        fromVersion: maxApplied,
        toVersion: applied.at(-1).version,
        applied,
        backupPath,
      };
    } catch (error) {
      if (justOpened || state.db) closeDbQuietly();
      if (error && error.name === 'HostSdkError') throw error;
      if (isCorruptionError(error)) throw runtimeError('database_corrupt_or_unreadable', 'Host database is corrupt or unreadable');
      throw runtimeError('store_unavailable', error && error.message ? error.message : 'Host runtime migration failed');
    }
  }

  async function backup(backupOptions = {}) {
    if (state.closed) throw runtimeError('store_closed', 'Host runtime is closed');
    if (!isPlainObject(backupOptions)) throw runtimeError('invalid_store_input', 'backup options must be an object');
    requireDb();
    return createBackupInternal({ label: backupOptions.label, now: backupOptions.now });
  }

  async function listBackups() {
    if (state.closed) throw runtimeError('store_closed', 'Host runtime is closed');
    if (!fs.existsSync(backupsDir)) return [];
    const entries = fs.readdirSync(backupsDir);
    const out = [];
    for (const name of entries) {
      if (!name.endsWith(BACKUP_META_SUFFIX)) continue;
      const metaPath = path.join(backupsDir, name);
      const dbPath = path.join(backupsDir, name.slice(0, -BACKUP_META_SUFFIX.length));
      if (!BACKUP_FILE_RE.test(dbPath) || !fs.existsSync(dbPath)) continue;
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (!isPlainObject(meta) || typeof meta.sha256 !== 'string' || typeof meta.schemaVersion !== 'number' || typeof meta.bytes !== 'number' || typeof meta.createdAt !== 'string') continue;
        out.push({
          path: dbPath,
          sha256: meta.sha256,
          bytes: meta.bytes,
          schemaVersion: meta.schemaVersion,
          createdAt: meta.createdAt,
          ...(typeof meta.label === 'string' && meta.label ? { label: meta.label } : {}),
        });
      } catch {
        continue;
      }
    }
    out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.path.localeCompare(b.path)));
    return out;
  }

  async function restoreBackup(input = {}) {
    if (state.closed) throw runtimeError('store_closed', 'Host runtime is closed');
    if (!isPlainObject(input)) throw runtimeError('backup_restore_confirmation_required', 'restoreBackup requires { backupPath, confirmReplace: true }');
    if (input.confirmReplace !== true) {
      throw runtimeError('backup_restore_confirmation_required', 'restoreBackup requires confirmReplace: true');
    }
    if (typeof input.backupPath !== 'string' || !input.backupPath.trim()) {
      throw runtimeError('backup_not_found', 'backupPath is required');
    }
    const backupPath = path.resolve(input.backupPath);
    const backupRoot = path.resolve(backupsDir);
    if (!isInsideDir(backupPath, backupRoot)) {
      throw runtimeError('backup_integrity_failed', 'Backup path must be inside dataDir/backups');
    }
    if (!fs.existsSync(backupPath) || !fs.statSync(backupPath).isFile()) {
      throw runtimeError('backup_not_found', 'Backup file not found');
    }
    const metaPath = `${backupPath}${BACKUP_META_SUFFIX}`;
    if (!fs.existsSync(metaPath)) throw runtimeError('backup_not_found', 'Backup metadata not found');
    let meta;
    try {
      meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {
      throw runtimeError('backup_integrity_failed', 'Backup metadata is unreadable');
    }
    if (!isPlainObject(meta) || typeof meta.sha256 !== 'string' || typeof meta.schemaVersion !== 'number' || typeof meta.bytes !== 'number') {
      throw runtimeError('backup_integrity_failed', 'Backup metadata is invalid');
    }
    let buffer;
    try {
      buffer = fs.readFileSync(backupPath);
    } catch {
      throw runtimeError('backup_integrity_failed', 'Backup file is unreadable');
    }
    if (sha256Hex(buffer) !== meta.sha256 || buffer.length !== meta.bytes) {
      throw runtimeError('backup_integrity_failed', 'Backup checksum or byte size mismatch');
    }
    const migrationList = normalizeMigrations(migrationsInput);
    const maxSupported = migrationList.length ? migrationList.at(-1).version : 0;
    if (meta.schemaVersion > maxSupported) {
      throw runtimeError('schema_downgrade_rejected', `Backup schema v${meta.schemaVersion} is newer than supported v${maxSupported}`, {
        backupSchemaVersion: meta.schemaVersion, supportedVersion: maxSupported,
      });
    }
    let checkDb = null;
    try {
      try {
        checkDb = driver.open(backupPath, { readOnly: true });
      } catch (error) {
        throw runtimeError('backup_integrity_failed', error && error.message ? error.message : 'Backup could not be opened');
      }
      if (!checkDb || typeof checkDb.prepare !== 'function') throw runtimeError('backup_integrity_failed', 'Backup could not be opened');
      let integrity;
      try {
        if (typeof checkDb.pragma === 'function') integrity = checkDb.pragma('integrity_check');
        else integrity = checkDb.prepare('PRAGMA integrity_check').all();
      } catch (error) {
        throw runtimeError('backup_integrity_failed', error && error.message ? error.message : 'Backup integrity check failed');
      }
      if (!integrityOk(integrity)) throw runtimeError('backup_integrity_failed', 'Backup integrity check failed');
    } finally {
      if (checkDb && typeof checkDb.close === 'function') {
        try { checkDb.close(); } catch { /* ignore */ }
      }
    }
    if (state.db) {
      await createBackupInternal({ label: 'pre-restore' });
      closeDbQuietly();
    }
    const tempTarget = `${databasePath}.restore-${crypto.randomBytes(6).toString('hex')}`;
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.copyFileSync(backupPath, tempTarget);
      for (const suffix of ['-wal', '-shm']) {
        try { fs.rmSync(`${databasePath}${suffix}`, { force: true }); } catch { /* ignore */ }
      }
      try {
        fs.renameSync(tempTarget, databasePath);
      } catch {
        try { fs.rmSync(databasePath, { force: true }); } catch { /* ignore */ }
        fs.renameSync(tempTarget, databasePath);
      }
    } catch (error) {
      try { if (fs.existsSync(tempTarget)) fs.rmSync(tempTarget, { force: true }); } catch { /* ignore */ }
      throw runtimeError('backup_integrity_failed', `Restore failed: ${error && error.message ? error.message : 'error'}`);
    }
    await migrate({ backup: false });
  }

  async function close() {
    if (state.closed) return;
    state.closed = true;
    closeDbQuietly();
  }

  const storeContext = {
    requireDb,
    clock,
    idGenerator,
    redact,
    eventRetentionDays,
  };

  const runtime = {
    apiVersion: HOST_RUNTIME_API_VERSION,
    dataDir,
    runs: createRunStore(storeContext),
    toolJobs: createToolJobStore(storeContext),
    localEvents: createLocalEventStore(storeContext),
    approvals: createApprovalStore(storeContext),
    idempotency: createIdempotencyStore(storeContext),
    artifacts: createArtifactStore(storeContext),
    audit: createAuditStore(storeContext),
    migrate,
    backup,
    listBackups,
    restoreBackup,
    close,
  };
  return runtime;
}

module.exports = {
  HOST_RUNTIME_API_VERSION,
  HOST_RUNTIME_SCHEMA_VERSION,
  createHostRuntime,
};
