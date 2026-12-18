'use strict';

// HOST-REFACTOR-F3 — workspace-tools 常量外迁（纯搬运，值不变）。

const DEFAULT_MAX_ENTRIES = 200;
const DEFAULT_MAX_READ_LINES = 240;
const MAX_READ_LINES = 1000;
const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;
const MAX_WRITE_BYTES = 1024 * 1024;

const SKIP_DIRECTORIES = new Set([
  '.git',
  '.svn',
  '.hg',
  'node_modules',
  'target',
  'dist',
  'build',
  '__pycache__',
  '.cache',
]);

const SENSITIVE_SEGMENTS = new Set([
  '.git',
  '.ssh',
  '.env',
  '.env.local',
  '.env.production',
  '.petri-secrets',
  '.netrc',
  '.npmrc',
  'credentials',
  'id_rsa',
  'id_ed25519',
  'keychain',
]);

const MAX_COMMAND_OUTPUT_BYTES = 1024 * 1024;
const DEFAULT_COMMAND_TIMEOUT_MS = 120000;
const MAX_COMMAND_TIMEOUT_MS = 30 * 60 * 1000;

// BLOCK-54 P1 — workspace_exec yield 中间档（对齐 codex yield_time_ms）：
// 提供了 yield_ms 才启用（不传保持既有同步语义，向后兼容）；等到产出或超时即
// 交还控制权，超时未完成的命令挂入既有后台进程表（与 exec_background 共用
// process_status/process_stop，0 重复设施）。输出另受 token 级预算截断。
const DEFAULT_YIELD_MS = 10000;
const MIN_YIELD_MS = 250;
const MAX_YIELD_MS = 30000;
const DEFAULT_MAX_OUTPUT_TOKENS = 10000;
const MAX_OUTPUT_TOKENS_CAP = 50000;

module.exports = {
  DEFAULT_MAX_ENTRIES,
  DEFAULT_MAX_READ_LINES,
  MAX_READ_LINES,
  MAX_TEXT_FILE_BYTES,
  MAX_WRITE_BYTES,
  SKIP_DIRECTORIES,
  SENSITIVE_SEGMENTS,
  MAX_COMMAND_OUTPUT_BYTES,
  DEFAULT_COMMAND_TIMEOUT_MS,
  MAX_COMMAND_TIMEOUT_MS,
  DEFAULT_YIELD_MS,
  MIN_YIELD_MS,
  MAX_YIELD_MS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  MAX_OUTPUT_TOKENS_CAP,
};
