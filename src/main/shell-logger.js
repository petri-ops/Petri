/**
 * Shell-local structured logger for Electron main / IPC / plugin modules.
 *
 * Keeps `src/` strictly free of backend/core package references
 * (guarded by `test/cross-layer-stability-2026-12-19.test.mjs`),
 * while emitting JSONL in production and concise timestamped lines in dev
 * without calling `console.*`.
 */

const LEVELS = new Map([
  ['debug', 0],
  ['info', 1],
  ['warn', 2],
  ['error', 3],
]);

function getMinLevel() {
  const isDev = process.env.NODE_ENV !== 'production';
  const configured = process.env.LOG_LEVEL || (isDev ? 'debug' : 'info');
  return LEVELS.get(configured) ?? LEVELS.get('info');
}

function safeStringify(value) {
  try {
    return JSON.stringify(value);
  } catch (err) {
    return JSON.stringify({ serializeError: err && err.message ? err.message : String(err) });
  }
}

function formatLine(level, msg, meta) {
  const ts = new Date().toISOString();
  if (process.env.NODE_ENV !== 'production') {
    const metaStr = meta === undefined ? '' : ` ${safeStringify(meta)}`;
    return `[${ts}] [${level.toUpperCase()}] ${msg}${metaStr}`;
  }
  const payload = meta && typeof meta === 'object' ? { ts, level, msg, ...meta } : { ts, level, msg };
  return safeStringify(payload);
}

function writeLog(level, msg, meta) {
  const rank = LEVELS.get(level);
  if (rank === undefined || rank < getMinLevel()) return;
  const line = `${formatLine(level, msg, meta)}\n`;
  if (level === 'error' || level === 'warn') {
    process.stderr.write(line);
  } else {
    process.stdout.write(line);
  }
}

module.exports = {
  debug: (msg, meta) => writeLog('debug', msg, meta),
  info: (msg, meta) => writeLog('info', msg, meta),
  warn: (msg, meta) => writeLog('warn', msg, meta),
  error: (msg, meta) => writeLog('error', msg, meta),
};
