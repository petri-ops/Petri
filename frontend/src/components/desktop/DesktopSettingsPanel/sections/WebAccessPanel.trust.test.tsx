// UPG-P1-05 — 出网记录/凭据/权限/沙箱只读边界块（WebAccessPanel 既有位置，不新增入口）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { WebAccessPanel } from './WebAccessPanel';

const SNAPSHOT = {
  effective: {
    enabled: false,
    provider: 'none',
    searxngBaseUrl: '',
    maxResults: 5,
    timeoutMs: 10000,
    fetchMaxBytes: 1048576,
    allowedHosts: '',
    blockedHosts: '',
  },
  stored: {},
  allowedHosts: [],
  blockedHosts: [],
  capabilities: { search: false, fetch: false },
  diagnostics: [],
};

const OVERVIEW = {
  ok: true,
  outbound: {
    web: [{ at: '2026-12-15T03:00:00Z', tool: 'web_fetch', source: 'example.org', ok: true }],
    webCount: 1,
    memoryCount: 2,
  },
  credentials: { backend: 'file', configuredProviders: ['deepseek'], profilesConfigured: 1, profilesTotal: 2 },
  permissions: { total: 124, tiers: { readAuto: 54, writeApproval: 66, destructiveConfirm: 4 } },
  sandbox: {
    workspaceBoundary: '文件工具限制在项目工作区',
    networkBoundary: 'web_search/web_fetch 默认关闭',
  },
};

function response(body: unknown): Response {
  return { ok: true, status: 200, json: () => Promise.resolve(body) } as unknown as Response;
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn((url: string): Promise<Response> => {
    if (url.includes('/ai/trust/overview')) return Promise.resolve(response(OVERVIEW));
    return Promise.resolve(response({ status: 'ok', webAccess: SNAPSHOT }));
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WebAccessPanel — 信任边界块（UPG-P1-05）', () => {
  it('展示出网记录、凭据配置状态（无密钥）、三档权限计数与沙箱说明', async () => {
    render(<WebAccessPanel />);
    await waitFor(() => expect(screen.getByTestId('trust-boundary-panel')).toBeTruthy());
    const panel = screen.getByTestId('trust-boundary-panel').textContent ?? '';
    expect(panel).toContain('1 条联网访问');
    expect(panel).toContain('2 条记忆/模型调用');
    expect(panel).toContain('example.org');
    expect(panel).toContain('1/2 个模型渠道');
    expect(panel).toContain('deepseek');
    expect(panel).toContain('只读自动 54');
    expect(panel).toContain('写入审批 66');
    expect(panel).toContain('破坏确认 4');
    expect(panel).toContain('文件工具限制在项目工作区');
    expect(panel).not.toContain('apiKey');
  });
});
