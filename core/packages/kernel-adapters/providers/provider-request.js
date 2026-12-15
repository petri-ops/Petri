'use strict';

/** Provider 请求公共 helper：端点解析 + /models 选项归一（单一实现）。 */
function resolveProviderEndpoint(baseUrl, pathname, defaultBaseUrl) {
  const url = new URL(baseUrl || defaultBaseUrl);
  const prefix = url.pathname.replace(/\/$/, '');
  url.pathname = `${prefix}${pathname}`;
  return url;
}

function resolveModelsOptions(options, defaultBaseUrl) {
  const opts = options && typeof options === 'object' ? options : {};
  return { baseUrl: opts.baseUrl || defaultBaseUrl, signal: opts.signal };
}

module.exports = { resolveProviderEndpoint, resolveModelsOptions };
