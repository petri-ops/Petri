#!/usr/bin/env node
/**
 * desktop-app/src/mcp-server.js — Petri 桌面版 MCP stdio server
 *
 * 把已注册的 Petri 插件工具暴露成 agent 可调用的 MCP 工具层。
 * 本文件只负责 stdio 协议，工具发现与执行统一由 core MCP registry 处理。
 *
 * SDK (@modelcontextprotocol/sdk) 是 ESM-only，desktop-app/src 是 CJS，
 * 故用动态 import() 加载。
 */

async function startMcpServer() {
  const { Server } = await import('@modelcontextprotocol/sdk/server/index.js');
  await import('@modelcontextprotocol/sdk/server/stdio.js');
  const { ListToolsRequestSchema, CallToolRequestSchema, ListResourcesRequestSchema, ReadResourceRequestSchema } =
    await import('@modelcontextprotocol/sdk/types.js');
  // 去 submodule 后：core 内嵌在 desktop 仓根 core/ 下。
  // mcp-server 是 stdio 子进程（被 petri-mcp bin spawn），不经 Electron 主进程，
  // 自己解析 core 路径：dev = ../core（从 src/ 出发），pack = process.resourcesPath/core
  // 注意：本文件是 CJS（有 require/module.exports），用 __dirname 全局，不用 ESM 的 import.meta.url
  const path = require('node:path');
  const fs = require('node:fs');
  const devCorePath = path.resolve(__dirname, '..', 'host');
  const coreRoot = fs.existsSync(devCorePath)
    ? devCorePath
    : path.join(process.resourcesPath || '', 'host');
  // SERVER-PROMOTE：后端已提升到项目根 server/（打包态 Resources/server），
  // 与 host/packages（SDK 挂载）分离；registry 根单独解析，不复用 coreRoot。
  const devRepoRoot = path.resolve(__dirname, '..');
  const serverRoot = fs.existsSync(path.join(devRepoRoot, 'server'))
    ? devRepoRoot
    : (process.resourcesPath || '');
  // L2-2（蓝图 L-02）：resources 单源 = registry（ide://projects / ide://git-status 等经
  // listIdeMcpResources/readIdeMcpResource 暴露，与 legacy stdio server 同一实现）。
  const { listTools, callTool, listIdeMcpResources, readIdeMcpResource } = require(path.join(serverRoot, 'server', 'mcp', 'registry'));

  const server = new Server(
    { name: 'petri-mcp', version: '0.1.0' },
    // L2-2：声明 resources（handler 在下方注册）；不声明 prompts（prompts/list 恒空=假声明，已移除）。
    { capabilities: { tools: {}, resources: {} } }
  );

  // tools/list：返回当前注册的插件工具
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: await listTools() }));

  // resources/list + resources/read：IDE 资源面（registry 单源）
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: await listIdeMcpResources() }));
  server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    const uri = req?.params?.uri ?? '';
    try {
      const resource = await readIdeMcpResource(uri);
      return { contents: [{ uri, mimeType: resource?.mimeType || 'application/json', text: typeof resource?.text === 'string' ? resource.text : JSON.stringify(resource ?? null, null, 2) }] };
    } catch (e) {
      const log = require(path.join(coreRoot, 'packages', 'kernel-adapters', 'lib', 'logger'));
      log.error('mcp_resource_error', { event: 'mcp_resource_error', uri, message: e?.message || String(e) });
      throw e;
    }
  });

  // tools/call：进入统一 registry 执行通道
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const name = req?.params?.name ?? '<unknown>';
    const args = req?.params?.arguments ?? {};
    try {
      return await callTool(name, args);
    } catch (e) {
      const log = require(path.join(coreRoot, 'packages', 'kernel-adapters', 'lib', 'logger'));
      const code = e?.code || 'unknown';
      const message = e?.message || String(e);
      log.error('mcp_tool_error', { event: 'mcp_tool_error', tool: name, code, message });
      // MCP 约定：工具错误返回 isError 内容，而非抛异常
      return {
        content: [{ type: 'text', text: `Error: ${message}` }],
        isError: true,
      };
    }
  });

  return server;
}

async function main() {
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
  const server = await startMcpServer();
  await server.connect(new StdioServerTransport());
}

// 直接运行时启动 stdio server；被 require 时不自动启动
if (require.main === module) {
  main().catch((e) => {
    console.error('[petri-mcp] fatal:', e);
    process.exit(1);
  });
}

module.exports = { startMcpServer };
