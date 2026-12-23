'use strict';

/**
 * Project-scoped foundation tools for the Agent Harness.
 *
 * These tools operate on the existing project workspace. They do not create a
 * second analysis executor, job table, or artifact truth system.
 */

const fsp = require('fs/promises');
const fs = require('fs'); // BLOCK-105 P2 — listResidentTasksLocal 用同步 fs API，原文件漏引即 ReferenceError（ESLint 首跑抓真）
const path = require('path');
const logger = require('../logger');
const { assertProjectG0Compatible } = require('../governance/g0-baseline');
const { SENSITIVE_SEGMENTS } = require('./workspace-tools/constants');

// BLOCK-92 Wave C-5 — 顶层 helpers 外迁 ./workspace-tools/internals.js（纯搬运）；
// createWorkspaceTools 工厂闭包保留本文件（同 tools-executor 先例）。
const {
  authorizeProject,
  errorResult,
  resolveWorkspaceTarget,
  commandVerdict,
  isContained,
  sha256,
} = require('../helpers/agent/workspace-tools-internals');

// HOST-REFACTOR-F3 — 内聚子逻辑外迁 ./workspace-tools/*，本文件只保留工厂组装与闭包边界。
const { createFileTools } = require('./workspace-tools/file-tools');
const { buildChangeSummary, buildChangeDiff } = require('./workspace-tools/change-diff');
const { createCommandHelpers } = require('./workspace-tools/command-helpers');
const { createCommandTools } = require('./workspace-tools/command-tools');
const { createProcessTools } = require('./workspace-tools/process-tools');

function createWorkspaceTools(options = {}) {
  const dbProvider = options.dbProvider || (() => require('../db'));
  const targetLocks = new Map();

  async function withTargetLock(target, callback) {
    const previous = targetLocks.get(target) || Promise.resolve();
    let release;
    const current = new Promise((resolve) => {
      release = resolve;
    });
    targetLocks.set(target, current);
    await previous.catch(() => {});
    try {
      return await callback();
    } finally {
      release();
      if (targetLocks.get(target) === current) targetLocks.delete(target);
    }
  }

  async function getWorkspace(ctx, options = {}) {
    const projectId = String((ctx && ctx.projectId) || '').trim();
    if (!projectId) {
      throw Object.assign(new Error('基础文件工具只能在有效项目中使用'), { code: 'project_required' });
    }
    const db = dbProvider();
    const createRoot = options.createRoot !== false;
    let project = !createRoot && typeof db.getDatabase === 'function'
      ? db.getDatabase().prepare('SELECT * FROM projects WHERE id = ?').get(projectId) || null
      : db.getProject(projectId);
    if (!project) {
      throw Object.assign(new Error('项目不存在'), { code: 'project_not_found' });
    }
    authorizeProject(project, ctx && ctx.userId, db);
    if (options.requireCompatible === true) {
      if (!project.g0_baseline && typeof db.getDatabase === 'function') {
        try {
          const baseline = db.getDatabase()
            .prepare('SELECT * FROM project_g0_baselines WHERE project_id = ?')
            .get(projectId);
          if (baseline) project = { ...project, g0_baseline: baseline };
        } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
      }
      assertProjectG0Compatible(project);
    }
    if (!project.workspace_path || !path.isAbsolute(project.workspace_path)) {
      throw Object.assign(new Error('项目工作区路径未配置或不是绝对路径'), { code: 'workspace_unavailable' });
    }
    if (createRoot) {
      await fsp.mkdir(project.workspace_path, { recursive: true });
    }
    let root;
    try {
      root = await fsp.realpath(project.workspace_path);
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        throw Object.assign(new Error('项目工作区尚不存在，无法执行只读预演'), {
          code: 'workspace_unavailable',
        });
      }
      throw error;
    }
    return { project, root };
  }

  async function withWorkspace(ctx, callback, options = {}) {
    try {
      const workspace = await getWorkspace(ctx, options);
      return await callback(workspace);
    } catch (error) {
      // BLOCK-171 CP-1 — 协作取消信号原样上抛（executeToolCall 归类 tool_cancelled，
      // 不得被 workspace_error 吞掉伪装成域错误）
      if (error && (error.name === 'AbortError' || /tool_cancel_requested/.test(String(error.message || '')))) throw error;
      return errorResult(error.code || 'workspace_error', error.message || String(error));
    }
  }

  const platform = process.platform;
  const commandHelpers = createCommandHelpers({ platform });
  const fileTools = createFileTools({ withWorkspace, withTargetLock });
  const commandTools = createCommandTools({
    withWorkspace,
    platform,
    shellInvocation: commandHelpers.shellInvocation,
    attachCommandNotFoundHint: commandHelpers.attachCommandNotFoundHint,
    attachShellSemanticsHint: commandHelpers.attachShellSemanticsHint,
    applyOutputTokenBudget: commandHelpers.applyOutputTokenBudget,
  });
  const processTools = createProcessTools({
    withWorkspace,
    platform,
    shellInvocation: commandHelpers.shellInvocation,
  });

  const {
    listDirectory,
    findFiles,
    searchText,
    readFile,
    writeFile,
    replaceText,
  } = fileTools;
  const { executeCommand } = commandTools;
  const { execBackground, execBackgroundInner, processStatus, processStop } = processTools;

  async function preflightTool(name, args = {}, ctx = {}) {
    // BLOCK-67：ssh 项目 preflight 走远程语义（本地 withWorkspace 会因
    // workspace_path=NULL 直接拒绝，路由 wrapper 根本得不到执行机会）。
    if (await projectIsSsh(ctx)) {
      return sshSurface.preflight(name, args, ctx);
    }
    return withWorkspace(ctx, async ({ root }) => {
      if (name === 'resident_task_create') {
        // BLOCK-77 P1 — 驻留任务创建：长驻后台进程，需完全访问模式（R5）
        if (ctx.accessMode !== 'full') {
          return errorResult(
            ctx.accessMode === 'workspace-write' ? 'access_mode_workspace_write' : 'access_mode_read_only',
            ctx.accessMode === 'workspace-write'
              ? '项目写模式仅允许前台命令执行；驻留任务需要完全访问模式'
              : '聊天当前处于只读模式，禁止执行命令'
          );
        }
        const rcommand = String(args.command || '').trim();
        const rverdict = commandVerdict(rcommand);
        if (!rverdict.ok) return errorResult('command_blocked', rverdict.reason);
        if (!String(args.intent || '').trim()) return errorResult('invalid_arguments', 'intent 不能为空（意图卡核心字段）');
      }
      if (name === 'workspace_exec' || name === 'workspace_exec_background') {
        // BLOCK-56 P2 — workspace-write 中间档：前台命令放行（黑名单维持 + cwd
        // 限定项目根，下方既有校验不变）；后台进程面维持 full 专属。
        const execAllowed = ctx.accessMode === 'full'
          || (ctx.accessMode === 'workspace-write' && name === 'workspace_exec');
        if (!execAllowed) {
          return errorResult(
            ctx.accessMode === 'workspace-write' ? 'access_mode_workspace_write' : 'access_mode_read_only',
            ctx.accessMode === 'workspace-write'
              ? '项目写模式仅允许前台命令执行；后台进程需要完全访问模式'
              : '聊天当前处于只读模式，禁止执行命令'
          );
        }
        const command = String(args.command || '').trim();
        const verdict = commandVerdict(command);
        if (!verdict.ok) return errorResult('command_blocked', verdict.reason);
        // BLOCK-33 P2 — cwd 提前校验（fail-early），执行时 handler 内还会再解析一次
        if (args.cwd != null && String(args.cwd).trim() !== '' && String(args.cwd).trim() !== '.') {
          const resolvedCwd = await resolveWorkspaceTarget(root, String(args.cwd).trim(), {
            createRoot: false,
          });
          const cwdStat = await fsp.stat(resolvedCwd.target).catch(() => null);
          if (!cwdStat || !cwdStat.isDirectory()) {
            return errorResult('invalid_arguments', `cwd 不是工作区内已存在的目录: ${resolvedCwd.relativePath}`);
          }
        }
        return {
          ok: true,
          commandRisk: 'full_access',
        };
      }

      if (name === 'process_status' || name === 'process_stop') {
        // BLOCK-33 P4 — 只操作本工具启动的进程，无文件路径参数
        return { ok: true, commandRisk: 'process_control' };
      }

      const resolved = await resolveWorkspaceTarget(root, args.path || '.', {
        createRoot: args.dryRun !== true,
      });
      let exists = true;
      try {
        await fsp.lstat(resolved.target);
      } catch (error) {
        if (!error || error.code !== 'ENOENT') throw error;
        exists = false;
      }
      return {
        ok: true,
        exists,
        relativePath: resolved.relativePath,
      };
    }, {
      createRoot: args.dryRun !== true,
      requireCompatible: ['workspace_write', 'workspace_replace', 'workspace_exec', 'workspace_exec_background'].includes(name),
    });
  }

  // ── BLOCK-67 P2：SSH 远程面路由 ──
  // 项目 workspace_kind === 'ssh' 时，8 工具 + 后台进程三件套路由到 ssh surface；
  // local 项目原路径零改动（零回归红线）。项目形态取自 DB（创建时定死，D7）。
  const { createSshWorkspaceSurface } = require('./workspace-ssh-surface');
  const sshSurface = createSshWorkspaceSurface({
    getProject: (projectId) => dbProvider().getProject(projectId),
    authorizeProject,
    assertProjectG0Compatible,
    commandVerdict,
    sensitiveSegments: SENSITIVE_SEGMENTS,
    dbProvider,
  });

  async function projectIsSsh(ctx) {
    const projectId = String((ctx && ctx.projectId) || '').trim();
    if (!projectId) return false;
    try {
      const d = dbProvider();
      const row = typeof d.getDatabase === 'function'
        ? d.getDatabase().prepare('SELECT workspace_kind FROM projects WHERE id = ?').get(projectId)
        : d.getProject(projectId);
      if (process.env.PETRI_BLOCK67_DEBUG) {
        logger.warn('[block67] projectIsSsh', { projectId, row });
      }
      return row ? row.workspace_kind === 'ssh' : false;
    } catch (e) {
      if (process.env.PETRI_BLOCK67_DEBUG) logger.warn('[block67] projectIsSsh error', { error: e.message });
      return false;
    }
  }

  function routeByWorkspaceKind(sshHandler) {
    return async (args, ctx, handlerOptions) => {
      if (await projectIsSsh(ctx)) {
        return sshHandler(args, ctx, handlerOptions, {
          buildChange: (rel, before, after) => ({
            summary: buildChangeSummary(rel, before, after),
            diff: buildChangeDiff(before, after),
          }),
        });
      }
      return null; // null = 走本地实现（由包装层处理）
    };
  }

  function routed(localImpl, sshHandlerName) {
    const router = routeByWorkspaceKind(sshSurface[sshHandlerName]);
    return async (args, ctx, handlerOptions) => {
      const sshResult = await router(args, ctx, handlerOptions);
      if (sshResult !== null) return sshResult;
      return localImpl(args, ctx, handlerOptions);
    };
  }

  // ── BLOCK-77 P1 — 驻留任务本地实现（意图卡 .petri/resident/<taskId>.json）──
  // ssh 走 surface.createResidentTask（exec_bg + gateway 写卡）；本地复用 execBackground
  //（注册表/日志语义不变）+ fs 落卡。卡片只描述「意图与归属」，执行真相在进程表。

  async function listResidentTasksLocal(_args = {}, ctx = {}) {
    return withWorkspace(ctx, async ({ root }) => {
      const dir = path.join(root, '.petri', 'resident');
      let files = [];
      try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { files = []; }
      const tasks = [];
      for (const f of files) {
        try { tasks.push(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); } catch { /* 单卡损坏跳过 */ }
      }
      tasks.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      return { ok: true, count: tasks.length, tasks };
    });
  }

  async function readResidentTaskLocal(args = {}, ctx = {}) {
    return withWorkspace(ctx, async ({ root }) => {
      const clean = String(args.taskId || '').replace(/[^A-Za-z0-9._-]/g, '');
      if (!clean || !clean.includes('res_')) return errorResult('invalid_arguments', 'taskId 非法');
      try {
        return { ok: true, card: JSON.parse(fs.readFileSync(path.join(root, '.petri', 'resident', clean + '.json'), 'utf8')) };
      } catch {
        return errorResult('resident_task_not_found', '驻留任务不存在: ' + clean);
      }
    });
  }

  async function createResidentTaskLocal(args = {}, ctx = {}, handlerOptions = {}) {
    if (ctx.accessMode !== 'full') {
      return errorResult('access_mode_read_only', '聊天当前处于只读模式，禁止启动后台进程');
    }
    const { consumeExecutionAdmission } = require('../domain/execution-admission');
    const admission = consumeExecutionAdmission(handlerOptions);
    if (!admission.ok) {
      return errorResult(
        'execution_admission_denied',
        `执行准入拒绝：${admission.reason}（PETRI_EXEC_ADMISSION=0 可回退 observe）`,
        { executionAdmission: { mode: admission.mode, reason: admission.reason } }
      );
    }
    return withWorkspace(ctx, async ({ root }) => {
      const taskId = 'res_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const dir = path.join(root, '.petri', 'resident');
      fs.mkdirSync(dir, { recursive: true });
      // 命令包 .exit 标记（绝对路径正斜杠；回访循环读退出码），日志仍走后台日志目录
      const exitFile = path.join(dir, taskId + '.exit').replace(/\\/g, '/');
      const wrapped = '( ' + String(args.command || '') + ' ) ; echo $? > "' + exitFile + '"';
      // 准入已在入口消耗一次，直接走 execBackgroundInner 避免二次消耗触发重放拒绝。
      const bg = await execBackgroundInner({ ...args, command: wrapped }, ctx, handlerOptions);
      if (!bg || bg.ok !== true) {
        if (bg && typeof bg === 'object') bg.executionAdmission = { mode: admission.mode, reason: admission.reason };
        return bg;
      }
      const card = {
        taskId,
        intent: String(args.intent || ''),
        successCriteria: String(args.successCriteria || ''),
        failureHandling: String(args.failureHandling || 'notify-only'),
        command: String(args.command || ''),
        backingProcess: { processId: bg.processId || bg.id, pid: bg.pid, logPath: bg.logFile || bg.logPath, host: 'local' },
        projectRoot: root,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: 'running',
        lastCheckAt: null,
        lastCheckNote: null,
      };
      fs.writeFileSync(path.join(dir, taskId + '.json'), JSON.stringify(card, null, 2), 'utf8');
      return { ok: true, taskId, pid: bg.pid, logPath: bg.logFile || bg.logPath, cardPath: '.petri/resident/' + taskId + '.json', card, executionAdmission: { mode: admission.mode, reason: admission.reason } };
    });
  }

  return {
    listDirectory: routed(listDirectory, 'listDirectory'),
    findFiles: routed(findFiles, 'findFiles'),
    searchText: routed(searchText, 'searchText'),
    readFile: routed(readFile, 'readFile'),
    writeFile: routed(writeFile, 'writeFile'),
    replaceText: routed(replaceText, 'replaceText'),
    executeCommand: routed(executeCommand, 'executeCommand'),
    execBackground: routed(execBackground, 'execBackground'),
    processStatus: routed(processStatus, 'processStatus'),
    // BLOCK-78 P2-④：REST 读面（浮窗/摘要卡）——ssh → surface.processList
    // （注册表懒探针语义），local → processStatus 无 id 即会话清单（原语义）。
    processList: routed(processStatus, 'processList'),
    processStop: routed(processStop, 'processStop'),
    createResidentTask: routed(createResidentTaskLocal, 'createResidentTask'),
    listResidentTasks: routed(listResidentTasksLocal, 'listResidentTasks'),
    readResidentTask: routed(readResidentTaskLocal, 'readResidentTask'),
    // BLOCK-124（C-13）— codegraph 只读工具复用根解析双闸（projectId→workspace_path→realpath）
    withWorkspace,
    preflightTool,
    commandVerdict,
  };
}

const defaultTools = createWorkspaceTools();

module.exports = {
  createWorkspaceTools,
  tool_workspace_list: defaultTools.listDirectory,
  tool_workspace_find: defaultTools.findFiles,
  tool_workspace_search: defaultTools.searchText,
  tool_workspace_read: defaultTools.readFile,
  tool_workspace_write: defaultTools.writeFile,
  tool_workspace_replace: defaultTools.replaceText,
  tool_workspace_exec: defaultTools.executeCommand,
  tool_workspace_exec_background: defaultTools.execBackground,
  tool_process_status: defaultTools.processStatus,
  tool_process_list: defaultTools.processList,
  tool_process_stop: defaultTools.processStop,
  tool_resident_task_create: defaultTools.createResidentTask,
  tool_resident_task_list: defaultTools.listResidentTasks,
  tool_resident_task_read: defaultTools.readResidentTask,
  preflightWorkspaceTool: defaultTools.preflightTool,
  _internal: {
    commandVerdict: defaultTools.commandVerdict,
    globToRegExp: (pattern) => {
      const source = String(pattern || '*')
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*\*/g, '\u0000')
        .replace(/\*/g, '[^/]*')
        .replace(/\?/g, '[^/]')
        .replace(String.fromCharCode(0), '.*');
      return new RegExp(`^${source}$`, 'i');
    },
    isContained,
    sha256,
  },
};
