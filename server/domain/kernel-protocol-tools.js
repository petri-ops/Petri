'use strict';

/**
 * protocol server 与 petri-server 宿主对齐的 tool_call 目录单源（含 capability/风险信息）。
 *
 * 本轮范围：echo + 只读 workspace_list/find/search/read + 经本地审批的 workspace_write / workspace_replace（TOOL-1）
 * + 经显式人工审批的 workspace_exec / workspace_exec_background / process_status / process_stop（TOOL-2，R3/destructive）。
 * resident_*（驻留任务）仍不在目录（云端 tool_not_found 拒绝，宿主无回调）。
 */

const WORKSPACE_READ_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    path: { type: 'string', description: '相对项目根目录的文件路径' },
    startLine: { type: 'integer', description: '起始行，从 1 开始，默认 1' },
    maxLines: { type: 'integer', description: '最多读取行数，默认 240，最大 1000' },
  },
  required: ['path'],
});

const WORKSPACE_WRITE_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    path: { type: 'string', description: '相对项目根目录的文件路径' },
    content: { type: 'string', description: '完整文本内容，最大 1 MiB' },
    overwrite: { type: 'boolean', description: '目标存在时必须显式为 true' },
    expectedSha256: { type: 'string', description: '覆写已有文件时必填：写入前文件 sha256' },
    dryRun: { type: 'boolean', description: '为 true 时只校验并返回变更摘要，不修改文件' },
  },
  required: ['path', 'content'],
});

const WORKSPACE_REPLACE_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    path: { type: 'string', description: '相对项目根目录的文件路径' },
    oldText: { type: 'string', description: '单处替换时必填：必须在文件中唯一出现的原文本' },
    newText: { type: 'string', description: '单处替换时必填：替换后的文本' },
    edits: {
      type: 'array',
      description: '可选：原子多处替换列表（提供后忽略顶层 oldText/newText；全部校验通过才一次性写盘）',
      items: {
        type: 'object',
        properties: {
          oldText: { type: 'string', description: '唯一匹配的原文片段' },
          newText: { type: 'string', description: '替换后的文本' },
        },
        required: ['oldText', 'newText'],
      },
    },
    expectedSha256: { type: 'string', description: '必填：修改前文件 sha256' },
    dryRun: { type: 'boolean', description: '为 true 时只校验并返回变更摘要，不修改文件' },
  },
  required: ['path', 'expectedSha256'],
});

const WORKSPACE_EXEC_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    command: { type: 'string', description: '要在项目工作目录中执行的 shell 命令，例如 "head -5 counts.csv"、"cat metadata.csv" 或 "Rscript scripts/qc.R"' },
    cwd: { type: 'string', description: '相对项目根目录的工作子目录（必须已存在）；每条命令都是独立 shell，cd 不跨调用持久，需要子目录时优先用本参数' },
    shell: { type: 'string', enum: ['auto', 'posix', 'powershell', 'cmd'], description: 'shell 选择：auto=平台默认（Windows=cmd，其他=$SHELL）；Windows 建议显式用 powershell 获得现代语法' },
    timeoutMs: { type: 'integer', description: '超时毫秒，默认 120000，最大 1800000（仅同步等待模式；传了 yield_ms 时忽略）' },
    yield_ms: { type: 'integer', description: 'BLOCK-54 yield 中间档：等到产出或本超时即返回。完成→完整结果；超时→{yielded:true, processId} 转入后台进程表（process_status 轮询 / process_stop 停止）。默认 10000，范围 250-30000。预期 >30s 的命令直接用 workspace_exec_background' },
    max_output_tokens: { type: 'integer', description: '可选：输出 token 预算（默认 10000，封顶 50000），超出按 token 截断并标记 outputTruncatedByTokenBudget' },
  },
  required: ['command'],
});

const WORKSPACE_EXEC_BACKGROUND_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    command: { type: 'string', description: '要在项目工作目录中后台执行的 shell 命令，例如 "python -m http.server 8642"' },
    cwd: { type: 'string', description: '相对项目根目录的工作子目录（必须已存在）' },
    shell: { type: 'string', enum: ['auto', 'posix', 'powershell', 'cmd'], description: 'shell 选择：auto=平台默认（Windows=cmd，其他=$SHELL）' },
  },
  required: ['command'],
});

const PROCESS_STATUS_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    processId: { type: 'string', description: '可选；workspace_exec_background 返回的进程 ID。省略时列出本会话全部后台进程' },
    logTailBytes: { type: 'integer', description: '日志尾部读取字节数，默认 4096，最大 65536' },
  },
});

const PROCESS_STOP_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    processId: { type: 'string', description: 'workspace_exec_background 返回的进程 ID' },
  },
  required: ['processId'],
});

const EXEC_TOOL_META = Object.freeze({
  capability: 'exec',
  readOnly: false,
  destructive: true,
  needsApproval: true,
  riskTier: 'R3',
  sideEffect: 'execution',
});

function readOnlyMeta(overrides = {}) {
  return Object.freeze({
    capability: 'read',
    readOnly: true,
    destructive: false,
    needsApproval: false,
    riskTier: 'R0',
    sideEffect: 'none',
    idempotency: 'pure',
    ...overrides,
  });
}

const PROTOCOL_TOOL_CATALOG = Object.freeze([
  {
    name: 'echo',
    description: 'Loopback host echo tool',
    ...readOnlyMeta(),
    schema: Object.freeze({ type: 'object', properties: { text: { type: 'string' } } }),
  },
  {
    name: 'workspace_list',
    description: '列出当前 Petri 项目工作区中的目录内容。路径必须是相对项目根目录的路径；不会返回符号链接或默认隐藏文件。',
    ...readOnlyMeta(),
    schema: Object.freeze({
      type: 'object',
      properties: {
        path: { type: 'string', description: '相对项目根目录的目录，默认 "."' },
        includeHidden: { type: 'boolean', description: '是否包含普通隐藏文件，默认 false；敏感路径始终不可见' },
        limit: { type: 'integer', description: '最多返回多少项，默认 200，最大 500' },
      },
    }),
  },
  {
    name: 'workspace_find',
    description: '在当前项目工作区递归查找文件名。适合先定位 CSV、脚本、配置或报告；不会进入 node_modules、.git、target、dist 等生成目录。',
    ...readOnlyMeta(),
    schema: Object.freeze({
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'glob 模式，例如 "*.csv"、"scripts/*.R"、"**/report.html"' },
        path: { type: 'string', description: '相对搜索起点，默认 "."' },
        maxDepth: { type: 'integer', description: '递归深度，默认 8，最大 20' },
        limit: { type: 'integer', description: '最多返回多少项，默认 200，最大 500' },
        includeHidden: { type: 'boolean', description: '是否包含普通隐藏文件，默认 false' },
      },
      required: ['pattern'],
    }),
  },
  {
    name: 'workspace_search',
    description: '在当前项目工作区的文本文件中搜索内容并返回文件、行号和匹配行（支持字面量/正则、上下文行、.gitignore 过滤与 >2 MiB 大文件流式扫描）。',
    ...readOnlyMeta(),
    schema: Object.freeze({
      type: 'object',
      properties: {
        query: { type: 'string', description: '要搜索的文本或正则表达式（当 regex=true 时）' },
        regex: { type: 'boolean', description: '是否按正则表达式匹配，默认 false' },
        contextLines: { type: 'integer', description: '每条匹配附带的前后上下文行数（0-5），默认 0' },
        respectGitignore: { type: 'boolean', description: '是否按工作区 .gitignore 忽略文件，默认 true' },
        path: { type: 'string', description: '相对文件或目录，默认 "."' },
        filePattern: { type: 'string', description: '可选 glob，例如 "*.R"、"**/*.ts"' },
        caseSensitive: { type: 'boolean', description: '是否区分大小写，默认 false' },
        maxDepth: { type: 'integer', description: '递归深度，默认 8，最大 20' },
        limit: { type: 'integer', description: '最多返回匹配行数，默认 80，最大 300' },
      },
      required: ['query'],
    }),
  },
  {
    name: 'workspace_read',
    description: '分段读取当前项目工作区内的文本文件，返回行号范围、总行数和 sha256。大于 2 MiB 的文本文件自动走流式按行读取（sha256 为 null）。',
    ...readOnlyMeta(),
    schema: WORKSPACE_READ_SCHEMA,
  },
  {
    name: 'workspace_write',
    description: '在当前项目工作区创建或完整覆写一个文本文件。已存在文件必须同时传 overwrite=true 和 workspace_read 返回的 expectedSha256；创建新文件不需要 expectedSha256。dryRun=true 时只校验并返回变更摘要，不写盘；真实写入在只读模式或只检查请求中禁止调用。',
    capability: 'write',
    readOnly: false,
    destructive: false,
    needsApproval: true,
    riskTier: 'R2',
    sideEffect: 'workspace-write',
    idempotency: 'keyed',
    schema: WORKSPACE_WRITE_SCHEMA,
  },
  {
    name: 'workspace_replace',
    description: '在当前项目工作区文本文件中做精确替换（支持单处 oldText/newText 或多处原子 edits 数组）。每处 oldText 必须唯一匹配，并且必须传 workspace_read 返回的 expectedSha256 防止覆盖并发修改；任一 hunk 失败则整批不落盘。dryRun=true 时只校验并返回变更摘要，不写盘；真实替换在只读模式或只检查请求中禁止调用。',
    capability: 'write',
    readOnly: false,
    destructive: false,
    needsApproval: true,
    riskTier: 'R2',
    sideEffect: 'workspace-write',
    idempotency: 'keyed',
    schema: WORKSPACE_REPLACE_SCHEMA,
  },
  {
    name: 'workspace_exec',
    description: '在当前项目工作区执行命令行命令。完全访问模式下允许使用 shell 执行命令、脚本、管道与重定向；危险命令默认受策略审批与只读模式约束，仅在显式开启严格黑名单模式（PETRI_EXEC_STRICT_DENYLIST=1）时按黑名单硬拒（不可绕过审批门或只读限制）。正式分析结果仍应通过 run_tool 进入 tool_job 与 artifact truth。长命令建议传 yield_ms：等到产出或超时即交还控制权，未完成时自动转入后台进程表（返回 yielded:true + processId，用 process_status 轮询收尾）。Shell 语义与平台：Windows 默认 cmd（可用 shell 参数选 powershell）；macOS/Linux 为 $SHELL（通常 zsh/bash），平台相关命令先用 system_info 确认平台；多命令用 && 或换行分隔，需要错误即停请单独一句 set -e。',
    ...EXEC_TOOL_META,
    idempotency: 'keyed',
    schema: WORKSPACE_EXEC_SCHEMA,
  },
  {
    name: 'workspace_exec_background',
    description: '在项目工作区以后台进程启动长时间运行的命令（如本地 HTTP 服务、长训练脚本），立即返回进程 ID（processId）、系统 pid 与日志相对路径。stdout 与 stderr 合并写入工作区 .petri-agent-tmp/ 下的日志文件，可用 workspace_read 查看日志、process_status 查询存活与日志尾部、process_stop 停止。安全边界与 workspace_exec 相同（黑名单先行、需完全访问模式）。科学分析正式结果仍应通过 run_tool。',
    ...EXEC_TOOL_META,
    idempotency: 'keyed',
    schema: WORKSPACE_EXEC_BACKGROUND_SCHEMA,
  },
  {
    name: 'process_status',
    description: '查询本会话通过 workspace_exec_background 启动的后台进程状态：存活/退出/停止、退出码、运行时长与日志尾部。不带 processId 时返回本会话全部后台进程；进程表为内存态，应用重启后失效（日志文件仍在，可手工查看）。',
    ...EXEC_TOOL_META,
    idempotency: 'pure',
    schema: PROCESS_STATUS_SCHEMA,
  },
  {
    name: 'process_stop',
    description: '停止本会话启动的后台进程：先 SIGTERM，宽限 3 秒后仍存活则 SIGKILL（Windows 使用 taskkill /T /F）。只能停止本工具启动的进程，不能按系统 pid 任意杀进程。',
    ...EXEC_TOOL_META,
    idempotency: 'keyed',
    schema: PROCESS_STOP_SCHEMA,
  },
]);

const CATALOG_BY_NAME = new Map(PROTOCOL_TOOL_CATALOG.map((entry) => [entry.name, entry]));
const PROTOCOL_TOOL_NAMES = Object.freeze(PROTOCOL_TOOL_CATALOG.map((entry) => entry.name));

function listProtocolToolDescriptors() {
  return PROTOCOL_TOOL_CATALOG.map((entry) => ({
    name: entry.name,
    description: entry.description,
    metadata: {
      capability: entry.capability,
      readOnly: entry.readOnly,
      destructive: entry.destructive,
      needsApproval: entry.needsApproval,
      riskTier: entry.riskTier,
      sideEffect: entry.sideEffect,
      idempotency: entry.idempotency,
    },
    contract: {
      idempotency: entry.idempotency,
      capability: entry.capability,
      schema: entry.schema,
      errorModel: 'structured',
      audit: true,
      replay: 'auto',
    },
  }));
}

function getProtocolToolCatalogEntry(name) {
  return CATALOG_BY_NAME.get(String(name || '')) || null;
}

module.exports = {
  PROTOCOL_TOOL_NAMES,
  listProtocolToolDescriptors,
  getProtocolToolCatalogEntry,
};
