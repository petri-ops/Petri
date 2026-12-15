'use strict';

const fsp = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');

function sanitizeEnv(baseEnv = process.env, extra = {}) {
  const source = baseEnv && typeof baseEnv === 'object' ? baseEnv : {};
  const {
    PATH, HOME, USER, LOGNAME, USERPROFILE, TMPDIR, TMP, TEMP,
    SystemRoot, ComSpec, PATHEXT, LANG, LC_ALL, SHELL, TERM,
  } = source;
  const basePairs = [
    ['PATH', PATH], ['HOME', HOME], ['USER', USER], ['LOGNAME', LOGNAME], ['USERPROFILE', USERPROFILE],
    ['TMPDIR', TMPDIR], ['TMP', TMP], ['TEMP', TEMP], ['SystemRoot', SystemRoot], ['ComSpec', ComSpec],
    ['PATHEXT', PATHEXT], ['LANG', LANG], ['LC_ALL', LC_ALL], ['SHELL', SHELL], ['TERM', TERM],
  ].filter(([, value]) => typeof value === 'string' && value);
  const extraPairs = extra && typeof extra === 'object'
    ? Object.entries(extra).filter(([key, value]) => typeof value === 'string' && key && !key.startsWith('PETRI_'))
    : [];
  return Object.fromEntries([...basePairs, ...extraPairs]);
}

function createNodeFsAdapter() {
  return {
    async readFile(target) { return fsp.readFile(target); },
    async writeFile(target, data, options) { return fsp.writeFile(target, data, options); },
    async readdir(target) {
      const entries = await fsp.readdir(target, { withFileTypes: true });
      return entries.map((entry) => ({
        name: entry.name,
        isFile: entry.isFile(),
        isDirectory: entry.isDirectory(),
        isSymbolicLink: entry.isSymbolicLink(),
      }));
    },
    async stat(target) {
      const info = await fsp.stat(target);
      return { size: info.size, mtimeMs: info.mtimeMs, isFile: info.isFile(), isDirectory: info.isDirectory() };
    },
    async realpath(target) { return fsp.realpath(target); },
    async rename(from, to) { return fsp.rename(from, to); },
    async unlink(target) { return fsp.unlink(target); },
    async mkdir(target, options) { return fsp.mkdir(target, options); },
    async lstat(target) {
      const info = await fsp.lstat(target);
      return { isSymbolicLink: info.isSymbolicLink(), isFile: info.isFile(), isDirectory: info.isDirectory() };
    },
  };
}

function createNodeProcessAdapter() {
  const platform = process.platform === 'win32' ? 'win32' : 'posix';
  const children = new WeakMap();

  function makeHandle(child, detached) {
    const exitListeners = new Set();
    let exited = false;
    let exitInfo = { code: null, signal: null };
    child.once('exit', (code, signal) => {
      exited = true;
      exitInfo = { code: code == null ? null : code, signal: signal || null };
      for (const listener of [...exitListeners]) {
        try { listener(exitInfo); } catch { /* listener errors are isolated */ }
      }
      exitListeners.clear();
    });
    const handle = {
      pid: child.pid,
      get exited() { return exited; },
      get exitInfo() { return exitInfo; },
      onExit(listener) {
        if (exited) {
          try { listener(exitInfo); } catch { /* isolated */ }
          return () => {};
        }
        exitListeners.add(listener);
        return () => exitListeners.delete(listener);
      },
      stdout: child.stdout || undefined,
      stderr: child.stderr || undefined,
    };
    children.set(handle, { child, detached: detached === true });
    return handle;
  }

  return {
    platform,
    spawn(input = {}) {
      const env = sanitizeEnv(process.env, input.env || {});
      const detached = input.detached === true && platform !== 'win32';
      const child = spawn(String(input.executable), Array.isArray(input.args) ? input.args.map(String) : [], {
        cwd: input.cwd || process.cwd(),
        env,
        detached,
        windowsHide: input.windowsHide !== false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return makeHandle(child, detached);
    },
    async kill(handle, signal) {
      const entry = handle && children.get(handle);
      if (!entry) return false;
      const { child, detached } = entry;
      const normalizedSignal = signal === 'SIGKILL' ? 'SIGKILL' : 'SIGTERM';
      try {
        if (platform === 'win32' && signal === 'SIGKILL' && Number.isInteger(handle.pid) && handle.pid > 0) {
          const killer = spawn('taskkill', ['/pid', String(handle.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
          await new Promise((resolve) => killer.once('exit', resolve));
          return true;
        }
        if (platform !== 'win32' && detached && Number.isInteger(handle.pid) && handle.pid > 0) {
          try { process.kill(-handle.pid, normalizedSignal); return true; } catch { /* fall through to child kill */ }
        }
        return child.kill(normalizedSignal) === true;
      } catch {
        return false;
      }
    },
  };
}

function isAbsolutePath(value) {
  return typeof value === 'string' && path.isAbsolute(value);
}

module.exports = {
  sanitizeEnv,
  createNodeFsAdapter,
  createNodeProcessAdapter,
  isAbsolutePath,
};
