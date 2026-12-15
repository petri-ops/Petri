'use strict';

/**
 * protocol server 与 petri-server 宿主对齐的 tool_call 目录单源（含 capability/风险信息）。
 *
 * 本轮范围：echo + 只读 workspace_list/find/search/read + 经本地审批的 workspace_write / workspace_replace（TOOL-1）。
 * 执行/后台类（workspace_exec/workspace_exec_background/process_* 与 resident_*）
 * 仍不在目录（云端 tool_not_found 拒绝，宿主无回调）。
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
    oldText: { type: 'string', description: '必须在文件中唯一出现的原文本' },
    newText: { type: 'string', description: '替换后的文本' },
    expectedSha256: { type: 'string', description: '必填：修改前文件 sha256' },
    dryRun: { type: 'boolean', description: '为 true 时只校验并返回变更摘要，不修改文件' },
  },
  required: ['path', 'oldText', 'newText'],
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
    description: '在当前项目工作区的文本文件中搜索内容并返回文件、行号和匹配行。适合定位列名、函数、配置项和错误信息。',
    ...readOnlyMeta(),
    schema: Object.freeze({
      type: 'object',
      properties: {
        query: { type: 'string', description: '要搜索的文本' },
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
    description: '分段读取当前项目工作区内的文本文件，返回行号范围、总行数和 sha256。大文件应多次按 startLine/maxLines 分段读取。',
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
    description: '在当前项目工作区文本文件中做一次精确替换。oldText 必须唯一匹配，并且必须传 workspace_read 返回的 expectedSha256 防止覆盖并发修改。dryRun=true 时只校验并返回变更摘要，不写盘；真实替换在只读模式或只检查请求中禁止调用。',
    capability: 'write',
    readOnly: false,
    destructive: false,
    needsApproval: true,
    riskTier: 'R2',
    sideEffect: 'workspace-write',
    idempotency: 'keyed',
    schema: WORKSPACE_REPLACE_SCHEMA,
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
