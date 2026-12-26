'use strict';

// HOST-REFACTOR-F3 — 工作区文件工具实现（list/find/search/read/write/replace）
// 自 workspace-tools.js 原样外迁，零行为变化。

const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const readline = require('readline');
const {
  DEFAULT_MAX_ENTRIES,
  DEFAULT_MAX_READ_LINES,
  MAX_READ_LINES,
  MAX_TEXT_FILE_BYTES,
  MAX_WRITE_BYTES,
  SKIP_DIRECTORIES,
  SENSITIVE_SEGMENTS,
} = require('./constants');
const { clampInteger, errorResult, resolveWorkspaceTarget, sha256 } = require('../../helpers/agent/workspace-tools-internals');
const { buildChangeSummary, buildChangeDiff } = require('./change-diff');
const { tryRipgrepSearch } = require('./ripgrep-search');

function createFileTools({ withWorkspace, withTargetLock }) {
  async function listDirectory(args = {}, ctx = {}) {
    return withWorkspace(ctx, async ({ root }) => {
      const resolved = await resolveWorkspaceTarget(root, args.path || '.');
      const stat = await fsp.stat(resolved.target);
      if (!stat.isDirectory()) return errorResult('not_a_directory', '目标不是目录');
      const includeHidden = args.includeHidden === true;
      const limit = clampInteger(args.limit, DEFAULT_MAX_ENTRIES, 1, 500);
      const dirents = await fsp.readdir(resolved.target, { withFileTypes: true });
      const entries = [];
      for (const entry of dirents) {
        if (SENSITIVE_SEGMENTS.has(entry.name.toLowerCase())) continue;
        if (!includeHidden && entry.name.startsWith('.')) continue;
        if (entry.isSymbolicLink()) continue;
        const fullPath = path.join(resolved.target, entry.name);
        const itemStat = await fsp.stat(fullPath);
        entries.push({
          name: entry.name,
          path: path.relative(root, fullPath).replace(/\\/g, '/'),
          type: entry.isDirectory() ? 'directory' : 'file',
          ...(entry.isFile() ? { sizeBytes: itemStat.size } : {}),
          modifiedAt: itemStat.mtime.toISOString(),
        });
      }
      entries.sort((a, b) => {
        if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      return {
        ok: true,
        path: resolved.relativePath,
        entries: entries.slice(0, limit),
        truncated: entries.length > limit,
      };
    });
  }

  async function loadGitignoreMatchers(root) {
    try {
      const raw = await fsp.readFile(path.join(root, '.gitignore'), 'utf8');
      return raw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#') && !line.startsWith('!'))
        .map((pattern) => {
          const dirOnly = pattern.endsWith('/');
          const clean = pattern.replace(/^\//, '').replace(/\/$/, '');
          if (!clean) return null;
          const regex = globToRegExp(clean.includes('/') ? clean : `**/${clean}`);
          const baseRegex = !clean.includes('/') ? globToRegExp(clean) : null;
          return { dirOnly, regex, baseRegex };
        })
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  function isGitignored(matchers, relativePath, name, isDir) {
    if (!matchers || matchers.length === 0) return false;
    for (const m of matchers) {
      if (m.dirOnly && !isDir) continue;
      if (m.regex.test(relativePath) || (m.baseRegex && m.baseRegex.test(name))) return true;
    }
    return false;
  }

  async function hasBinaryHeader(filePath) {
    const fh = await fsp.open(filePath, 'r');
    try {
      const probe = Buffer.alloc(8192);
      const { bytesRead } = await fh.read(probe, 0, probe.length, 0);
      return probe.subarray(0, bytesRead).includes(0);
    } finally {
      await fh.close();
    }
  }

  async function walkFiles(root, start, args, onFile) {
    const maxDepth = clampInteger(args.maxDepth, 8, 0, 20);
    const maxFiles = clampInteger(args.maxFiles, 5000, 1, 20_000);
    const includeHidden = args.includeHidden === true;
    const ignoreMatchers = args.respectGitignore === false ? [] : await loadGitignoreMatchers(root);
    let visited = 0;
    let stopped = false;

    async function walk(directory, depth) {
      if (stopped || depth > maxDepth) return;
      let dirents;
      try {
        dirents = await fsp.readdir(directory, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of dirents) {
        if (stopped) break;
        if (SENSITIVE_SEGMENTS.has(entry.name.toLowerCase())) continue;
        if (!includeHidden && entry.name.startsWith('.')) continue;
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory() && SKIP_DIRECTORIES.has(entry.name)) continue;
        const fullPath = path.join(directory, entry.name);
        const relPath = path.relative(root, fullPath).replace(/\\/g, '/');
        if (isGitignored(ignoreMatchers, relPath, entry.name, entry.isDirectory())) continue;
        if (entry.isDirectory()) {
          await walk(fullPath, depth + 1);
          continue;
        }
        if (!entry.isFile()) continue;
        visited += 1;
        if (visited > maxFiles) {
          stopped = true;
          break;
        }
        await onFile(fullPath, relPath);
      }
    }

    await walk(start, 0);
    return { visited: Math.min(visited, maxFiles), stopped };
  }

  function globToRegExp(pattern) {
    const source = String(pattern || '*')
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*/g, '\u0000')
      .replace(/\*/g, '[^/]*')
      .replace(/\?/g, '[^/]')
      .replace(String.fromCharCode(0), '.*');
    return new RegExp(`^${source}$`, 'i');
  }

  async function findFiles(args = {}, ctx = {}) {
    return withWorkspace(ctx, async ({ root }) => {
      const resolved = await resolveWorkspaceTarget(root, args.path || '.');
      const stat = await fsp.stat(resolved.target);
      if (!stat.isDirectory()) return errorResult('not_a_directory', '查找起点不是目录');
      const pattern = String(args.pattern || '*').trim() || '*';
      const matcher = globToRegExp(pattern);
      const limit = clampInteger(args.limit, DEFAULT_MAX_ENTRIES, 1, 500);
      const matches = [];
      const walk = await walkFiles(root, resolved.target, args, async (fullPath, relativePath) => {
        if (matches.length >= limit) return;
        if (matcher.test(relativePath) || matcher.test(path.basename(relativePath))) {
          const fileStat = await fsp.stat(fullPath);
          matches.push({ path: relativePath, sizeBytes: fileStat.size, modifiedAt: fileStat.mtime.toISOString() });
        }
      });
      return {
        ok: true,
        pattern,
        matches,
        filesScanned: walk.visited,
        truncated: matches.length >= limit || walk.stopped,
      };
    });
  }

  async function searchText(args = {}, ctx = {}) {
    const query = String(args.query || '');
    if (!query) return errorResult('query_required', 'query 不能为空');
    const caseSensitive = args.caseSensitive === true;
    const useRegex = args.regex === true;
    let patternRe = null;
    if (useRegex) {
      try {
        // eslint-disable-next-line security/detect-non-literal-regexp
        patternRe = new RegExp(query, caseSensitive ? '' : 'i');
      } catch (err) {
        return errorResult('invalid_regex', `无效的正则表达式: ${err && err.message ? err.message : String(err)}`);
      }
    }
    const needle = caseSensitive ? query : query.toLowerCase();
    const contextLines = clampInteger(args.contextLines, 0, 0, 5);
    const matchLine = (line) => (patternRe ? patternRe.test(line) : (caseSensitive ? line : line.toLowerCase()).includes(needle));
    return withWorkspace(ctx, async ({ root }) => {
      const resolved = await resolveWorkspaceTarget(root, args.path || '.');
      const startStat = await fsp.stat(resolved.target);
      const limit = clampInteger(args.limit, 80, 1, 300);
      const fileMatcher = args.filePattern ? globToRegExp(args.filePattern) : null;
      const matches = [];
      let skippedBinaryOrLarge = 0;

      async function inspectFile(fullPath, relativePath) {
        if (ctx && ctx.toolCancelSignal && ctx.toolCancelSignal.aborted) {
          const cancelError = new Error('tool_cancel_requested');
          cancelError.name = 'AbortError';
          throw cancelError;
        }
        if (matches.length >= limit) return;
        if (fileMatcher && !fileMatcher.test(relativePath) && !fileMatcher.test(path.basename(relativePath))) return;
        const stat = await fsp.stat(fullPath);
        if (stat.size > MAX_TEXT_FILE_BYTES) {
          if (await hasBinaryHeader(fullPath)) { skippedBinaryOrLarge += 1; return; }
          const ring = [];
          const rl = readline.createInterface({ input: fs.createReadStream(fullPath, { encoding: 'utf8' }), crlfDelay: Infinity });
          let lineNo = 0;
          try {
            for await (const line of rl) {
              lineNo += 1;
              if (matchLine(line)) {
                matches.push({
                  path: relativePath,
                  line: lineNo,
                  text: line.slice(0, 500),
                  ...(contextLines > 0 ? { before: ring.map((r) => r.slice(0, 500)) } : {}),
                });
                if (matches.length >= limit) break;
              }
              if (contextLines > 0) {
                ring.push(line);
                if (ring.length > contextLines) ring.shift();
              }
            }
          } finally {
            rl.close();
          }
          return;
        }
        const buffer = await fsp.readFile(fullPath);
        if (buffer.includes(0)) {
          skippedBinaryOrLarge += 1;
          return;
        }
        const lines = buffer.toString('utf8').split(/\r?\n/);
        for (const [index, line] of lines.entries()) {
          if (matches.length >= limit) break;
          if (matchLine(line)) {
            matches.push({
              path: relativePath,
              line: index + 1,
              text: line.slice(0, 500),
              ...(contextLines > 0
                ? {
                    before: lines.slice(Math.max(0, index - contextLines), index).map((l) => l.slice(0, 500)),
                    after: lines.slice(index + 1, index + 1 + contextLines).map((l) => l.slice(0, 500)),
                  }
                : {}),
            });
          }
        }
      }

      if (startStat.isDirectory()) {
        const maxDepth = clampInteger(args.maxDepth, 8, 0, 20);
        const rgResult = await tryRipgrepSearch({
          root,
          target: resolved.target,
          query,
          caseSensitive,
          useRegex,
          contextLines,
          respectGitignore: args.respectGitignore !== false,
          includeHidden: args.includeHidden === true,
          maxDepth,
          filePattern: args.filePattern || '',
          limit,
          signal: ctx && ctx.toolCancelSignal,
        });
        if (rgResult) return rgResult;
      }

      let walk = { visited: 1, stopped: false };
      if (startStat.isFile()) {
        await inspectFile(resolved.target, resolved.relativePath);
      } else if (startStat.isDirectory()) {
        walk = await walkFiles(root, resolved.target, args, inspectFile);
      } else {
        return errorResult('unsupported_file_type', '只支持普通文件或目录');
      }
      return {
        ok: true,
        query,
        regex: useRegex,
        matches,
        filesScanned: walk.visited,
        skippedBinaryOrLarge,
        truncated: matches.length >= limit || walk.stopped,
      };
    });
  }

  async function readFile(args = {}, ctx = {}) {
    return withWorkspace(ctx, async ({ root }) => {
      const resolved = await resolveWorkspaceTarget(root, args.path);
      const stat = await fsp.stat(resolved.target);
      if (!stat.isFile()) return errorResult('not_a_file', '目标不是文件');
      if (stat.size > MAX_TEXT_FILE_BYTES) {
        if (await hasBinaryHeader(resolved.target)) return errorResult('binary_file', '二进制文件不能作为文本读取');
        const startLine = clampInteger(args.startLine, 1, 1, 100_000_000);
        const maxLines = clampInteger(args.maxLines, DEFAULT_MAX_READ_LINES, 1, MAX_READ_LINES);
        const endTarget = startLine + maxLines - 1;
        const selected = [];
        let totalLines = 0;
        let hasMore = false;
        const rl = readline.createInterface({ input: fs.createReadStream(resolved.target, { encoding: 'utf8' }), crlfDelay: Infinity });
        try {
          for await (const line of rl) {
            totalLines += 1;
            if (totalLines >= startLine && totalLines <= endTarget) {
              selected.push(line);
            } else if (totalLines > endTarget) {
              hasMore = true;
              break;
            }
          }
        } finally {
          rl.close();
        }
        return {
          ok: true,
          path: resolved.relativePath,
          content: selected.join('\n'),
          startLine,
          endLine: startLine + Math.max(0, selected.length - 1),
          totalLines: hasMore ? null : totalLines,
          sizeBytes: stat.size,
          sha256: null,
          largeFileStreamed: true,
          truncated: hasMore,
        };
      }
      const buffer = await fsp.readFile(resolved.target);
      if (buffer.includes(0)) return errorResult('binary_file', '二进制文件不能作为文本读取');
      const content = buffer.toString('utf8');
      const lines = content.split(/\r?\n/);
      const startLine = clampInteger(args.startLine, 1, 1, Math.max(1, lines.length));
      const maxLines = clampInteger(args.maxLines, DEFAULT_MAX_READ_LINES, 1, MAX_READ_LINES);
      const selected = lines.slice(startLine - 1, startLine - 1 + maxLines);
      return {
        ok: true,
        path: resolved.relativePath,
        content: selected.join('\n'),
        startLine,
        endLine: startLine + Math.max(0, selected.length - 1),
        totalLines: lines.length,
        sizeBytes: stat.size,
        sha256: sha256(buffer),
        truncated: startLine - 1 + selected.length < lines.length,
      };
    });
  }

  async function atomicPublish(target, content, expected, options = {}) {
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const tempPath = path.join(
      path.dirname(target),
      `.petri-${options.prefix || 'write'}-${process.pid}-${crypto.randomBytes(6).toString('hex')}`
    );
    try {
      await fsp.writeFile(tempPath, content, {
        encoding: 'utf8',
        mode: options.mode == null ? 0o600 : options.mode,
        flag: 'wx',
      });
      if (expected != null) {
        const latest = await fsp.readFile(target);
        if (sha256(latest) !== sha256(expected)) {
          throw Object.assign(new Error('文件在写入期间发生变化'), { code: 'content_conflict' });
        }
        await fsp.rename(tempPath, target);
        return;
      }
      try {
        await fsp.link(tempPath, target);
      } catch (error) {
        if (error && error.code === 'EEXIST') {
          throw Object.assign(new Error('目标文件在写入前已被创建'), {
            code: 'content_conflict',
          });
        }
        throw error;
      }
    } finally {
      await fsp.rm(tempPath, { force: true }).catch(() => {});
    }
  }

  async function checkWritePreconditions(target, args) {
    let existing = null;
    try {
      existing = await fsp.readFile(target);
    } catch (error) {
      if (!error || error.code !== 'ENOENT') throw error;
    }
    if (existing && args.overwrite !== true) {
      throw Object.assign(new Error('目标文件已存在；覆写时必须显式传 overwrite=true'), {
        code: 'overwrite_required',
      });
    }
    if (existing && !args.expectedSha256) {
      throw Object.assign(new Error('覆写已有文件必须提供 expectedSha256'), {
        code: 'expected_sha256_required',
      });
    }
    if (args.expectedSha256 && (!existing || sha256(existing) !== String(args.expectedSha256))) {
      throw Object.assign(new Error('文件已发生变化，expectedSha256 不匹配'), {
        code: 'content_conflict',
      });
    }
    return existing;
  }

  async function writeFile(args = {}, ctx = {}) {
    const content = String(args.content == null ? '' : args.content);
    if (Buffer.byteLength(content) > MAX_WRITE_BYTES) {
      return errorResult('content_too_large', `单次写入上限为 ${MAX_WRITE_BYTES} 字节`);
    }
    return withWorkspace(ctx, async ({ root }) => {
      const resolved = await resolveWorkspaceTarget(root, args.path, {
        createRoot: args.dryRun !== true,
      });
      return withTargetLock(resolved.target, async () => {
        const existing = await checkWritePreconditions(resolved.target, args);
        const changeSummary = buildChangeSummary(resolved.relativePath, existing, content);
        const changeDiff = buildChangeDiff(existing, content);
        if (args.dryRun !== true) {
          await atomicPublish(resolved.target, content, existing, { prefix: 'write' });
        }
        return {
          ok: true,
          path: resolved.relativePath,
          created: !existing,
          sizeBytes: Buffer.byteLength(content),
          previousSha256: existing ? sha256(existing) : null,
          sha256: sha256(content),
          dryRun: args.dryRun === true,
          changeSummary,
          changeDiff,
        };
      });
    }, { createRoot: args.dryRun !== true, requireCompatible: true });
  }

  async function replaceText(args = {}, ctx = {}) {
    const rawEdits = Array.isArray(args.edits) && args.edits.length > 0
      ? args.edits
      : [{ oldText: args.oldText, newText: args.newText }];
    if (!args.expectedSha256) {
      return errorResult('expected_sha256_required', '文本替换必须提供 expectedSha256');
    }
    const edits = rawEdits.map((e) => ({
      oldText: String((e && e.oldText) == null ? '' : e.oldText),
      newText: String((e && e.newText) == null ? '' : e.newText),
    }));
    for (const [editIndex, edit] of edits.entries()) {
      if (!edit.oldText) return errorResult('old_text_required', `第 ${editIndex + 1} 条 edit 的 oldText 不能为空`, { editIndex });
    }
    return withWorkspace(ctx, async ({ root }) => {
      const resolved = await resolveWorkspaceTarget(root, args.path, {
        createRoot: args.dryRun !== true,
      });
      return withTargetLock(resolved.target, async () => {
        const stat = await fsp.stat(resolved.target);
        if (!stat.isFile()) return errorResult('not_a_file', '目标不是文件');
        if (stat.size > MAX_TEXT_FILE_BYTES) return errorResult('file_too_large', '文件过大，拒绝文本替换');
        const before = await fsp.readFile(resolved.target, 'utf8');
        if (sha256(before) !== String(args.expectedSha256)) {
          return errorResult('content_conflict', '文件已发生变化，expectedSha256 不匹配');
        }
        let after = before;
        for (const [editIndex, edit] of edits.entries()) {
          let count = 0;
          let position = after.indexOf(edit.oldText);
          while (position !== -1) {
            count += 1;
            position = after.indexOf(edit.oldText, position + edit.oldText.length);
          }
          if (count === 0) return errorResult('text_not_found', `oldText 未找到（editIndex=${editIndex}）`, { editIndex });
          if (count !== 1) {
            return errorResult('text_not_unique', `oldText 匹配 ${count} 次；必须提供唯一片段（editIndex=${editIndex}）`, { editIndex });
          }
          after = after.replace(edit.oldText, edit.newText);
        }
        if (Buffer.byteLength(after) > MAX_WRITE_BYTES) {
          return errorResult('content_too_large', `替换后的文件超过 ${MAX_WRITE_BYTES} 字节`);
        }
        const changeSummary = buildChangeSummary(resolved.relativePath, before, after);
        const changeDiff = buildChangeDiff(before, after);
        if (args.dryRun !== true) {
          await atomicPublish(resolved.target, after, before, {
            prefix: 'replace',
            mode: stat.mode & 0o777,
          });
        }
        return {
          ok: true,
          path: resolved.relativePath,
          replacements: edits.length,
          previousSha256: sha256(before),
          sha256: sha256(after),
          dryRun: args.dryRun === true,
          changeSummary,
          changeDiff,
        };
      });
    }, { createRoot: args.dryRun !== true, requireCompatible: true });
  }

  return {
    listDirectory,
    findFiles,
    searchText,
    readFile,
    writeFile,
    replaceText,
  };
}

module.exports = { createFileTools };
