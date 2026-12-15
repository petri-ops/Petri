'use strict';

const { DatabaseSync, backup: sqliteBackup } = require('node:sqlite');

function createNodeSqliteDriver() {
  return {
    open(databasePath, options = {}) {
      const raw = new DatabaseSync(databasePath, { readOnly: options.readOnly === true });
      if (options.busyTimeoutMs && options.readOnly !== true) {
        try { raw.exec(`PRAGMA busy_timeout = ${Math.floor(options.busyTimeoutMs)}`); } catch { /* ignore */ }
      }
      return {
        exec(sql) { raw.exec(sql); },
        prepare(sql) {
          const stmt = raw.prepare(sql);
          return {
            run(...params) {
              const result = stmt.run(...params);
              return {
                changes: Number(result.changes || 0),
                ...(result.lastInsertRowid !== undefined ? { lastInsertRowid: result.lastInsertRowid } : {}),
              };
            },
            get(...params) {
              const row = stmt.get(...params);
              return row ? { ...row } : undefined;
            },
            all(...params) {
              return stmt.all(...params).map((row) => ({ ...row }));
            },
          };
        },
        transaction(fn) {
          raw.exec('BEGIN IMMEDIATE');
          try {
            const result = fn();
            raw.exec('COMMIT');
            return result;
          } catch (error) {
            try { raw.exec('ROLLBACK'); } catch { /* ignore */ }
            throw error;
          }
        },
        backup(destinationPath) { return sqliteBackup(raw, destinationPath); },
        pragma(statement) {
          const text = String(statement || '');
          if (text.includes('=')) {
            raw.exec(`PRAGMA ${text}`);
            return undefined;
          }
          return raw.prepare(`PRAGMA ${text}`).all().map((row) => ({ ...row }));
        },
        close() { raw.close(); },
      };
    },
  };
}


module.exports = { createNodeSqliteDriver };
