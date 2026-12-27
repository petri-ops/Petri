'use strict';

// HOST-REFACTOR-F3 — 命令 shell 选择、输出预算与失败提示（自 workspace-tools.js
// 原样外迁，零行为变化）；平台判断由调用方注入，避免新增散落平台分支文件。

const fsp = require('fs/promises');
const path = require('path');

function createCommandHelpers({ platform }) {
  function shellInvocation(command, shellPreference) {
    // BLOCK-33 P2 — shell 选择：auto（平台默认）| posix | powershell | cmd。
    // Windows 上 PowerShell 提供现代语法（对象管道、POSIX 风格引号），降低方言陷阱。
    // UI-315 优化 — Windows 中文环境 PowerShell/cmd 默认输出 GBK，按 UTF-8 解码即乱码：
    // powershell 注入 [Console]::OutputEncoding=UTF8、cmd 前置 chcp 65001，统一按 UTF-8 出流。
    const preference = String(shellPreference || 'auto').toLowerCase();
    if (preference === 'posix') {
      if (platform === 'win32') {
        return { error: 'posix shell 在 Windows 上不可用，请使用 powershell 或 cmd' };
      }
      return {
        executable: process.env.SHELL && path.isAbsolute(process.env.SHELL) ? process.env.SHELL : '/bin/sh',
        args: ['-lc', command],
      };
    }
    if (preference === 'powershell') {
      const executable = platform === 'win32' ? 'powershell.exe' : 'pwsh';
      const inner = platform === 'win32'
        ? '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; ' + command
        : command;
      return {
        executable,
        args: ['-NoProfile', '-NonInteractive', '-Command', inner],
      };
    }
    if (preference === 'cmd') {
      if (platform !== 'win32') {
        return { error: 'cmd.exe 仅在 Windows 上可用' };
      }
      return {
        executable: process.env.ComSpec || 'cmd.exe',
        args: ['/d', '/s', '/c', 'chcp 65001>nul & ' + command],
      };
    }
    if (platform === 'win32') {
      return {
        executable: process.env.ComSpec || 'cmd.exe',
        args: ['/d', '/s', '/c', 'chcp 65001>nul & ' + command],
      };
    }
    return {
      executable: process.env.SHELL && path.isAbsolute(process.env.SHELL) ? process.env.SHELL : '/bin/sh',
      args: ['-lc', command],
    };
  }

  const CMD_BUILTINS = new Set([
    'cd', 'dir', 'echo', 'type', 'copy', 'del', 'md', 'rd', 'ren', 'move', 'set', 'exit',
    'for', 'if', 'call', 'cls', 'ver', 'vol', 'where', 'mklink', 'title', 'time', 'date',
    'start', 'pushd', 'popd', 'goto', 'shift', 'setlocal', 'endlocal', 'pause', 'rem',
  ]);

  function isCommandNotFoundText(combined) {
    return /ENOENT|is not recognized|command not found|无法将.*识别|系统找不到指定的文件/i.test(combined || '');
  }

  function commandQueryToken(command) {
    const first = String(command || '').trim().split(/\s+/)[0] || '';
    return first.replace(/^["']+|["']+$/g, '').split(/[\\/]/).pop() || first;
  }

  async function executableTokenExists(token, cwdRoot) {
    if (!token || CMD_BUILTINS.has(token.toLowerCase())) return true;
    const exts = platform === 'win32'
      ? (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').map((e) => e.toLowerCase())
      : [''];
    const dirs = [cwdRoot, ...(process.env.PATH || '').split(path.delimiter).filter(Boolean)];
    for (const dir of dirs) {
      for (const ext of exts) {
        try {
          if ((await fsp.stat(path.join(dir, token.toLowerCase() + ext))).isFile()) return true;
          if ((await fsp.stat(path.join(dir, token + ext))).isFile()) return true;
        } catch { /* 探测失败静默跳过 */ }
      }
    }
    return false;
  }

  async function collectCommandCandidates(dir) {
    const hint = { npmScripts: [], testFiles: [], runnerFiles: [] };
    try {
      const pkg = JSON.parse(await fsp.readFile(path.join(dir, 'package.json'), 'utf8'));
      hint.npmScripts = Object.keys(pkg.scripts || {}).slice(0, 10);
    } catch { /* package.json 缺失或非法：静默跳过 */ }
    try {
      const rootNames = (await fsp.readdir(dir, { withFileTypes: true }))
        .filter((d) => d.isFile())
        .map((d) => d.name);
      hint.testFiles = rootNames.filter((n) => /\.test\.(js|mjs|cjs|ts)$|\.spec\.(js|mjs|cjs|ts)$/.test(n)).sort().slice(0, 8);
      const knownRunners = ['run-tests.js', 'Makefile', 'justfile', 'pytest.ini', 'pyproject.toml'];
      hint.runnerFiles = knownRunners.filter((k) => rootNames.includes(k)).slice(0, 5);
      try {
        const testDirNames = (await fsp.readdir(path.join(dir, 'test'), { withFileTypes: true }))
          .filter((d) => d.isFile())
          .map((d) => d.name)
          .filter((n) => /\.(test|spec)\.(js|mjs|cjs|ts)$/.test(n))
          .sort()
          .slice(0, 8)
          .map((n) => `test/${n}`);
        hint.testFiles = [...hint.testFiles, ...testDirNames].slice(0, 8);
      } catch { /* 无 test 目录：静默跳过 */ }
    } catch { /* 目录读取失败：静默跳过 */ }
    return hint;
  }

  // BLOCK-510 P1c — shell 语义误区 hint：`set -e <命令>` 把命令名当作 set 的位置参数，
  // 命令根本不会执行（实证：agent 取证链 cdp.mjs 首段静默跳过、后续链语义错位）。
  // 失败反馈带此 hint 让模型一次自我纠正（对标 attachCommandNotFoundHint 同形）。
  function attachShellSemanticsHint(result) {
    if (!result || result.ok) return result;
    if (typeof result.command === 'string' && /^\s*set\s+-e\s+\S/.test(result.command)) {
      result.shellSemanticsHint = 'set -e 后跟命令名不会执行该命令（set 把后续词当作位置参数）。需要「错误即停」请单独使用一句 set -e（或 set -o errexit），与命令用 && 或分号分隔，例如 `set -e && <命令>`；本命令的前半段因此没有执行。';
      if (!result.note) result.note = result.shellSemanticsHint;
    }
    // conv_0d113948-4a2：which/command -v 探测不存在工具返回 exit 1（stdout 已有有用产出、
    // stderr 空），会被误计为 handler_error。给模型可执行的探测写法，不掩盖真实失败。
    const exitCode = Number.isInteger(result.exitCode) ? result.exitCode : null;
    const stdout = typeof result.stdout === 'string' ? result.stdout.trim() : '';
    const stderr = typeof result.stderr === 'string' ? result.stderr.trim() : '';
    const command = typeof result.command === 'string' ? result.command : '';
    if (exitCode === 1 && stdout && !stderr && /(?:^|[;\s])(?:which|command\s+-v)\s+\S/.test(command)) {
      result.probeExitHint = '探测命令中 which/command -v 对不存在的工具返回 exit 1（即使前半段已成功）；用 `command -v <工具> || true` 或 `2>/dev/null || true` 包裹可选探测，避免把探测误判为失败。';
      if (!result.note) result.note = result.probeExitHint;
    }
    return result;
  }

  async function attachCommandNotFoundHint(result, notFoundEvidence, cwdRoot) {
    const exitCode = Number.isInteger(result.exitCode) ? result.exitCode : 1;
    const looksNotFound = isCommandNotFoundText(notFoundEvidence)
      || (exitCode === 1 && !(result.stdout || '').trim() && !(await executableTokenExists(commandQueryToken(result.command), cwdRoot)));
    if (!looksNotFound) return result;
    const hint = await collectCommandCandidates(cwdRoot);
    const parts = [];
    if (hint.npmScripts.length) parts.push(`npm scripts: ${hint.npmScripts.join(' / ')}`);
    if (hint.testFiles.length) parts.push(`测试文件: ${hint.testFiles.join(' / ')}`);
    if (hint.runnerFiles.length) parts.push(`runner: ${hint.runnerFiles.join(' / ')}`);
    result.commandNotFoundHint = { query: commandQueryToken(result.command), ...hint };
    result.note = `命令不存在（${result.commandNotFoundHint.query}）。工作区内可用候选 → ${parts.length ? parts.join('；') : '（未发现 package.json scripts / 测试文件）'}`;
    return result;
  }

  // BLOCK-54 P1 — token 级输出预算截断（tiktoken countTokens，fallback chars/4）
  function applyOutputTokenBudget(text, budget) {
    if (!text) return { text: '', truncated: false };
    const { countTokens } = require('../../helpers/model/token-estimator');
    const tokens = countTokens(text);
    if (tokens <= budget) return { text, truncated: false };
    let cut = text.slice(0, Math.max(Math.floor((text.length * budget) / tokens) - 64, 1));
    while (cut.length > 1 && countTokens(cut) > budget) {
      cut = cut.slice(0, Math.floor(cut.length * 0.9));
    }
    return { text: cut, truncated: true };
  }

  return {
    shellInvocation,
    attachShellSemanticsHint,
    attachCommandNotFoundHint,
    applyOutputTokenBudget,
  };
}

module.exports = { createCommandHelpers };
