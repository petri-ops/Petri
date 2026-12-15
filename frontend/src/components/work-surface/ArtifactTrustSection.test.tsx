// UPG-P1-05 — 产物来源链与证据包组件测试（GeneratedFilesSurface 内嵌，不新增入口）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ArtifactTrustSection } from './ArtifactTrustSection';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) } as unknown as Response;
}

const PROVENANCE = {
  ok: true,
  taskId: 'task-1',
  artifacts: [{ path: 'artifact.md', verified: true, sha256: 'a'.repeat(64) }],
  items: [{
    path: 'artifact.md',
    artifact: { path: 'artifact.md', verified: true, sha256: 'a'.repeat(64), bytes: 12 },
    sections: {
      input: { userRequest: '写入 artifact.md' },
      commands: [{ tool: 'workspace_write', path: 'artifact.md' }],
      models: [{ provider: 'deepseek', model: 'deepseek-chat', calls: 1, estimatedCostCny: 0.001 }],
      approvals: [{ decision: 'approve' }],
      fileDiff: { available: true, added: 2, removed: 0 },
      verification: [{ type: 'harness_artifact_verified' }],
    },
    reproduction: { steps: ['workspace_write artifact.md'] },
    sourceChain: [
      { step: 'input', label: '用户输入', detail: '写入 artifact.md' },
      { step: 'command', label: '调用 workspace_write · artifact.md', detail: '{"path":"artifact.md"}' },
      { step: 'diff', label: '文件 diff workspace_write · +2 / -0', detail: '1 个 hunk' },
      { step: 'verify', label: '产物已验证', detail: 'sha256=aaaa…' },
    ],
  }],
};

const BUNDLE = { schemaVersion: 1, kind: 'petri-evidence-bundle', bundleHash: 'b'.repeat(64), artifacts: [{ path: 'artifact.md', sha256: 'a'.repeat(64), content: 'x' }], provenance: PROVENANCE };

describe('ArtifactTrustSection — 来源链与证据包', () => {
  it('渲染每产物可读来源链与复现步骤，导出后离线校验通过', async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit): Promise<Response> => {
      if (url.includes('/ai/agent/provenance')) return Promise.resolve(jsonResponse(PROVENANCE));
      if (url.includes('/ai/agent/evidence-bundle')) return Promise.resolve(jsonResponse({ ok: true, bundle: BUNDLE }));
      if (url.includes('/ai/evidence-bundle/verify')) return Promise.resolve(jsonResponse({ ok: true, verification: { ok: true, contentChecked: 1, issues: [] } }));
      return Promise.resolve(jsonResponse({ ok: true }));
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ArtifactTrustSection conversationId="conv-1" />);
    await waitFor(() => expect(screen.getByTestId('artifact-trust-section')).toBeTruthy());
    const text = screen.getByTestId('artifact-trust-section').textContent ?? '';
    expect(text).toContain('artifact.md');
    expect(text).toContain('产物已验证');
    expect(text).toContain('用户输入');
    expect(text).toContain('文件 diff workspace_write');
    expect(text).toContain('复现步骤');

    fireEvent.click(screen.getByTestId('export-bundle-0'));
    await waitFor(() => expect(screen.getByTestId('artifact-trust-notice').textContent).toContain('已生成证据包'));

    fireEvent.click(screen.getByTestId('verify-bundle'));
    await waitFor(() => expect(screen.getByTestId('artifact-trust-notice').textContent).toContain('离线校验通过'));

    const verifyCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/ai/evidence-bundle/verify'));
    expect(verifyCall).toBeTruthy();
    expect(verifyCall![1]?.method).toBe('POST');
    const rawBody = verifyCall![1]?.body;
    expect(typeof rawBody).toBe('string');
    const body = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}') as { bundle?: { bundleHash?: string } };
    expect(body.bundle?.bundleHash).toBe(BUNDLE.bundleHash);
  });

  it('无产物/接口不可用时静默隐藏（不占位、不报错）', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResponse({ ok: true, items: [] }))));
    render(<ArtifactTrustSection conversationId="conv-2" />);
    await waitFor(() => expect(screen.queryByTestId('artifact-trust-section')).toBeNull());
  });
});
