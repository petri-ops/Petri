'use strict';

const crypto = require('crypto');
const path = require('path');
const { defineTool, isPlainObject, structuredToolError } = require('./manifest.js');
const { redactSensitiveText } = require('../../kernel/lib/redaction.js');
const { createNodeFsAdapter, createNodeProcessAdapter } = require('./node-adapters.js');

const SENSITIVE_SEGMENTS = new Set([
  '.git', '.ssh', '.env', '.env.local', '.env.production', '.netrc', '.npmrc',
  'credentials', 'id_rsa', 'id_ed25519', 'keychain', '.petri-secrets',
]);
const SKIP_DIRECTORIES = new Set(['.git', '.svn', '.hg', 'node_modules', 'target', 'dist', 'build', '__pycache__', '.cache']);
const DEFAULT_LIMITS = Object.freeze({
  maxReadBytes: 2 * 1024 * 1024,
  maxReadLines: 240,
  maxWritelines: 1000,
  maxReadLinesHard: 1000,
  maxWriteBytes: 1024 * 1024,
  maxCommandBytes: 64 * 1024,
  maxOutputBytes: 1024 * 1024,
  defaultCommandTimeoutMs: 120000,
  maxCommandTimeoutMs: 30 * 60 * 1000,
  maxEntries: 200,
  maxFiles: 5000,
});
const RISKY_COMMANDS = Object.freeze([
  { pattern: /(^|[;&|\n]\s*)(sudo|doas)\s/i, reason: 'privilege-escalation' },
  { pattern: /(^|[;&|\n]\s*)rm\s+(-[^\s]*r[^\s]*f|-[^\s]*f[^\s]*r)[^\s]*\s+\/(\s|$)/i, reason: 'recursive-root-delete' },
  { pattern: /(^|[;&|\n]\s*)(mkfs|fdisk|parted|wipefs)\b/i, reason: 'disk-format' },
  { pattern: /\bdd\b[^\n]*\bof=\/dev\//i, reason: 'raw-device-write' },
  { pattern: /(^|[;&|\n]\s*)(shutdown|reboot|halt|poweroff)\b/i, reason: 'host-power-control' },
  { pattern: /\b(curl|wget)\b[^|\n]*\|\s*(sh|bash|zsh|python3?|perl|ruby)\b/i, reason: 'download-pipe-exec' },
]);

function clampInt(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(parsed)));
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function domainError(reason, message) {
  const error = new Error(message || reason);
  error.code = reason;
  return error;
}

function failure(reason, message, extra = {}, code) {
  const toolCode = code || (reason === 'invalid_arguments' ? 'invalid_arguments'
    : reason === 'timeout' ? 'timeout'
      : reason === 'tool_cancelled' ? 'tool_cancelled'
        : reason === 'permission_denied' || reason === 'read_only' ? 'permission_denied'
          : 'tool_failed');
  return {
    ok: false,
    data: null,
    error: structuredToolError({
      code: toolCode,
      message: message || reason,
      retryable: ['tool_failed', 'timeout', 'external_error'].includes(toolCode),
      details: { reason, ...extra },
    }),
    artifacts: [],
  };
}

function ok(data, extra = {}) {
  return { ok: true, data, error: null, artifacts: [], ...(Object.keys(extra).length ? extra : {}) };
}

function normalizeRelative(input) {
  const raw = String(input === undefined || input === null || input === '' ? '.' : input).trim();
  if (!raw) return '.';
  if (raw.includes('\0')) throw domainError('invalid_arguments', 'Path contains NUL byte');
  if (path.posix.isAbsolute(raw) || path.win32.isAbsolute(raw) || /^[a-zA-Z]:/.test(raw)) {
    throw domainError('absolute_path_not_allowed', 'Only workspace-relative paths are accepted');
  }
  const normalized = raw.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+$/, '');
  if (!normalized || normalized === '.') return '.';
  const segments = normalized.split('/').filter(Boolean);
  if (segments.some((segment) => segment === '..' || segment === '.')) throw domainError('path_escape', 'Path escapes workspace root');
  if (segments.some((segment) => SENSITIVE_SEGMENTS.has(segment.toLowerCase()))) {
    throw domainError('sensitive_path', 'Path is blocked by sensitive-path policy');
  }
  return segments.join('/');
}

function globToRegExp(pattern) {
  let source = '^';
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern.charAt(i);
    if (char === '*' && pattern.charAt(i + 1) === '*') { source += '.*'; i += 1; }
    else if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else source += char.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
  }
  return new RegExp(`${source}$`);
}

function createWorkspaceToolPack(options = {}) {
  if (!options || typeof options.resolveWorkspace !== 'function') {
    throw domainError('invalid_arguments', 'createWorkspaceToolPack requires resolveWorkspace');
  }
  const fs = options.fs || createNodeFsAdapter();
  const proc = options.process || createNodeProcessAdapter();
  const limits = { ...DEFAULT_LIMITS, ...(isPlainObject(options.limits) ? options.limits : {}) };
  const commandPolicy = isPlainObject(options.commandPolicy) ? options.commandPolicy : {};
  const jobs = new Map();

  function safeText(value) {
    return redactSensitiveText(String(value == null ? '' : value));
  }

  function emitJobEvent(job) {
    if (typeof options.onEvent !== 'function') return;
    try {
      options.onEvent({
        type: 'tool_job_updated',
        jobId: job.jobId,
        status: job.status,
        pid: job.pid,
        command: safeText(job.command),
        tool: 'workspace_exec_background',
        ...(job.taskId ? { taskId: job.taskId } : {}),
        ...(job.callId ? { callId: job.callId } : {}),
        ...(job.startedAt ? { startedAt: job.startedAt } : {}),
        ...(job.finishedAt ? { finishedAt: job.finishedAt } : {}),
        exitCode: job.exitCode,
        signal: job.signal,
        ...(job.status === 'failed' ? { errorCode: 'process_failed', errorMessage: 'background process failed' } : {}),
      });
    } catch { /* observe only */ }
  }

  async function resolveDescriptor(ctx) {
    const descriptor = await options.resolveWorkspace(ctx || {});
    if (!descriptor || typeof descriptor !== 'object' || typeof descriptor.root !== 'string' || !descriptor.root) {
      throw domainError('workspace_unavailable', 'Workspace is not available for this context');
    }
    const rootInput = path.resolve(descriptor.root);
    if (!path.isAbsolute(rootInput)) throw domainError('workspace_unavailable', 'Workspace root must be absolute');
    let realRoot;
    try { realRoot = await fs.realpath(rootInput); } catch { throw domainError('workspace_unavailable', 'Workspace root does not exist'); }
    return {
      workspaceId: String(descriptor.workspaceId || 'workspace'),
      root: realRoot,
      readOnly: descriptor.readOnly === true,
      deniedPaths: Array.isArray(descriptor.deniedPaths) ? descriptor.deniedPaths.map((item) => normalizeRelative(item)).filter((item) => item !== '.') : [],
    };
  }

  function isDeniedByDescriptor(relative, descriptor) {
    for (const denied of descriptor.deniedPaths) {
      if (relative === denied || relative.startsWith(`${denied}/`)) return true;
    }
    return false;
  }

  async function resolveTarget(descriptor, rawPath) {
    const relative = normalizeRelative(rawPath);
    if (relative !== '.' && isDeniedByDescriptor(relative, descriptor)) throw domainError('sensitive_path', 'Path is blocked by host policy');
    const abs = path.resolve(descriptor.root, ...relative.split('/'));
    const relCheck = path.relative(descriptor.root, abs);
    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) throw domainError('path_escape', 'Path escapes workspace root');
    const rootWithSep = descriptor.root.endsWith(path.sep) ? descriptor.root : `${descriptor.root}${path.sep}`;
    const isInside = (candidate) => candidate === descriptor.root || candidate.startsWith(rootWithSep);
    try {
      const real = await fs.realpath(abs);
      if (!isInside(real)) throw domainError('path_escape', 'Path resolves outside workspace root');
      return { relative, abs, real, exists: true };
    } catch (error) {
      if (error && error.code === 'path_escape') throw error;
      let ancestor = path.dirname(abs);
      for (;;) {
        try {
          const realAncestor = await fs.realpath(ancestor);
          if (!isInside(realAncestor)) throw domainError('path_escape', 'Path resolves outside workspace root');
          return { relative, abs, real: path.join(realAncestor, path.relative(ancestor, abs)), exists: false };
        } catch (inner) {
          if (inner && inner.code === 'path_escape') throw inner;
          const parent = path.dirname(ancestor);
          if (parent === ancestor) throw domainError('path_escape', 'Path escapes workspace root');
          ancestor = parent;
        }
      }
    }
  }

  async function withWorkspace(ctx, fn, { mutable = false } = {}) {
    try {
      const descriptor = await resolveDescriptor(ctx);
      if (mutable && descriptor.readOnly) throw domainError('read_only', 'Workspace is read-only');
      return await fn(descriptor);
    } catch (error) {
      if (error && error.code && typeof error.code === 'string' && !/^E[A-Z]+$/.test(error.code)) {
        return failure(error.code, error.message || error.code);
      }
      return failure('tool_failed', 'Workspace operation failed');
    }
  }

  async function walkFiles(descriptor, startRel, args, onFile) {
    const start = await resolveTarget(descriptor, startRel);
    if (!start.exists) throw domainError('file_not_found', 'Path not found');
    const startStat = await fs.stat(start.abs);
    if (startStat.isFile) {
      await onFile(start.abs, start.relative);
      return { truncated: false, visited: 1 };
    }
    const maxDepth = clampInt(args.maxDepth, 8, 0, 20);
    const maxFiles = clampInt(args.maxFiles, limits.maxFiles, 1, 20000);
    const includeHidden = args.includeHidden === true;
    let visited = 0;
    let truncated = false;
    async function walk(dirAbs, relPrefix, depth) {
      if (depth > maxDepth || truncated) return;
      let entries;
      try { entries = await fs.readdir(dirAbs); } catch { return; }
      for (const entry of entries) {
        if (visited >= maxFiles) { truncated = true; return; }
        if (entry.isSymbolicLink) continue;
        if (entry.name.toLowerCase().includes('..')) continue;
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (SENSITIVE_SEGMENTS.has(entry.name.toLowerCase())) continue;
        if (!includeHidden && entry.name.startsWith('.')) continue;
        const abs = path.join(dirAbs, entry.name);
        if (entry.isDirectory) {
          if (SKIP_DIRECTORIES.has(entry.name)) continue;
          if (isDeniedByDescriptor(rel, descriptor)) continue;
          await walk(abs, rel, depth + 1);
        } else if (entry.isFile) {
          visited += 1;
          await onFile(abs, rel);
          if (truncated) return;
        }
        if (visited >= maxFiles) { truncated = true; return; }
      }
    }
    await walk(start.abs, start.relative === '.' ? '' : start.relative, 0);
    return { truncated, visited };
  }

  async function readText(abs, maxBytes) {
    const stat = await fs.stat(abs);
    if (!stat.isFile) throw domainError('not_a_file', 'Target is not a file');
    if (stat.size > maxBytes) throw domainError('too_large', 'File exceeds read limit');
    const buffer = await fs.readFile(abs);
    if (buffer.includes(0)) throw domainError('not_a_text_file', 'Binary files are not supported');
    return { buffer, content: buffer.toString('utf8') };
  }

  function validateCommand(command) {
    const text = String(command || '');
    if (!text.trim()) throw domainError('invalid_arguments', 'command is required');
    if (text.includes('\0')) throw domainError('invalid_arguments', 'command contains NUL byte');
    if (Buffer.byteLength(text) > limits.maxCommandBytes) throw domainError('invalid_arguments', 'command is too long');
    const warnings = [];
    for (const rule of RISKY_COMMANDS) if (rule.pattern.test(text)) warnings.push(rule.reason);
    const extra = Array.isArray(commandPolicy.extraDeny) ? commandPolicy.extraDeny : [];
    for (const item of extra) {
      if (!item) continue;
      const pattern = item.pattern instanceof RegExp ? item.pattern : null;
      if (pattern && pattern.test(text)) throw domainError('command_blocked', item.reason || 'command blocked by host policy');
    }
    if (commandPolicy.strictDenylist === true && warnings.length > 0) {
      throw domainError('command_blocked', `command blocked: ${warnings[0]}`);
    }
    return { text, warnings };
  }

  function shellInvocation(command) {
    if (proc.platform === 'win32') return { executable: 'cmd.exe', args: ['/d', '/s', '/c', command] };
    return { executable: '/bin/sh', args: ['-c', command] };
  }

  async function runForeground(command, cwdAbs, timeoutMs, signal) {
    const invocation = shellInvocation(command);
    const handle = proc.spawn({ ...invocation, cwd: cwdAbs, env: {}, detached: true, windowsHide: true });
    let stdout = '';
    let stderr = '';
    let truncated = false;
    const append = (chunk, stream) => {
      const text = Buffer.from(chunk).toString('utf8');
      if (stream === 'stdout') {
        const room = limits.maxOutputBytes - Buffer.byteLength(stdout);
        if (room <= 0) { truncated = true; return; }
        stdout += text.slice(0, room);
        if (Buffer.byteLength(text) > room) truncated = true;
      } else {
        const room = limits.maxOutputBytes - Buffer.byteLength(stderr);
        if (room <= 0) { truncated = true; return; }
        stderr += text.slice(0, room);
        if (Buffer.byteLength(text) > room) truncated = true;
      }
    };
    const readers = [];
    if (handle.stdout) readers.push((async () => { for await (const chunk of handle.stdout) append(chunk, 'stdout'); })().catch(() => {}));
    if (handle.stderr) readers.push((async () => { for await (const chunk of handle.stderr) append(chunk, 'stderr'); })().catch(() => {}));
    const exitPromise = new Promise((resolve) => {
      handle.onExit((info) => resolve({ code: info.code, signal: info.signal, timedOut: false, cancelled: false }));
      if (handle.exited) {
        const info = handle.exitInfo || { code: null, signal: null };
        resolve({ code: info.code, signal: info.signal, timedOut: false, cancelled: false });
      }
    });
    let timer = null;
    let abortListener = null;
    const controls = [];
    const timeoutPromise = new Promise((resolve) => {
      timer = setTimeout(async () => {
        try { await proc.kill(handle, 'SIGTERM'); } catch { /* ignore */ }
        setTimeout(() => { try { proc.kill(handle, 'SIGKILL'); } catch { /* ignore */ } }, 200).unref?.();
        resolve({ code: null, signal: null, timedOut: true, cancelled: false });
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
    });
    controls.push(timeoutPromise);
    if (signal) {
      controls.push(new Promise((resolve) => {
        abortListener = async () => {
          try { await proc.kill(handle, 'SIGTERM'); } catch { /* ignore */ }
          resolve({ code: null, signal: null, timedOut: false, cancelled: true });
        };
        if (signal.aborted) abortListener();
        else signal.addEventListener('abort', abortListener, { once: true });
      }));
    }
    const exit = await Promise.race([exitPromise, ...controls]);
    if (timer) clearTimeout(timer);
    if (signal && abortListener) signal.removeEventListener('abort', abortListener);
    await Promise.race([Promise.all(readers), new Promise((resolve) => setTimeout(resolve, 50))]);
    return { ...exit, stdout: safeText(stdout), stderr: safeText(stderr), truncated, pid: handle.pid };
  }

  async function runBackground(command, cwdAbs, ctx = {}) {
    const invocation = shellInvocation(command);
    const handle = proc.spawn({ ...invocation, cwd: cwdAbs, env: {}, detached: true, windowsHide: true });
    const jobId = `job_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const job = {
      jobId,
      pid: handle.pid,
      command,
      status: 'running',
      exitCode: null,
      signal: null,
      stdoutTail: '',
      stderrTail: '',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      cancelRequested: false,
      handle,
      taskId: ctx && ctx.taskId ? String(ctx.taskId) : null,
      callId: ctx && ctx.callId ? String(ctx.callId) : null,
    };
    const tailCap = 16 * 1024;
    const appendTail = (current, chunk) => {
      const next = `${current}${Buffer.from(chunk).toString('utf8')}`;
      return next.length > tailCap ? next.slice(-tailCap) : next;
    };
    const attach = (stream, field) => {
      if (!stream) return;
      (async () => {
        try {
          for await (const chunk of stream) {
            if (field === 'stdoutTail') job.stdoutTail = appendTail(job.stdoutTail, chunk);
            else job.stderrTail = appendTail(job.stderrTail, chunk);
          }
        } catch { /* best effort */ }
      })();
    };
    attach(handle.stdout, 'stdoutTail');
    attach(handle.stderr, 'stderrTail');
    handle.onExit((info) => {
      job.exitCode = info.code;
      job.signal = info.signal;
      job.status = job.cancelRequested ? 'cancelled' : (info.code === 0 ? 'completed' : 'failed');
      job.finishedAt = new Date().toISOString();
      emitJobEvent(job);
    });
    if (handle.exited) {
      const info = handle.exitInfo || { code: null, signal: null };
      job.status = info.code === 0 ? 'completed' : 'failed';
      job.exitCode = info.code;
      job.signal = info.signal;
      job.finishedAt = new Date().toISOString();
    }
    jobs.set(jobId, job);
    emitJobEvent(job);
    return job;
  }

  function publicJob(job) {
    return {
      jobId: job.jobId,
      pid: job.pid,
      command: safeText(job.command),
      status: job.status,
      exitCode: job.exitCode,
      signal: job.signal,
      stdoutTail: safeText(job.stdoutTail),
      stderrTail: safeText(job.stderrTail),
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
    };
  }

  const toolBase = (name, description, schema, permission, execution) => ({
    manifestVersion: 1,
    name,
    description,
    inputSchema: schema,
    source: { kind: 'host', id: 'workspace-tool-pack' },
    permission: {
      readOnly: true,
      destructive: false,
      needsApproval: false,
      riskTier: 'R0',
      sideEffect: 'none',
      ...permission,
    },
    idempotency: { mode: 'pure', keyStrategy: 'none' },
    execution: { timeoutMs: 30000, cancellable: true, concurrentSafe: true, ...execution },
    errorModel: 'tool-contract-v2',
    audit: { eventTypes: ['tool_call', 'tool_result'], replayable: true },
  });

  const tools = [
    defineTool(toolBase('workspace_list', 'List entries in a workspace directory.', {
      type: 'object', properties: { path: { type: 'string' }, includeHidden: { type: 'boolean' }, limit: { type: 'integer' } },
    }, { capability: 'workspace.read' }, { concurrentSafe: true }), async (args, ctx) => withWorkspace(ctx, async (descriptor) => {
      try {
        const target = await resolveTarget(descriptor, args.path);
        const info = await fs.stat(target.abs);
        if (!info.isDirectory) throw domainError('not_a_directory', 'Target is not a directory');
        const limit = clampInt(args.limit, limits.maxEntries, 1, 500);
        const includeHidden = args.includeHidden === true;
        const entries = await fs.readdir(target.abs);
        const list = [];
        for (const entry of entries) {
          if (entry.isSymbolicLink) continue;
          if (SENSITIVE_SEGMENTS.has(entry.name.toLowerCase())) continue;
          if (!includeHidden && entry.name.startsWith('.')) continue;
          const abs = path.join(target.abs, entry.name);
          const rel = target.relative === '.' ? entry.name : `${target.relative}/${entry.name}`;
          const stat = await fs.stat(abs);
          list.push({
            name: entry.name, path: rel, type: entry.isDirectory ? 'directory' : 'file',
            ...(entry.isFile ? { sizeBytes: stat.size } : {}), modifiedAt: new Date(stat.mtimeMs).toISOString(),
          });
        }
        list.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : (a.type === 'directory' ? -1 : 1)));
        return ok({ path: target.relative, entries: list.slice(0, limit), truncated: list.length > limit });
      } catch (error) {
        return failure(error.code || 'tool_failed', error.message || 'List failed');
      }
    }), { validate: true }),

    defineTool(toolBase('workspace_find', 'Find files in a workspace by glob pattern.', {
      type: 'object', properties: { pattern: { type: 'string' }, path: { type: 'string' }, maxDepth: { type: 'integer' }, limit: { type: 'integer' }, includeHidden: { type: 'boolean' } }, required: ['pattern'],
    }, { capability: 'workspace.read' }, { concurrentSafe: true }), async (args, ctx) => withWorkspace(ctx, async (descriptor) => {
      try {
        if (typeof args.pattern !== 'string' || !args.pattern.trim()) throw domainError('invalid_arguments', 'pattern is required');
        const regex = globToRegExp(args.pattern.trim());
        const limit = clampInt(args.limit, limits.maxEntries, 1, 500);
        const matches = [];
        let truncated = false;
        const result = await walkFiles(descriptor, args.path, { ...args, maxFiles: Math.max(limits.maxFiles, limit * 20) }, async (_abs, rel) => {
          if (regex.test(rel) || regex.test(path.posix.basename(rel))) {
            if (matches.length >= limit) { truncated = true; return; }
            matches.push({ path: rel });
          }
        });
        if (result.truncated) truncated = true;
        matches.sort((a, b) => a.path.localeCompare(b.path));
        return ok({ matches, truncated });
      } catch (error) {
        return failure(error.code || 'tool_failed', error.message || 'Find failed');
      }
    }), { validate: true }),

    defineTool(toolBase('workspace_search', 'Search text files in a workspace for a query.', {
      type: 'object', properties: { query: { type: 'string' }, path: { type: 'string' }, filePattern: { type: 'string' }, caseSensitive: { type: 'boolean' }, maxDepth: { type: 'integer' }, limit: { type: 'integer' } }, required: ['query'],
    }, { capability: 'workspace.read' }, { concurrentSafe: true }), async (args, ctx) => withWorkspace(ctx, async (descriptor) => {
      try {
        if (typeof args.query !== 'string' || !args.query) throw domainError('invalid_arguments', 'query is required');
        const limit = clampInt(args.limit, 80, 1, 300);
        const needle = args.caseSensitive === true ? args.query : args.query.toLowerCase();
        const pattern = typeof args.filePattern === 'string' && args.filePattern.trim() ? globToRegExp(args.filePattern.trim()) : null;
        const matches = [];
        let truncated = false;
        await walkFiles(descriptor, args.path, args, async (abs, rel) => {
          if (truncated) return;
          if (pattern && !pattern.test(rel) && !pattern.test(path.posix.basename(rel))) return;
          try {
            const { content } = await readText(abs, limits.maxReadBytes);
            const lines = content.split(/\r?\n/);
            for (let i = 0; i < lines.length; i += 1) {
              const rawLine = lines.at(i);
              const hay = args.caseSensitive === true ? rawLine : rawLine.toLowerCase();
              if (hay.includes(needle)) {
                if (matches.length >= limit) { truncated = true; return; }
                matches.push({ path: rel, line: i + 1, text: rawLine.slice(0, 500) });
              }
            }
          } catch { /* unreadable or binary files are skipped */ }
        });
        return ok({ matches, truncated });
      } catch (error) {
        return failure(error.code || 'tool_failed', error.message || 'Search failed');
      }
    }), { validate: true }),

    defineTool(toolBase('workspace_read', 'Read a UTF-8 text file inside the workspace.', {
      type: 'object', properties: { path: { type: 'string' }, startLine: { type: 'integer' }, maxLines: { type: 'integer' } }, required: ['path'],
    }, { capability: 'workspace.read' }, { concurrentSafe: true }), async (args, ctx) => withWorkspace(ctx, async (descriptor) => {
      try {
        if (typeof args.path !== 'string' || !args.path.trim()) throw domainError('invalid_arguments', 'path is required');
        const target = await resolveTarget(descriptor, args.path);
        if (!target.exists) throw domainError('file_not_found', 'File not found');
        const { buffer, content } = await readText(target.abs, limits.maxReadBytes);
        const lines = content.split(/\r?\n/);
        const parsedStart = Number(args.startLine);
        const startLine = Number.isFinite(parsedStart) && parsedStart >= 1 ? Math.floor(parsedStart) : 1;
        const maxLines = clampInt(args.maxLines, limits.maxReadLines, 1, limits.maxReadLinesHard || 1000);
        const selected = lines.slice(startLine - 1, startLine - 1 + maxLines);
        const endLine = startLine + selected.length - 1;
        return ok({
          path: target.relative,
          content: selected.join('\n'),
          startLine,
          endLine: selected.length ? endLine : startLine - 1,
          totalLines: lines.length,
          sha256: sha256(buffer),
          bytes: buffer.length,
          truncated: startLine - 1 + selected.length < lines.length,
        });
      } catch (error) {
        return failure(error.code || 'tool_failed', error.message || 'Read failed');
      }
    }), { validate: true }),

    defineTool(toolBase('workspace_write', 'Create or overwrite a UTF-8 text file inside the workspace.', {
      type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' }, overwrite: { type: 'boolean' }, expectedSha256: { type: 'string' }, dryRun: { type: 'boolean' } }, required: ['path', 'content'],
    }, { capability: 'workspace.write', readOnly: false, destructive: false, needsApproval: true, riskTier: 'R2', sideEffect: 'workspace-write' }, { timeoutMs: 60000, cancellable: true, concurrentSafe: false }), async (args, ctx) => withWorkspace(ctx, async (descriptor) => {
      try {
        if (typeof args.path !== 'string' || !args.path.trim()) throw domainError('invalid_arguments', 'path is required');
        if (typeof args.content !== 'string') throw domainError('invalid_arguments', 'content must be a string');
        const contentBuffer = Buffer.from(args.content, 'utf8');
        if (contentBuffer.length > limits.maxWriteBytes) throw domainError('too_large', 'Content exceeds write limit');
        const target = await resolveTarget(descriptor, args.path);
        if (target.relative === '.') throw domainError('not_a_file', 'Target must be a file');
        const newSha = sha256(contentBuffer);
        if (target.exists) {
          const existing = await fs.readFile(target.abs);
          if (args.overwrite !== true) throw domainError('overwrite_required', 'Target exists; overwrite=true is required');
          if (typeof args.expectedSha256 !== 'string' || args.expectedSha256 !== sha256(existing)) {
            throw domainError('expected_sha256_mismatch', 'expectedSha256 does not match current file content');
          }
          if (args.dryRun === true) return ok({ path: target.relative, created: false, dryRun: true, bytes: contentBuffer.length, sha256: newSha });
          await fs.writeFile(target.abs, contentBuffer);
          return ok({ path: target.relative, created: false, dryRun: false, bytes: contentBuffer.length, sha256: newSha });
        }
        if (args.dryRun === true) return ok({ path: target.relative, created: true, dryRun: true, bytes: contentBuffer.length, sha256: newSha });
        if (typeof fs.mkdir === 'function') await fs.mkdir(path.dirname(target.abs), { recursive: true });
        await fs.writeFile(target.abs, contentBuffer);
        return ok({ path: target.relative, created: true, dryRun: false, bytes: contentBuffer.length, sha256: newSha });
      } catch (error) {
        return failure(error.code || 'tool_failed', error.message || 'Write failed');
      }
    }, { mutable: true }), { validate: true }),

    defineTool(toolBase('workspace_replace', 'Replace text inside a workspace file.', {
      type: 'object', properties: { path: { type: 'string' }, oldText: { type: 'string' }, newText: { type: 'string' }, expectedSha256: { type: 'string' }, dryRun: { type: 'boolean' } }, required: ['path', 'oldText', 'newText'],
    }, { capability: 'workspace.write', readOnly: false, destructive: false, needsApproval: true, riskTier: 'R1', sideEffect: 'workspace-write' }, { timeoutMs: 60000, cancellable: true, concurrentSafe: false }), async (args, ctx) => withWorkspace(ctx, async (descriptor) => {
      try {
        if (typeof args.path !== 'string' || typeof args.oldText !== 'string' || !args.oldText || typeof args.newText !== 'string') {
          throw domainError('invalid_arguments', 'path, oldText, newText are required');
        }
        const target = await resolveTarget(descriptor, args.path);
        if (!target.exists) throw domainError('file_not_found', 'File not found');
        const { buffer, content } = await readText(target.abs, limits.maxReadBytes);
        if (typeof args.expectedSha256 === 'string' && args.expectedSha256 !== sha256(buffer)) throw domainError('expected_sha256_mismatch', 'expectedSha256 does not match current file content');
        if (!content.includes(args.oldText)) throw domainError('old_text_not_found', 'oldText was not found in the file');
        const parts = content.split(args.oldText);
        const next = parts.join(args.newText);
        const nextBuffer = Buffer.from(next, 'utf8');
        if (nextBuffer.length > limits.maxWriteBytes) throw domainError('too_large', 'Result exceeds write limit');
        if (args.dryRun === true) return ok({ path: target.relative, replacements: parts.length - 1, dryRun: true, sha256: sha256(nextBuffer) });
        await fs.writeFile(target.abs, nextBuffer);
        return ok({ path: target.relative, replacements: parts.length - 1, dryRun: false, sha256: sha256(nextBuffer), bytes: nextBuffer.length });
      } catch (error) {
        return failure(error.code || 'tool_failed', error.message || 'Replace failed');
      }
    }, { mutable: true }), { validate: true }),

    defineTool(toolBase('workspace_exec', 'Execute a shell command inside the workspace.', {
      type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string' }, timeoutMs: { type: 'integer' } }, required: ['command'],
    }, { capability: 'workspace.exec', readOnly: false, destructive: true, needsApproval: true, riskTier: 'R2', sideEffect: 'execution' }, { timeoutMs: Math.min(limits.defaultCommandTimeoutMs, limits.maxCommandTimeoutMs), cancellable: true, concurrentSafe: false }), async (args, ctx) => withWorkspace(ctx, async (descriptor) => {
      try {
        const validated = validateCommand(args.command);
        const target = await resolveTarget(descriptor, args.cwd);
        const info = await fs.stat(target.abs);
        if (!info.isDirectory) throw domainError('not_a_directory', 'cwd is not a directory');
        const timeoutMs = clampInt(args.timeoutMs, limits.defaultCommandTimeoutMs, 100, limits.maxCommandTimeoutMs);
        const run = await runForeground(validated.text, target.abs, timeoutMs, ctx.signal);
        if (run.timedOut) return failure('timeout', `Command timed out after ${timeoutMs}ms`, { timeoutMs }, 'timeout');
        if (run.cancelled) return failure('tool_cancelled', 'Command cancelled', {}, 'tool_cancelled');
        return ok({ code: run.code, signal: run.signal, stdout: run.stdout, stderr: run.stderr, truncated: run.truncated, pid: run.pid, riskWarnings: validated.warnings });
      } catch (error) {
        return failure(error.code || 'tool_failed', error.message || 'Command failed');
      }
    }, { mutable: true }), { validate: true }),

    defineTool(toolBase('workspace_exec_background', 'Start a background shell command inside the workspace.', {
      type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string' } }, required: ['command'],
    }, { capability: 'workspace.exec', readOnly: false, destructive: true, needsApproval: true, riskTier: 'R2', sideEffect: 'execution' }, { timeoutMs: 30000, cancellable: false, concurrentSafe: false }), async (args, ctx) => withWorkspace(ctx, async (descriptor) => {
      try {
        const validated = validateCommand(args.command);
        const target = await resolveTarget(descriptor, args.cwd);
        const info = await fs.stat(target.abs);
        if (!info.isDirectory) throw domainError('not_a_directory', 'cwd is not a directory');
        const job = await runBackground(validated.text, target.abs, ctx);
        return ok({ ...publicJob(job), riskWarnings: validated.warnings.map(safeText) });
      } catch (error) {
        return failure(error.code || 'tool_failed', error.message || 'Command failed');
      }
    }, { mutable: true }), { validate: true }),

    defineTool(toolBase('process_status', 'Inspect background processes started by this workspace tool pack.', {
      type: 'object', properties: { jobId: { type: 'string' } },
    }, { capability: 'workspace.read' }, { concurrentSafe: true }), async (args) => {
      if (args && args.jobId) {
        const job = jobs.get(String(args.jobId));
        if (!job) return failure('process_not_found', 'Background process not found');
        return ok(publicJob(job));
      }
      return ok({ processes: [...jobs.values()].map(publicJob) });
    }, { validate: true }),

    defineTool(toolBase('process_stop', 'Stop a background process started by this workspace tool pack.', {
      type: 'object', properties: { jobId: { type: 'string' } }, required: ['jobId'],
    }, { capability: 'workspace.exec', readOnly: false, destructive: true, needsApproval: true, riskTier: 'R2', sideEffect: 'execution' }, { timeoutMs: 10000, cancellable: true, concurrentSafe: false }), async (args) => {
      const job = jobs.get(String((args && args.jobId) || ''));
      if (!job) return failure('process_not_found', 'Background process not found');
      if (job.status !== 'running') return ok(publicJob(job));
      job.cancelRequested = true;
      await proc.kill(job.handle, 'SIGTERM');
      if (!job.handle.exited) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 200);
          job.handle.onExit(() => { clearTimeout(timer); resolve(); });
        });
      }
      if (!job.handle.exited) await proc.kill(job.handle, 'SIGKILL');
      if (!job.status || job.status === 'running') {
        job.status = 'cancelled';
        job.finishedAt = job.finishedAt || new Date().toISOString();
      }
      emitJobEvent(job);
      return ok(publicJob(job));
    }, { validate: true }),
  ];

  return tools;
}

module.exports = { createWorkspaceToolPack, SENSITIVE_SEGMENTS, SKIP_DIRECTORIES };
