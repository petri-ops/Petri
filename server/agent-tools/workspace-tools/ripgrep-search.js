'use strict';

// P2（2026-12-26）— workspace_search 本机 ripgrep (rg) 快路径（零新依赖，不可用/异常自动回落 JS 遍历）。
// 安全边界：无 shell 拼接、--no-config、--no-follow（防符号链接逃逸）、显式过滤 SKIP_DIRECTORIES
// 与 SENSITIVE_SEGMENTS、支持 toolCancelSignal 与 5s 超时保护。

const { spawn } = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');
const { SKIP_DIRECTORIES, SENSITIVE_SEGMENTS } = require('./constants');

const RG_TIMEOUT_MS = 5000;
let _rgMissing = false;

function isSafeRelative(relPath) {
  if (!relPath || relPath.startsWith('..') || path.isAbsolute(relPath)) return false;
  const parts = relPath.split(/[\\/]+/);
  return !parts.some((seg) => SENSITIVE_SEGMENTS.has(seg));
}

function buildRgArgs({
  query,
  caseSensitive,
  useRegex,
  contextLines,
  respectGitignore,
  includeHidden,
  maxDepth,
  filePattern,
  searchRoot,
}) {
  const args = ['--json', '--stats', '--no-config', '--no-follow', '--no-messages'];
  args.push(caseSensitive ? '--case-sensitive' : '--ignore-case');
  if (!useRegex) args.push('--fixed-strings');
  if (contextLines > 0) args.push('--context', String(contextLines));
  if (respectGitignore) args.push('--no-require-git');
  else args.push('--no-ignore');
  if (includeHidden) args.push('--hidden');
  if (Number.isInteger(maxDepth) && maxDepth >= 0) {
    args.push('--max-depth', String(maxDepth + 1));
  }
  for (const dir of SKIP_DIRECTORIES) {
    args.push('--glob', `!${dir}/**`, '--glob', `!**/${dir}/**`);
  }
  for (const seg of SENSITIVE_SEGMENTS) {
    args.push('--glob', `!${seg}`, '--glob', `!**/${seg}`, '--glob', `!${seg}/**`, '--glob', `!**/${seg}/**`);
  }
  if (filePattern) {
    args.push('--glob', String(filePattern));
  }
  args.push('-e', query, '--', searchRoot);
  return args;
}

/**
 * 尝试用本机 `rg` 执行目录搜索。
 * 返回结果对象表示快路径成功；返回 `null` 表示需回落到既有 JS 遍历实现（例如未装 rg 或正则方言差异）。
 */
async function tryRipgrepSearch({
  root,
  target,
  query,
  caseSensitive,
  useRegex,
  contextLines,
  respectGitignore,
  includeHidden,
  maxDepth,
  filePattern,
  limit,
  signal,
  rgBin = 'rg',
}) {
  if (_rgMissing && rgBin === 'rg') return null;
  if (process.env.PETRI_SEARCH_DISABLE_RG === '1') return null;
  if (signal && signal.aborted) {
    const cancelError = new Error('tool_cancel_requested');
    cancelError.name = 'AbortError';
    throw cancelError;
  }

  const argv = buildRgArgs({
    query,
    caseSensitive,
    useRegex,
    contextLines,
    respectGitignore,
    includeHidden,
    maxDepth,
    filePattern,
    searchRoot: target,
  });

  return new Promise((resolve, reject) => {
    let settled = false;
    let earlyStopped = false;
    let failed = false;
    let filesScanned = 0;
    const matches = [];
    // 按文件暂存前后上下文行，以便与 JS 遍历版输出形状一致。
    const beforeByFile = new Map();
    const pendingAfter = [];

    let child;
    try {
      child = spawn(rgBin, argv, {
        cwd: root,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch (err) {
      if (err && /** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT' && rgBin === 'rg') _rgMissing = true;
      resolve(null);
      return;
    }

    const cleanup = () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    };

    const finish = (value, isAbort = false) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (isAbort) reject(value);
      else resolve(value);
    };

    const killChild = () => {
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
    };

    const onAbort = () => {
      killChild();
      const cancelError = new Error('tool_cancel_requested');
      cancelError.name = 'AbortError';
      finish(cancelError, true);
    };

    const timer = setTimeout(() => {
      failed = true;
      killChild();
      finish(null);
    }, RG_TIMEOUT_MS);

    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (settled || failed || earlyStopped) return;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      if (!event || !event.data) return;
      if (event.type === 'summary' && event.data.stats && typeof event.data.stats.searches === 'number') {
        filesScanned = event.data.stats.searches;
        return;
      }
      const rawFile = event.data.path && event.data.path.text;
      if (typeof rawFile !== 'string' || !rawFile) return;
      const absFile = path.isAbsolute(rawFile) ? rawFile : path.resolve(root, rawFile);
      const relPath = path.relative(root, absFile).split(path.sep).join('/');
      if (!isSafeRelative(relPath)) return;

      const lineNo = event.data.line_number;
      const text = (event.data.lines && typeof event.data.lines.text === 'string'
        ? event.data.lines.text.replace(/\r?\n$/, '')
        : '').slice(0, 500);

      if (event.type === 'context' && contextLines > 0) {
        for (const pending of pendingAfter) {
          if (pending.path === relPath && lineNo > pending.line && lineNo <= pending.line + contextLines) {
            pending.after.push(text);
          }
        }
        const ring = beforeByFile.get(relPath) || [];
        ring.push({ line: lineNo, text });
        if (ring.length > contextLines) ring.shift();
        beforeByFile.set(relPath, ring);
        return;
      }

      if (event.type === 'match') {
        if (matches.length >= limit) {
          earlyStopped = true;
          rl.close();
          killChild();
          return;
        }
        const entry = {
          path: relPath,
          line: lineNo,
          text,
        };
        if (contextLines > 0) {
          const prevRing = (beforeByFile.get(relPath) || [])
            .filter((item) => item.line < lineNo && item.line >= lineNo - contextLines)
            .map((item) => item.text);
          entry.before = prevRing;
          entry.after = [];
          pendingAfter.push(entry);
          // 保持 pendingAfter 有界
          if (pendingAfter.length > 64) pendingAfter.shift();
          const ring = beforeByFile.get(relPath) || [];
          ring.push({ line: lineNo, text });
          if (ring.length > contextLines) ring.shift();
          beforeByFile.set(relPath, ring);
        }
        matches.push(entry);
      }
    });

    child.on('error', (err) => {
      failed = true;
      if (err && /** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT' && rgBin === 'rg') _rgMissing = true;
      finish(null);
    });

    child.on('close', (code) => {
      rl.close();
      if (settled || failed) {
        finish(null);
        return;
      }
      // rg exit code: 0=有匹配，1=无匹配；早停 SIGTERM 时 code 为 null 或非 0。
      if (earlyStopped || code === 0 || code === 1) {
        finish({
          ok: true,
          query,
          regex: useRegex,
          engine: 'rg',
          matches,
          filesScanned: filesScanned || new Set(matches.map((m) => m.path)).size,
          skippedBinaryOrLarge: 0,
          truncated: earlyStopped,
        });
        return;
      }
      // 其他退出码（如 Rust 正则引擎不支持回溯语法）→ 静默回落 JS 遍历版保证行为完整。
      finish(null);
    });
  });
}

module.exports = { tryRipgrepSearch, buildRgArgs };
