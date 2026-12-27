/**
 * petri-server/mcp/registry.js — MCP 统一工具注册表（产线合一）
 *
 * 断点2（A1）：从 desktop-app/src/mcp-tool-registry.js 下沉到 petri-server/mcp/，
 * 斩断 petri-server/agent-tools/learning.js → desktop-app/src/mcp-tool-registry 的反向引用。
 * desktop-app/src/mcp-server.js 改 require 本文件（dev: ../../petri-server/mcp/registry）。
 *
 * 通过单一 listTools()/callTool() 接口暴露插件工具，所有执行统一进入
 * run_tool → tool_job → artifact truth 事实链。
 */

const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const logger = require('../../vendor/kernel-adapters/lib/logger.js');
// BLOCK-109-CORE-ARCH P2-4 — MCP 工具同轨执行元数据投影（消除第二套执行语义）
const { getToolMetadata } = require('../helpers/agent/tool-metadata');
// BLOCK-57 — 会话执行目标 → 插件远程直跑（设计评审 D1-D9；同步预算 ≤300s 与本地插件语义一致）
const { createRemoteJobRunner, AGENT_SCRIPT_HASH } = require('../helpers/remote-execution/remote-job-runner');
const { createTargetRegistry } = require('../helpers/remote-execution/target-registry');
require('../helpers/remote-execution/ssh-transport');
require('../helpers/remote-execution/node-agent');
require('../helpers/artifact/artifact-truth');
require('../packs/result/result-archive');
const { createExecutionContext } = require('../domain/execution-context');
const { resolveProjectRunLayout } = require('../domain/project-run-layout');
require('../domain/execution-provenance');
require('../domain/artifact-manifest');
const { validateToolArgs, McpValidationError } = require('./_validate-tool-args');

// BLOCK-360（NSO-W2-6）初始化降级汇总：账本见 ./registry-health（关键缺失=degraded，同步/可选面=warning）。
const { noteRegistryIssue, clearRegistryIssue, getRegistryHealth } = require('./registry-health').createRegistryHealth();

// Skill MCP 工具（H2/HOST-REMAINING-REFACTOR-B 抽出至 ./registry/skill-tools.js；health 记账仍用本文件实例）
const { createSkillTools } = require('./registry/skill-tools');
const { getSkillRegistry, getSkillRuntimeFactory, getSkillToolDefinitions, _skillDiscover, _skillGet, _skillExecute } = createSkillTools({ noteRegistryIssue, clearRegistryIssue });

// 路径解析（dev/pack 两种模式）
// 下沉后 petri-server 自己 require 自己，路径变简单：
//   dev: __dirname = petri-server/mcp → resolveRSserver = petri-server 根
//   pack: petri-server 在 resources/petri-server，__dirname = resources/petri-server/mcp → resolveRSserver = resources/petri-server

// BLOCK-92 Wave C-6 — 归一化簇/插件脚本管线/路径解析已拆入 registry/ 子模块
// （纯搬运；_runPluginScript 穿入 db/plans——registry 内为动态 require 的可空绑定）。
const { R_SERVER, LIBS_ROOT } = require('./registry/runtime-paths');

require(path.join(R_SERVER, 'domain/r-libs-resolver.js'));
require(path.join(R_SERVER, 'domain/capability-bundles.js'));
const pluginLoader = require(path.join(R_SERVER, 'plugin-loader.js'));
const config = require(path.join(R_SERVER, 'config.js'));
// callTool 跑完后通过 db.js 写入 tool_jobs 记录（方案 C，agent-led Task 1）
let db = null;
try {
  db = require(path.join(R_SERVER, 'db.js'));
} catch (e) {
  noteRegistryIssue('db.js（tool_jobs 记录不可用）', e);
}
// helpers/plans.js：tool_jobs 状态变化同步 plan step（agent-led Task 2）
let plans = null;
try {
  plans = require(path.join(R_SERVER, 'helpers', 'automation', 'plans.js'));
} catch (e) {
  noteRegistryIssue('plans.js（plan step 同步不可用）', e, { critical: false });
}

// 注册 R/Python 执行器（plugin-manager 同款，主进程子进程都要自己 init）
try {
  require(path.join(R_SERVER, 'boot', 'init-shared-backend')).initSharedBackend();
} catch (e) {
  noteRegistryIssue('initSharedBackend（R/Python 执行器未注册）', e);
}

// 断点1（分仓前置）：注入 config 让执行器/storage 读到真 config（不走 env fallback）。
// 桌面版 mcp-server 子进程跑本文件，不经 petri-server/server.js 的注入，必须自己注入。
// ai-usage 桌面版不写库（无用户上下文），不注入（helper no-op）。
try {
  require(path.join(LIBS_ROOT, 'libcore')).configure({
    getConfig: () => config,
  });
} catch (e) {
  noteRegistryIssue('libcore configure（执行器回落 env 配置）', e);
}

// 启动时自动加载用户已装插件（~/Documents/Petri-Local/plugins/）。
// mcp-server 子进程与 Electron 主进程不共享 globalThis，必须自己 load。
// 失败不致命（无 installed.json = 没装过插件，正常），built-in 插件仍会在下方加载。
try {
  pluginLoader.loadPluginsFromDisk();
} catch (e) {
  noteRegistryIssue('loadPluginsFromDisk（已装插件缺席）', e);
}

// 自动发现 built-in 插件（resources/built-in-plugins/），不依赖 install。
// 让外部 agent 即使没装任何插件也能看到/调用 built-in 工具（volcano-plot 等）。
// 已装版本优先（loadBuiltInPlugins 内部去重）。
// BLOCK-361（NSO-W4-1）插件源单源：built-in/installed/development 取 plugin-loader（此前自写的
// installed 解析漏掉 $PETRI_LOCAL_DATA_DIR/plugins 档）；本文件只追加领域包源。
const resolveBuiltInPluginsDir = () => pluginLoader.resolveBuiltInPluginsDir();
function computePluginSources() {
  const { builtInDir, installedDir, developmentDirs } = pluginLoader.resolveDefaultPluginSources();

  // BLOCK-84：已装领域包源并入每次刷新（pack-registry 记录制；零包=零追加）
  const packSources = [];
  try {
    const dataDir = process.env.PETRI_LOCAL_DATA_DIR;
    if (dataDir) {
      const packRegistry = require('../domain/pack-registry');
      for (const installedPack of packRegistry.readInstalledPacks(dataDir)) {
        const packPluginsDir = installedPack.enabled === false ? null : path.join(installedPack.packRoot, 'plugins');
        if (packPluginsDir && fs.existsSync(path.join(packPluginsDir, 'installed.json'))) {
          packSources.push({ type: 'installed', root: packPluginsDir });
        }
      }
    }
  } catch (e) {
    noteRegistryIssue('pack sources（领域包工具缺席）', e);
  }
  return [
    { type: 'builtin', root: builtInDir },
    { type: 'installed', root: installedDir },
    ...developmentDirs.map((root) => ({ type: 'development', root })),
    ...packSources,
  ];
}
function refreshPluginSources() {
  return pluginLoader.loadFromSourcesArray(computePluginSources());
}

try {
  refreshPluginSources();
} catch (e) {
  noteRegistryIssue('plugin source refresh', e, { critical: false });
}

// Phase 3 (project-result-sandbox): MCP/Agent 工具物理目录收敛。
//
// 不再把 mcp-tool-jobs 作为项目任务默认根：
//   - 有 projectId → 走 resolveProjectRunLayout，落项目沙盒 <workspace>/results/jobs/<toolJobId>
//   - 无 projectId → 落共享全局 tool-jobs/<toolJobId>（与 R/Python HTTP executor 同根、同 tool_job.id 身份）
// 物理目录主键统一使用正式 tool_job.id（tj_xxx），不再用 mcp_xxx。
// 历史 mcp-tool-jobs 结果不自动搬迁，按 result_json 中的绝对路径回读
// （tools-executor.js 的 isManagedResultDir 已识别 mcp-tool-jobs 根）。
const GLOBAL_JOBS_DIR = path.join(
  config.localResultsDir || path.join(os.homedir(), 'Documents', 'Petri-Local', 'results'),
  'tool-jobs'
);

const { createPathUtils } = require('./registry/path-utils');
const pathUtils = createPathUtils({ config, createExecutionContext });
const _canonicalizePath = pathUtils.canonicalizePath;
const _createMcpExecutionContext = pathUtils.createMcpExecutionContext;

/**
 * IDE MCP 工具分发（Phase 1：文件 + 终端）。
 * 加载失败时降级到 unknown_tool 形式。
 */
async function _callIdeTool(name, args) {
  try {
    const { callIdeTool } = require('./ide-tools');
    const result = await callIdeTool(name, args || {});
    // 把内部 { ok, ... } 输出转换为 MCP 标准 { content, isError }
    const text = JSON.stringify(result);
    return {
      content: [{ type: 'text', text }],
      isError: result && result.ok === false,
    };
  } catch (e) {
    return {
      content: [{ type: 'text', text: `ide_tool_error: ${e.message}` }],
      isError: true,
    };
  }
}

/**
 * MCP Resources（Phase 1.5）— IDE 资源入口。
 * - listIdeMcpResources(): 给 MCP resources/list 用
 * - readIdeMcpResource(uri): 给 MCP resources/read 用
 */
function listIdeMcpResources() {
  try {
    const { listIdeResources } = require('./ide-tools');
    return listIdeResources();
  } catch (e) {
    logger.warn('[mcp-registry] IDE resources list failed:', e.message);
    return [];
  }
}

function readIdeMcpResource(uri) {
  try {
    const { readIdeResource } = require('./ide-tools');
    return readIdeResource(uri);
  } catch (e) {
    return { ok: false, error: `ide_resource_error: ${e.message}` };
  }
}

/**
 * Phase 3: 解析 MCP/Agent 工具的物理运行目录，物理主键统一使用 tool_job.id。
 *   - 有 projectId + toolJobId → resolveProjectRunLayout（项目沙盒，客户端只提交 projectId）
 *   - 否则 → 全局 tool-jobs/<toolJobId>（与 R/Python HTTP executor 同根、同身份）
 * db 不可用（无 toolJobId）时回退临时 mcp_ 身份，仅保证不崩。
 * 有 projectId 但解析失败会 throw（不存在/归档/无权限/不可写），调用方硬失败、不静默写全局。
 */
function _resolveMcpJobLayout({ toolJobId, projectId, userId }) {
  if (projectId && toolJobId) {
    const layout = resolveProjectRunLayout({
      projectId,
      toolJobId,
      db,
      userId,
      skipPermissionCheck: false,
      ensureDirs: true,
    });
    return { jobDir: layout.jobRoot, outputDir: layout.outputDir };
  }
  const dirKey = toolJobId || 'mcp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
  const jobDir = path.join(GLOBAL_JOBS_DIR, dirKey);
  const outputDir = path.join(jobDir, 'output');
  config.mkdirSandbox(jobDir);
  config.mkdirSandbox(outputDir);
  return { jobDir, outputDir };
}

/**
 * 返回插件工具的 MCP tools/list 格式。
 * 单细胞步骤（旧 web task 引擎）已移除，不再对外暴露。
 */
async function listTools() {
  try {
    refreshPluginSources();
    clearRegistryIssue('refresh_plugin_sources');
  } catch (e) {
    // BLOCK-377（S2 §8.10）——初始化失败汇入 degraded 账本（不得对外宣称完整可用）
    noteRegistryIssue('refresh_plugin_sources', `refresh plugins before listTools failed: ${e.message}`);
    logger.warn('[mcp-registry] refresh plugins before listTools failed:', e.message);
  }

  // 合并插件工具、Skill 工具与 IDE MCP 工具
  // P2-4：每个工具条目投影 executionMetadata（已知名取注册表，动态插件取保守缺省
  // 串行非只读需审批）——MCP 工具与内置工具走同一元数据形状，调度分组直接可用。
  const pluginTools = pluginLoader.listToolsForMCP();
  const skillTools = getSkillToolDefinitions();
  const ideTools = getIdeToolDefinitionsSafe();
  // BLOCK-360 — 懒加载技能组件列表前探针一次，关键缺失时逐工具携带 health（不宣称完整可用）。
  // BLOCK-361（F-08）双形状取名 {function.name}/{name}，未知名取保守缺省元数据。
  getSkillRegistry();
  getSkillRuntimeFactory();
  const health = getRegistryHealth();
  const healthMeta = health.degraded ? { health: { degraded: true, reasons: health.reasons } } : null;
  const withMetadata = (t) => {
    const name = (t && t.function && t.function.name) || (t && t.name);
    if (typeof name !== 'string') return t;
    return { ...t, executionMetadata: { ...getToolMetadata(name), ...(healthMeta || {}) } };
  };
  return [...skillTools, ...ideTools, ...pluginTools].map(withMetadata);
}

// IDE 工具加载封装：失败时降级为空数组（不阻塞 listTools）
let _ideTools = null;
function getIdeToolDefinitionsSafe() {
  if (_ideTools !== null) return _ideTools;
  try {
    const { getIdeToolDefinitions } = require('./ide-tools');
    _ideTools = getIdeToolDefinitions();
  } catch (e) {
    logger.warn('[mcp-registry] IDE tools load failed:', e.message);
    _ideTools = [];
  }
  return _ideTools;
}


const {
  _inferArtifactType,
  _normalizeArtifact,
  _normalizeArtifacts,
  _resolveStagedInputPath,
} = require('./registry/artifact-normalize');
const { _runPluginScript } = require('./registry/run-plugin-script');


/**
 * 执行插件 R 脚本（local 模式）。
 * 复刻 petri-server/helpers/tools-executor.js:384-407 的执行约定：
 *   - R 工具脚本约定 commandArgs(trailingOnly=TRUE)[1] = job_dir
 *   - 不用 buildSpawnCommand（那是 figcode 的 --args params.json 约定）
 *   - 调用方写 jobDir/params.json，脚本 setwd(jobDir) 后 fromJSON 读
 *   - 插件包注入 R_LIBS_USER（pluginDir/packages/r 优先）
 *   - 结果读 jobDir/manifest.json（脚本写）+ 列 jobDir 下输出文件
 */

// _runPluginScript 已外迁 ./registry/run-plugin-script.js（db/plans/resolveJobLayout 穿参）。

async function runPluginToolRemote({ sessionExecutionTargetId, jobDir, plugin, language, toolJobId, budgetMs, resolve, plans, outputDir }) {
  const failWith = (message) => ({ err: Object.assign(new Error(message), { code: 1 }), stdout: '', stderr: message });

  try {
    const dbModule = require('../db');
    const runner = createRemoteJobRunner();
    const registry = createTargetRegistry({ db: dbModule.getAsyncDatabase(), ensureAgent: (dep) => runner.ensureAgent({ alias: dep.alias }) });
    const target = await registry.getById({ id: sessionExecutionTargetId });
    if (!target) return failWith('执行目标不存在或已被移除');

    // BLOCK-76 P3/P5 — 作业归属 SSH 项目 → 直跑内核（产物留服务器 results/jobs/），
    // 终态由 runPluginToolSshDirect 直构 ssh 语义 summary 并持久化（directSummary 标记）。
    let sshProjectRow = null;
    try {
      sshProjectRow = dbModule.getAsyncDatabase()
        .prepare('SELECT p.id, p.workspace_kind, p.ssh_host, p.remote_path FROM projects p JOIN tool_jobs t ON t.project_id = p.id WHERE t.id = ?')
        .get(toolJobId) || null;
    } catch { /* project_id 为 null 时走退役分支 */ }
    if (sshProjectRow && sshProjectRow.workspace_kind === 'ssh' && sshProjectRow.ssh_host) {
      return await runPluginToolSshDirect({ sshProjectRow, jobDir, plugin, language, toolJobId, budgetMs, target, registry, runner, resolve, plans, outputDir });
    }

    // BLOCK-76 P5 — 非 SSH 项目的显式远程执行目标已随 BLOCK-57 作业机制退役：
    // 作业上传/产物拉回通道不复存在，远程算力统一走 SSH 项目（D7 自动钉定）。
    // BLOCK-96 F6 — 该分支只保留诚实失败守卫（历史远程目标行绝不落本地执行），
    // 冗余的 prepare().run 真值检查已清。
    try {
      dbModule.getAsyncDatabase().prepare('UPDATE tool_jobs SET status=?, error=? WHERE id=?')
        .run('failed', '远程执行目标已退役（BLOCK-76）：远程算力请创建 SSH 项目', toolJobId);
    } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
    return failWith('远程执行目标已退役（BLOCK-76）：远程算力请创建 SSH 项目（执行面自动钉定节点）');
  } catch (error) {
    return failWith(`远程执行异常：${error.message}`);
  }
}

async function runPluginToolSshDirect({ sshProjectRow, jobDir, plugin, language, toolJobId, budgetMs, target, registry, runner: legacyRunner }) {
  const failWith = (message) => ({ err: Object.assign(new Error(message), { code: 1 }), stdout: '', stderr: message });
  const { createSshDirectRunner } = require('../helpers/remote-execution/ssh-direct-runner');
  try {
    require('../db');
    const runner = createSshDirectRunner({ project: sshProjectRow });
    // 运行时解析：复用 target registry 探测（与主链同源）
    const probe = await registry.probe({ id: target.id });
    if (!probe.ok) return failWith(`执行目标探测失败（${probe.error}）：${probe.detail || ''}`);
    const runtime = legacyRunner.resolveRuntime(probe.info, language);
    if (!runtime.ready) return failWith(`${runtime.reason}（目标 ${target.alias}）`);

    const jobId = 'rjob_' + String(toolJobId || ('t' + Date.now())).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 40) + '_' + String(Date.now()).slice(-6);
    const staged = await runner.stage({ jobId, localJobDir: jobDir });
    if (!staged.ok) return failWith(`SSH 直跑编排面上传失败：${(staged.error && staged.error.detail) || ''}`);
    const started = await runner.start({ jobId, lang: language, runtimeBin: runtime.runtimeBin });
    if (!started.ok) return failWith(`SSH 直跑启动失败：${(started.error && started.error.detail) || ''}`);

    const deadline = Date.now() + budgetMs;
    let exit = null;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2000));
      exit = await runner.poll({ jobId, pid: started.pid });
      if (exit.kind === 'terminal') break;
    }
    if (!exit || exit.kind !== 'terminal') {
      await runner.cancel({ pid: started.pid }).catch(() => {});
      return failWith(`远程执行超出同步预算（${Math.round(budgetMs / 1000)}s）；已请求取消节点侧进程。长任务请拆分或使用异步路径（候选）。`);
    }
    const code = Number.isFinite(exit.code) ? exit.code : 1;

    let fullLog = '';
    try {
      fullLog = (await runner.pullLog({ jobId, offset: 0 })).chunk.toString('utf8');
    } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }

    const executionTarget = {
      kind: 'ssh-native',
      targetId: target.id,
      alias: target.alias,
      hostname: (probe.info && probe.info.hostname) || null,
      nodeOs: (probe.info && probe.info.os) || null,
      runtime: { name: language, version: runtime.version, command: runtime.runtimeBin },
      remoteJobDir: `results/jobs/${jobId}`,
      argmode: 'jobdir',
      agentVersion: AGENT_SCRIPT_HASH,
      transport: 'gateway-ssh-direct',
      environment: null,
    };
    if (language === 'r') {
      // BLOCK-76 P3 — provenance 环境留痕平移：服务器 R 包清单（gateway exec 采集）
      try {
        const gwResolved = require('../helpers/tools/workspace-gateway').resolveWorkspaceBackend(sshProjectRow);
        if (gwResolved.backend) {
          const envRes = await gwResolved.backend.exec('Rscript -e "writeLines(rownames(installed.packages()))"', gwResolved.root, 90);
          if (envRes.code === 0 && envRes.stdout.trim()) {
                        const packagesText = envRes.stdout.trim();
            executionTarget.environment = {
              packagesCount: packagesText.split('\n').filter(Boolean).length,
              packagesSha256: crypto.createHash('sha256').update(packagesText).digest('hex'),
              packagesText,
            };
          }
        }
      } catch (e) {
        logger.warn('[mcp-registry] ssh-direct renv capture failed:', e.message);
      }
    }
    const scriptErr = code !== 0
      ? Object.assign(new Error(`remote script exited ${code}`), { code })
      : null;

    // BLOCK-76 P3 — 直跑终态 summary：result_json 直记 ssh 语义，聊天卡经
    // /api/tools/file（Gateway 读面）取服务器产物，不再拉回本地（过渡拉回已拆除）。
    const outputs = await runner.listOutputs({ jobId }).catch(() => ({ ok: false, outputs: [] }));
    let manifest = null;
    try {
      const gwRead = require('../helpers/tools/workspace-gateway').resolveWorkspaceBackend(sshProjectRow).backend;
      const mb = await gwRead.read(`results/jobs/${jobId}/output/manifest.json`);
      manifest = JSON.parse(mb.toString('utf8'));
    } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
    const directSummary = {
      workspaceKind: 'ssh',
      ssh: { alias: target.alias, path: sshProjectRow.remote_path },
      outputPath: `results/jobs/${jobId}/output`,
      transport: 'gateway-ssh-direct',
      tool: { id: plugin.id, version: plugin.version || null, language: language || null },
      manifest: manifest || undefined,
      files: (outputs.ok ? outputs.outputs : []).map((f) => ({
        name: f.name,
        filename: f.name,
        type: f.name.endsWith('.png') ? 'plot' : f.name.endsWith('.csv') ? 'table' : 'file',
        url: `/api/tools/file/${encodeURIComponent(toolJobId)}/${encodeURIComponent(f.name)}`,
        size: f.size,
      })),
      stdout: String(fullLog || '').slice(-2000),
      executionTarget,
    };
    return {
      err: scriptErr,
      stdout: fullLog,
      stderr: '',
      executionTarget,
      directSummary,
    };
  } catch (error) {
    return failWith(`SSH 直跑异常：${error.message}`);
  }
}


/**
 * 执行已注册插件工具。
 * @returns {Promise<{content: Array, isError: boolean}>}
 */
const { resolveResultStudioScriptOverride: resolveResultStudioScriptOverrideCore } = require('./registry/result-studio-override');
function resolveResultStudioScriptOverride(args = {}) {
  return resolveResultStudioScriptOverrideCore({ ...args, dbModule: args.dbModule === undefined ? db : args.dbModule });
}

async function callTool(name, args, opts = {}) {
  try {
    refreshPluginSources();
    clearRegistryIssue('refresh_plugin_sources');
  } catch (e) {
    noteRegistryIssue('refresh_plugin_sources', `refresh plugins before callTool failed: ${e.message}`);
    logger.warn('[mcp-registry] refresh plugins before callTool failed:', e.message);
  }
  // opts.userId：归属用户（agent 在登录态下跑，写进 tool_jobs.user_id，
  // 这样用户能在 history 看到，客户端能按 jobId 加载结果）。
  // 兜底 'agent'（无用户上下文，如 MCP 直连场景）。
  const userId = (opts && opts.userId) || 'agent';
  const projectId = (opts && opts.projectId) || null;
  const toolJobId = (opts && opts.toolJobId) || null;

  // Skill 工具路由
  if (name === 'skill_discover') {
    return _skillDiscover(args);
  }
  if (name === 'skill_get') {
    return _skillGet(args);
  }
  if (name === 'skill_execute') {
    return _skillExecute(args);
  }

  // IDE MCP 工具路由（P0：文件 + 终端）
  if (name && name.startsWith('ide_')) {
    return _callIdeTool(name, args);
  }

  // 插件分支
  const plugin = pluginLoader.getPlugin(name);
  if (plugin) {
    // PL-001: callTool 入口在 _runPluginScript 之前对 args 跑 inputSchema 校验
    // 极简 validator (无 ajv) 覆盖 required / type / minimum / maximum / enum
    // 错误统一为 McpValidationError，返回 MCP 标准 isError 响应
    try {
      const inputSchema = pluginLoader.getInputSchema(name);
      const validation = validateToolArgs(name, inputSchema, args);
      if (!validation.ok) {
        return {
          content: [
            {
              type: 'text',
              text: `mcp_input_validation_failed: ${validation.errors
                .map((e) => `${e.path || '<root>'}: ${e.message}`)
                .join('; ')}`,
            },
          ],
          isError: true,
        };
      }
    } catch (validatorError) {
      if (validatorError instanceof McpValidationError) {
        return {
          content: [{ type: 'text', text: validatorError.message }],
          isError: true,
        };
      }
      // 校验器自身异常 → fail-closed：拒绝调用并记录
      logger.error('[mcp-registry] input validator crashed: ' + (validatorError && (validatorError.stack || validatorError.message || validatorError)));
      return {
        content: [
          {
            type: 'text',
            text: `mcp_input_validator_crashed: ${validatorError.message || 'unknown'}`,
          },
        ],
        isError: true,
      };
    }

    let scriptPath = pluginLoader.getScriptForTool(name);
    if (opts && opts.resultStudioMaterializedScript) {
      try {
        scriptPath = resolveResultStudioScriptOverride({
          override: opts.resultStudioMaterializedScript,
          plugin,
          projectId,
        });
      } catch (error) {
        return {
          content: [{ type: 'text', text: `result_studio_script_rejected: ${error.message}` }],
          isError: true,
        };
      }
    }
    if (!scriptPath || !fs.existsSync(scriptPath)) {
      return {
        content: [{ type: 'text', text: `插件 ${name} 脚本未找到: ${scriptPath}` }],
        isError: true,
      };
    }
    return _runPluginScript(
      db,
      plans,
      plugin,
      scriptPath,
      args,
      userId,
      projectId,
      toolJobId,
      opts && opts.resultStudioInputLineage ? opts.resultStudioInputLineage : null,
      opts && typeof opts.conversationId === 'string' && opts.conversationId.trim()
        ? opts.conversationId.trim()
        : null,
      {
        resolveJobLayout: _resolveMcpJobLayout,
        createMcpExecutionContext: _createMcpExecutionContext,
        runPluginToolRemote,
      }
    );
  }

  // Scientific analysis is exposed only through installed plugin tools so all
  // execution follows run_tool → tool_job → artifact truth.

  return {
    content: [{ type: 'text', text: `unknown_tool: ${name}` }],
    isError: true,
  };
}

module.exports = {
  listTools,
  callTool,
  getRegistryHealth,
  listIdeMcpResources,
  readIdeMcpResource,
  _test: {
    canonicalizePath: _canonicalizePath,
    createMcpExecutionContext: _createMcpExecutionContext,
    normalizeArtifacts: _normalizeArtifacts,
    resolveBuiltInPluginsDir,
    computePluginSources,
    resolveStagedInputPath: _resolveStagedInputPath,
    resolveMcpJobLayout: _resolveMcpJobLayout,
    resolveResultStudioScriptOverride,
    GLOBAL_JOBS_DIR,
  },
};

