'use strict';

/**
 * petri-server 宿主 tool_call 回调注册表。
 * 只暴露固定本地实现（不接收远端注入的函数）；云端协议 server 的 echo 最小闭环在此执行。
 */

function createHostToolRegistry(extraTools = {}) {
  const tools = new Map();
  tools.set('echo', async (args) => ({
    ok: true,
    data: { echoed: String(args && args.text !== undefined ? args.text : '') },
  }));
  for (const [name, handler] of Object.entries(extraTools || {})) {
    if (typeof name === 'string' && name && typeof handler === 'function') tools.set(name, handler);
  }
  return tools;
}

module.exports = { createHostToolRegistry };
