'use strict';

const { execFileSync, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
// BLOCK-92 Wave C-9 — git 运行时探测/诊断脱敏/pathspec 校验/porcelain 解析/
// unified-diff 反演已外迁 ./git-adapter/runtime.js（纯搬运零行为变化）；
// 本文件保留 createGitAdapter 工厂闭包（同 tools-executor 先例）。
const {
  GIT_ADAPTER_VERSION,
  MINIMUM_GIT_VERSION,
  FORBIDDEN_PATHSPECS,
  GitAdapterError,
  redactGitDiagnostic,
  parseGitVersion,
  baseEnv,
  resetGitRuntimeCache,
  detectGitRuntime,
  assertSafePathspecs,
  assertSafeRef,
  parsePorcelainZ,
  invertUnifiedDiff,
  HASH_OBJECT_TIMEOUT_MS,
  HASH_OBJECT_MAX_ATTEMPTS,
} = require('./git-adapter/runtime');

function createGitAdapter(options = {}) {
  const { gitDir, workTree } = options;
  if (!gitDir || typeof gitDir !== 'string') {
    throw new GitAdapterError('git_dir_required', 'gitDir is required.');
  }
  if (!workTree || typeof workTree !== 'string') {
    throw new GitAdapterError('work_tree_required', 'workTree is required.');
  }
  // BLOCK-67 P3：remoteSsh 模式——同一 argv 面经 `ssh <alias> git` 在远端执行
  // （远程 POSIX 路径不做本地 path.resolve；只读链先行，写操作 argv 数组同通道无注入面）。
  const remoteSsh = options.remoteSsh && options.remoteSsh.alias
    ? { alias: String(options.remoteSsh.alias).replace(/[^A-Za-z0-9._-]/g, '') }
    : null;
  const resolvedGitDir = remoteSsh ? gitDir : path.resolve(gitDir);
  const resolvedWorkTree = remoteSsh ? workTree : path.resolve(workTree);
  const gitBin = options.gitBin || 'git';
  const allowHooks = options.allowHooks === true;
  const identity = options.identity || null;
  const scope = { gitDir: resolvedGitDir, workTree: resolvedWorkTree, remote: !!remoteSsh };

  /** 远端执行：ssh <alias> git <argv>（BatchMode；env 不外传，只读语义足够）。 */
  function execGitArgv(argv, execOptions) {
    if (!remoteSsh) return execFileSync(gitBin, argv, execOptions);
    return execFileSync(
      'ssh',
      ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '--', remoteSsh.alias, 'git', ...argv],
      execOptions
    );
  }

  /**
   * 执行一条 git 命令。参数以数组传入，不经 shell。
   *
   * @param {string[]} args
   * @param {{ allowFailure?: boolean, readOnly?: boolean, timeout?: number }} [runOptions]
   */
  function run(args, runOptions = {}) {
    const prefix = ['--git-dir', resolvedGitDir, '--work-tree', resolvedWorkTree];
    if (!allowHooks) {
      // 指向一个我们从不创建的目录 → git 找不到任何 hook，等价于禁用。
      prefix.unshift('-c', `core.hooksPath=${path.join(resolvedGitDir, 'petri-disabled-hooks')}`);
    }
    const env = baseEnv();
    if (runOptions.readOnly) env.GIT_OPTIONAL_LOCKS = '0';
    let stdout = '';
    try {
      stdout = execGitArgv([...prefix, ...args], {
        encoding: 'utf8',
        cwd: remoteSsh ? undefined : (fs.existsSync(resolvedWorkTree) ? resolvedWorkTree : undefined),
        env: { ...env, ...(runOptions.env || {}) },
        input: runOptions.input,
        timeout: runOptions.timeout || 60000,
        maxBuffer: 32 * 1024 * 1024,
        stdio: [runOptions.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
      return { ok: true, stdout: stdout == null ? '' : String(stdout), stderr: '', status: 0 };
    } catch (error) {
      const systemCode = error && typeof error.code === 'string' ? error.code : null;
      const failure = {
        ok: false,
        command: args[0] || null,
        stdout: error && error.stdout ? String(error.stdout) : '',
        stderr: redactGitDiagnostic(error && error.stderr ? String(error.stderr) : (error && error.message), scope),
        status: error && typeof error.status === 'number' ? error.status : null,
        systemCode,
        signal: error && typeof error.signal === 'string' ? error.signal : null,
        killed: error && error.killed === true,
        code: systemCode === 'ENOENT' ? 'git_executable_not_found' : 'git_command_failed',
      };
      if (runOptions.allowFailure) return failure;
      throw new GitAdapterError(failure.code, `git ${args[0] || ''} failed`, failure);
    }
  }

  function identityArgs() {
    if (!identity || !identity.name || !identity.email) return [];
    return ['-c', `user.name=${identity.name}`, '-c', `user.email=${identity.email}`];
  }

  /**
   * BLOCK-41 — 异步执行一条 git 命令（push/pull 等网络操作专用）。
   * 与 run() 同参同样走数组 + 不经 shell + 诊断脱敏，但不阻塞主进程事件循环：
   * push/pull 可能等待网络/凭据数十秒，execFileSync 会冻结整个 IPC 通道。
   * @param {string[]} args
   * @param {{ allowFailure?: boolean, readOnly?: boolean, timeout?: number }} [runOptions]
   * @returns {Promise<{ok: boolean, stdout: string, stderr: string, status: number|null, code?: string, command: string|null}>}
   */
  function runAsync(args, runOptions = {}) {
    const prefix = ['--git-dir', resolvedGitDir, '--work-tree', resolvedWorkTree];
    if (!allowHooks) {
      prefix.unshift('-c', `core.hooksPath=${path.join(resolvedGitDir, 'petri-disabled-hooks')}`);
    }
    const env = baseEnv();
    if (runOptions.readOnly) env.GIT_OPTIONAL_LOCKS = '0';
    const command = remoteSsh
      ? ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '--', remoteSsh.alias, 'git', ...prefix, ...args]
      : [gitBin, ...prefix, ...args];
    return new Promise((resolve) => {
      const child = execFile(
        command[0],
        command.slice(1),
        {
          encoding: 'utf8',
          cwd: remoteSsh ? undefined : (fs.existsSync(resolvedWorkTree) ? resolvedWorkTree : undefined),
          env: { ...env, ...(runOptions.env || {}) },
          timeout: runOptions.timeout || 60000,
          maxBuffer: 32 * 1024 * 1024,
          killSignal: 'SIGKILL',
        },
        (error, stdout, stderr) => {
          if (!error) {
            resolve({ ok: true, stdout: stdout == null ? '' : String(stdout), stderr: '', status: 0, command: args[0] || null });
            return;
          }
          resolve({
            ok: false,
            command: args[0] || null,
            stdout: stdout ? String(stdout) : '',
            stderr: redactGitDiagnostic(stderr ? String(stderr) : (error && error.message) || '', scope),
            status: typeof error.code === 'number' ? error.code : null,
            killed: error.killed === true,
            code: error.code === 'ENOENT' ? 'git_executable_not_found' : 'git_command_failed',
          });
        }
      );
      // 防凭据类交互挂起：execFile 的 timeout 覆盖不了全部等待态，超时兜底强杀。
      child.on('error', () => { /* 错误已在回调里归一化 */ });
    });
  }

  // HOST-REFACTOR-F3 — 方法群外迁 ./git-adapter/*，本工厂保留执行边界与单源连接上下文。
  const groupCtx = { run, runAsync, resolvedGitDir, resolvedWorkTree, identityArgs, identity, GitAdapterError, assertSafePathspecs, GIT_ADAPTER_VERSION, assertSafeRef, parsePorcelainZ, invertUnifiedDiff, baseEnv, scope, HASH_OBJECT_TIMEOUT_MS, HASH_OBJECT_MAX_ATTEMPTS };
  const gitQueries = require('./git-adapter/gitqueries').createGitQueries(groupCtx);
  const gitMutations = require('./git-adapter/gitmutations').createGitMutations(groupCtx);
  const gitRefs = require('./git-adapter/gitrefs').createGitRefs(groupCtx);
  const gitVirtualCommits = require('./git-adapter/gitvirtualcommits').createGitVirtualCommits(groupCtx);
  const gitFileOps = require('./git-adapter/gitfileops').createGitFileOps(groupCtx);
  return {
    gitAdapterVersion: GIT_ADAPTER_VERSION,
    gitDir: resolvedGitDir,
    workTree: resolvedWorkTree,
    gitBin,

    run,

    /** 该 gitDir 是否已经是一个仓库。 */
    isRepository() {
      if (!fs.existsSync(path.join(resolvedGitDir, 'HEAD'))) return false;
      return run(['rev-parse', '--git-dir'], { allowFailure: true, readOnly: true }).ok;
    },

    /**
     * 初始化托管仓库（git 元数据与工作区分离，用户目录不出现 .git）。
     * 幂等：已存在则只补齐本地身份配置。
     */
    initManaged() {
      fs.mkdirSync(path.dirname(resolvedGitDir), { recursive: true });
      if (!fs.existsSync(path.join(resolvedGitDir, 'HEAD'))) {
        const init = run(['init', '--quiet'], { allowFailure: true });
        if (!init.ok) throw new GitAdapterError('git_init_failed', 'Managed repository init failed.', init);
      }
      // 托管仓库自带提交身份，避免机器没有 global identity 时提交失败。
      run(['config', 'user.name', identity?.name || 'Petri'], { allowFailure: true });
      run(['config', 'user.email', identity?.email || 'petri@localhost'], { allowFailure: true });
      // 托管历史不对外推送，显式关闭 gc 自动打包外的远程行为面。
      run(['config', 'core.logAllRefUpdates', 'true'], { allowFailure: true });
      return this.repositoryState();
    },
    ...gitQueries,
    ...gitMutations,
    ...gitRefs,
    ...gitVirtualCommits,
    ...gitFileOps,
  };
}

module.exports = {
  GIT_ADAPTER_VERSION,
  MINIMUM_GIT_VERSION,
  FORBIDDEN_PATHSPECS,
  GitAdapterError,
  detectGitRuntime,
  resetGitRuntimeCache,
  assertSafePathspecs,
  redactGitDiagnostic,
  parseGitVersion,
  createGitAdapter,
};
