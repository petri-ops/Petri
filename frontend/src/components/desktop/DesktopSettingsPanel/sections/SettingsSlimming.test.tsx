// UI-845 — 设置页低频日志与明细默认折叠契约（零能力删减，保留全部 data-testid）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { ToolApprovalPanel } from './ToolApprovalPanel';
import { AgentRulesPanel } from './AgentRulesPanel';
import { UsageCostPanel } from './UsageCostPanel';
import { WebAccessPanel } from './WebAccessPanel';
import { RuntimePolicyPanel } from './RuntimePolicyPanel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function jsonResp(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

describe('UI-845 设置页低频明细默认折叠契约', () => {
  it('ToolApprovalPanel：逐工具列表默认折叠，撤销读取规则按钮置顶外露', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResp({
      status: 'ok',
      modes: { workspace_exec: 'ask' },
      tools: [
        { name: 'workspace_exec', description: '执行命令', sideEffect: 'execution', riskTier: 'R2' },
      ],
    }))));
    render(<ToolApprovalPanel />);
    await waitFor(() => expect(screen.getByTestId('tool-approval-list-fold')).toBeTruthy());
    const fold = screen.getByTestId<HTMLDetailsElement>('tool-approval-list-fold');
    expect(fold.tagName).toBe('DETAILS');
    expect(fold.open).toBe(false);
    expect(screen.getByRole('button', { name: '撤销全部读取规则' })).toBeTruthy();
  });

  it('AgentRulesPanel：0 条待复盘时默认折叠，有待复盘时自动展开', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.includes('/ai/policy-observations')) {
        return Promise.resolve(jsonResp({ status: 'ok', unreviewedCount: 0, unreviewed: [], autoAllow: [], policyChanges: [] }));
      }
      return Promise.resolve(jsonResp({ status: 'ok', rules: [] }));
    }));
    render(<AgentRulesPanel />);
    await waitFor(() => expect(screen.getByTestId('agent-rule-observations')).toBeTruthy());
    expect(screen.getByTestId<HTMLDetailsElement>('agent-rule-observations').open).toBe(false);

    cleanup();
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.includes('/ai/policy-observations')) {
        return Promise.resolve(jsonResp({
          status: 'ok',
          unreviewedCount: 1,
          unreviewed: [{ id: 1, kind: 'rule-observe', ruleId: 'r1', toolName: 'workspace_exec', fingerprint: 'fp', guardKey: 'k', samplePreview: null, hits: 2, firstSeenAt: '2026-12-27T00:00:00Z', lastSeenAt: '2026-12-27T00:00:00Z', reviewedAt: null }],
          autoAllow: [],
          policyChanges: [],
        }));
      }
      return Promise.resolve(jsonResp({ status: 'ok', rules: [] }));
    }));
    render(<AgentRulesPanel />);
    await waitFor(() => expect(screen.getByTestId('agent-rule-observation-1')).toBeTruthy());
    expect(screen.getByTestId<HTMLDetailsElement>('agent-rule-observations').open).toBe(true);
  });

  it('UsageCostPanel：按模型明细与任务级成本账本默认折叠', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.includes('/ai/agent/cost-cap')) return Promise.resolve(jsonResp({ ok: true, capCny: 0 }));
      return Promise.resolve(jsonResp({
        status: 'ok',
        days: 30,
        calls: 2,
        prompt_tokens: 1000,
        completion_tokens: 500,
        cache_read_tokens: 200,
        estimated_cost_cny: 0.01,
        cache_hit_rate: 0.2,
        cost_status: 'estimated',
        avg_latency: 300,
        models: [{ model: 'deepseek-chat', calls: 2, prompt_tokens: 1000, completion_tokens: 500, estimated_cost_cny: 0.01 }],
        tasks: [{ taskId: 'task_12345678', calls: 2, inputTokens: 1000, outputTokens: 500, totalTokens: 1500, estimatedCostCny: 0.01, costStatus: 'estimated', status: 'completed', lastAt: '2026-12-27T00:00:00Z' }],
      }));
    }));
    render(<UsageCostPanel />);
    await waitFor(() => expect(screen.getByTestId('usage-task-ledger')).toBeTruthy());
    const taskFold = screen.getByTestId<HTMLDetailsElement>('usage-task-ledger');
    const modelFold = screen.getByTestId<HTMLDetailsElement>('usage-models-fold');
    expect(taskFold.tagName).toBe('DETAILS');
    expect(taskFold.open).toBe(false);
    expect(modelFold.tagName).toBe('DETAILS');
    expect(modelFold.open).toBe(false);
  });

  it('WebAccessPanel：出网记录与权限边界默认折叠', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.includes('/ai/trust/overview')) {
        return Promise.resolve(jsonResp({
          ok: true,
          outbound: { web: [], webCount: 3, memoryCount: 1 },
          credentials: { configuredProviders: ['deepseek'], profilesConfigured: 1, profilesTotal: 2 },
          permissions: { total: 120, tiers: { readAuto: 50, writeApproval: 66, destructiveConfirm: 4 } },
          sandbox: { workspaceBoundary: '限制在项目工作区', networkBoundary: '默认关闭' },
        }));
      }
      return Promise.resolve(jsonResp({
        status: 'ok',
        webAccess: {
          effective: { enabled: false, provider: 'none', searxngBaseUrl: '', maxResults: 5, timeoutMs: 10000, fetchMaxBytes: 1048576, allowedHosts: '', blockedHosts: '' },
          stored: {},
          allowedHosts: [],
          blockedHosts: [],
          capabilities: { search: false, fetch: false },
          diagnostics: [],
        },
      }));
    }));
    render(<WebAccessPanel />);
    await waitFor(() => expect(screen.getByTestId('trust-boundary-panel')).toBeTruthy());
    const trustFold = screen.getByTestId<HTMLDetailsElement>('trust-boundary-panel');
    expect(trustFold.tagName).toBe('DETAILS');
    expect(trustFold.open).toBe(false);
  });

  it('RuntimePolicyPanel：四个低频子面板默认折叠', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResp({
      status: 'ok',
      ok: true,
      policy: {},
      limits: {},
      channels: [],
      rules: [],
      audit: [],
    }))));
    render(<RuntimePolicyPanel />);
    await waitFor(() => expect(screen.getByTestId('computer-use-fold')).toBeTruthy());
    for (const id of ['computer-use-fold', 'model-access-fold', 'agent-audit-fold', 'memory-policy-fold']) {
      const el = screen.getByTestId<HTMLDetailsElement>(id);
      expect(el.tagName).toBe('DETAILS');
      expect(el.open).toBe(false);
    }
  });
});
