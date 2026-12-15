'use strict';

/**
 * protocol server 与 petri-server 宿主对齐的 tool_call 目录单源。
 * 最小可用范围：echo + 只读 workspace 工具（workspace_list/find/search/read）。
 * 写入/执行类工具（workspace_write/replace/exec/process_stop 等）不在此目录：
 * 云端按 tool_not_found/tool_denied 拒绝，宿主不提供回调（危险操作不暴露）。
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

const PROTOCOL_TOOL_CATALOG = Object.freeze([
  {
    name: 'echo',
    description: 'Loopback host echo tool',
    capability: 'read',
    idempotency: 'pure',
    schema: Object.freeze({ type: 'object', properties: { text: { type: 'string' } } }),
  },
  {
    name: 'workspace_list',
    description: '列出当前 Petri 项目工作区中的目录内容。路径必须是相对项目根目录的路径；不会返回符号链接或默认隐藏文件。',
    capability: 'read',
    idempotency: 'pure',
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
    capability: 'read',
    idempotency: 'pure',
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
    capability: 'read',
    idempotency: 'pure',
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
    capability: 'read',
    idempotency: 'pure',
    schema: WORKSPACE_READ_SCHEMA,
  },
]);

const CATALOG_BY_NAME = new Map(PROTOCOL_TOOL_CATALOG.map((entry) => [entry.name, entry]));
const PROTOCOL_TOOL_NAMES = Object.freeze(PROTOCOL_TOOL_CATALOG.map((entry) => entry.name));

function listProtocolToolDescriptors() {
  return PROTOCOL_TOOL_CATALOG.map((entry) => ({
    name: entry.name,
    description: entry.description,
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
