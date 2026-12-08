import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ReviewMode } from './ReviewMode';
// BLOCK-147 #1 — 决策键内容寻址：测试期望值经同一助手计算（hunk 头+内容指纹）
import { hunkDecisionKey } from './reviewModeHelpers';
import type { Hunk } from './useWorkingTreeReview';

const REVIEW_HUNK_0: Hunk = {
  oldStart: 1,
  newStart: 1,
  lines: [
    { type: 'ctx', text: 'line1' },
    { type: 'add', text: 'line2-new' },
  ],
};

const { getBridgeMock } = vi.hoisted(() => ({
  getBridgeMock: vi.fn(),
}));

vi.mock('../../../lib/desktopBridge', () => ({
  getBridge: getBridgeMock,
}));

function makeBridge(overrides: Record<string, unknown> = {}) {
  return {
    status: vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          files: [
            { path: 'src/a.py', oldPath: null, status: 'M', untracked: false, conflicted: false },
          ],
          totalFiles: 1,
          hasUntracked: false,
          hasConflict: false,
        },
      })
    ),
    diff: vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          files: [
            {
              path: 'src/a.py',
              oldPath: null,
              binary: false,
              hunks: [
                {
                  oldStart: 1,
                  newStart: 1,
                  lines: [
                    { type: 'ctx', text: 'line1' },
                    { type: 'add', text: 'line2-new' },
                  ],
                },
              ],
            },
          ],
          truncated: false,
          summary: { added: 1, removed: 0 },
        },
      })
    ),
    applyHunk: vi.fn(() => Promise.resolve({ ok: true, data: {} })),
    revert: vi.fn(() => Promise.resolve({ ok: true, data: { reverted: [] } })),
    commitReview: vi.fn(() => Promise.resolve({ ok: true, data: {} })),
    onTaskDone: vi.fn(() => vi.fn()),
    fileContent: vi.fn(() => Promise.resolve({ ok: true, data: { content: 'line1\n' } })),
    // BLOCK-29 — 提交历史（默认空实现，历史用例中覆写）
    commitLog: vi.fn(() => Promise.resolve({ ok: true, data: { commits: [], count: 0 } })),
    branchList: vi.fn(() => Promise.resolve({ ok: true, data: { branches: [{ name: 'main', shortSha: 'a1b2c3d', isoDate: '', current: true }], count: 1 } })),
    stashList: vi.fn(() => Promise.resolve({ ok: true, data: { stashes: [], count: 0 } })),
    tagList: vi.fn(() => Promise.resolve({ ok: true, data: { tags: [], count: 0 } })),
    commitDiff: vi.fn(() => Promise.resolve({ ok: true, data: { files: [], truncated: false, summary: { added: 0, removed: 0 } } })),
    commitFileContent: vi.fn(() => Promise.resolve({ ok: true, data: { original: '', modified: '' } })),
    // BLOCK-29.2 — git 工具二期
    discardFile: vi.fn(() => Promise.resolve({ ok: true, data: { discarded: [], deleted: false } })),
    undoLastCommit: vi.fn(() => Promise.resolve({ ok: true, data: { undoneCommit: 'abc' } })),
    ...overrides,
  };
}

function renderReview() {
  return render(
    <MemoryRouter initialEntries={['/review']}>
      <ReviewMode />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ReviewMode (BLOCK-28 main-area review mode)', () => {
  it('renders the main-area skeleton with summary stats and file list', async () => {
    getBridgeMock.mockReturnValue(makeBridge());

    renderReview();

    expect(screen.getByRole('region', { name: '审阅面板' })).not.toBeNull();
    expect(screen.getByRole('heading', { name: '审阅' })).not.toBeNull();

    await waitFor(() => {
      expect(screen.getByTestId('rvw-summary-stats').textContent).toContain('1 个文件');
    });
    expect(screen.getByTestId('rvw-summary-stats').textContent).toContain('+1');
    expect(screen.getByTestId('rvw-summary-stats').textContent).toContain('−0');
    expect(screen.getByTestId('rvw-review-progress').textContent).toContain('0/1 已审');

    const list = screen.getByTestId('rvw-file-list');
    // 目录分组：组头 src + 文件行 a.py（basename）+ 每文件 +N −M
    expect(list.textContent).toContain('src');
    expect(list.textContent).toContain('a.py');
    expect(list.textContent).toContain('+1');
  });

  it('marks a file reviewed (dimmed + progress) once all its hunks are decided', async () => {
    const applyHunk = vi.fn(() => Promise.resolve({ ok: true, data: {} }));
    getBridgeMock.mockReturnValue(makeBridge({ applyHunk }));

    const { container } = renderReview();

    // 等首个文件自动选中
    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress').textContent).toContain('0/1 已审');
    });

    // A 键 accept 当前 hunk（键盘流与旧抽屉一致）
    fireEvent.keyDown(window, { key: 'a' });

    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress').textContent).toContain('1/1 已审');
    });
    expect(container.querySelector('.rvw-file-reviewed')).not.toBeNull();
    expect(container.querySelector('.rvw-reviewed-mark')).not.toBeNull();
    expect(applyHunk).toHaveBeenCalledTimes(1);
  });

  it('commits from the inline commit box via Cmd+Enter (P4, UI-207)', async () => {
    const applyHunk = vi.fn(() => Promise.resolve({ ok: true, data: {} }));
    const commitReview = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          commit: 'abc1234def',
          files: ['src/a.py'],
          message: 'msg',
          rejectedFiles: [],
          stats: { acceptedFiles: 1, rejectedFiles: 0, totalWorkingTree: 1 },
        },
      })
    );
    getBridgeMock.mockReturnValue(makeBridge({ applyHunk, commitReview }));

    renderReview();

    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress').textContent).toContain('0/1 已审');
    });

    // A 键 accept 当前 hunk
    fireEvent.keyDown(window, { key: 'a' });
    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress').textContent).toContain('1/1 已审');
    });

    // 输入 message + ⌘+Enter
    const input = screen.getByLabelText('提交信息');
    fireEvent.change(input, { target: { value: 'test commit message' } });
    fireEvent.keyDown(input, { key: 'Enter', metaKey: true });

    await waitFor(() => {
      // BLOCK-147 #1 — 决策键为内容寻址键（path#h{oldStart}-{指纹}）
      expect(commitReview).toHaveBeenCalledWith(
        { decisions: { [hunkDecisionKey('src/a.py', REVIEW_HUNK_0)]: 'accept' }, message: 'test commit message' },
      );
    });
    // 面板内轻提示替代独立对话框
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('abc1234');
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('BLOCK-28.9: commit bar hidden without decisions, appears after accept', async () => {
    getBridgeMock.mockReturnValue(makeBridge());

    renderReview();

    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress').textContent).toContain('0/1 已审');
    });
    // 无决策 → 底部提交条（含输入框）整体隐藏
    expect(screen.queryByTestId('rvw-commitbox')).toBeNull();

    // A 键 accept 当前 hunk → 提交条出现且含决策摘要
    fireEvent.keyDown(window, { key: 'a' });
    const box = await screen.findByTestId('rvw-commitbox');
    expect(box.textContent).toContain('接受 1');
    expect(screen.getByLabelText('提交信息').tagName).toBe('INPUT');
  });

  it('BLOCK-29: history view lists commits and opens a commit diff', async () => {
    const commitLog = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          commits: [
            { sha: 'a1b2c3d4e5f6', shortSha: 'a1b2c3d', author: 'tester', isoDate: '2026-08-30T10:00:00Z', subject: 'first commit' },
          ],
          count: 1,
        },
      })
    );
    const commitDiff = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          files: [
            { path: 'src/a.py', oldPath: null, binary: false, hunks: [{ oldStart: 1, newStart: 1, lines: [{ type: 'add', text: 'hello' }] }] },
          ],
          truncated: false,
          summary: { added: 1, removed: 0 },
        },
      })
    );
    const commitFileContent = vi.fn(() =>
      Promise.resolve({ ok: true, data: { original: 'old\n', modified: 'old\nhello\n' } })
    );
    getBridgeMock.mockReturnValue(makeBridge({ commitLog, commitDiff, commitFileContent }));

    renderReview();

    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress')).toBeTruthy();
    });

    // 切到历史分区 → 提交列表
    fireEvent.click(screen.getByRole('tab', { name: '历史' }));
    const list = await screen.findByTestId('rvw-history-list');
    expect(list.textContent).toContain('first commit');
    expect(list.textContent).toContain('a1b2c3d');
    expect(commitLog).toHaveBeenCalled();

    // 点击提交 → 行内展开详情（UI-231：列表保留不跳转）
    fireEvent.click(screen.getByText('first commit'));
    await screen.findByTestId('rvw-commit-diff-area');
    expect(screen.getByTestId('rvw-history-list')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getAllByText('src/a.py').length).toBeGreaterThan(0);
    });
    expect(commitDiff).toHaveBeenCalledWith({ hash: 'a1b2c3d4e5f6' });
    expect(commitFileContent).toHaveBeenCalledWith({ hash: 'a1b2c3d4e5f6', path: 'src/a.py' });
  });

  it('BLOCK-29.3: commit detail shows full message body and aggregate stats', async () => {
    const commitLog = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          commits: [
            { sha: 'a1b2c3d4e5f6', shortSha: 'a1b2c3d', author: 'tester', isoDate: '2026-08-30T10:00:00Z', subject: 'with body', message: 'user ruling line\nimpl detail line' },
            { sha: 'b2c3d4e5f6a1', shortSha: 'b2c3d4e', author: 'tester', isoDate: '2026-08-30T09:00:00Z', subject: 'no body', message: '' },
          ],
          count: 2,
        },
      })
    );
    const commitDiff = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          files: [
            { path: 'src/a.py', oldPath: null, binary: false, hunks: [{ oldStart: 1, newStart: 1, lines: [{ type: 'add', text: 'hello' }] }] },
            { path: 'src/b.py', oldPath: null, binary: false, hunks: [{ oldStart: 1, newStart: 1, lines: [{ type: 'add', text: 'world' }] }] },
          ],
          truncated: false,
          summary: { added: 3, removed: 1 },
        },
      })
    );
    const commitFileContent = vi.fn(() =>
      Promise.resolve({ ok: true, data: { original: 'old\n', modified: 'old\nhello\n' } })
    );
    getBridgeMock.mockReturnValue(makeBridge({ commitLog, commitDiff, commitFileContent }));

    renderReview();

    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('tab', { name: '历史' }));
    fireEvent.click(await screen.findByText('with body'));

    // UI-233 — 详情头不再重复 subject/作者；汇总统计上移到行
    await waitFor(() => {
      expect(screen.queryByTestId('rvw-commit-info')).toBeNull();
    });
    const row = await screen.findByRole('button', { name: /with body/ });
    await waitFor(() => {
      expect(row.textContent).toContain('2 文件');
    });
    expect(row.textContent).toContain('+3');
    expect(row.textContent).toContain('−1');

    // UI-230 — 完整提交说明默认直接展开（无折叠开关），展开区不再有 subject 头
    const body = screen.getByTestId('rvw-commit-body');
    expect(body.textContent).toContain('user ruling line');
    expect(body.textContent).toContain('impl detail line');
    expect(screen.queryByText('完整提交说明')).toBeNull();

    // UI-231 — 收起后行上统计保留；无 body 的提交不渲染说明块
    fireEvent.click(screen.getByRole('button', { name: /with body/ }));
    await waitFor(() => {
      expect(screen.queryByTestId('rvw-commit-body')).toBeNull();
    });
    expect(screen.getByRole('button', { name: /with body/ }).textContent).toContain('2 文件');

    fireEvent.click(screen.getByRole('button', { name: /no body/ }));
    const detail2 = await screen.findByTestId('rvw-commit-detail-b2c3d4e');
    expect(detail2).toBeTruthy();
    await waitFor(() => {
      expect(detail2.querySelector('[data-testid="rvw-commit-body"]')).toBeNull();
    });
  });

  it('UI-234: history rows show stats by default from commitLog', async () => {
    const commitLog = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          commits: [
            { sha: 'a1b2c3d4e5f6', shortSha: 'a1b2c3d', author: 'tester', isoDate: '2026-08-31T10:00:00Z', subject: 'stat commit', message: '', stats: { files: 2, added: 3, removed: 1 } },
          ],
          count: 1,
        },
      })
    );
    getBridgeMock.mockReturnValue(makeBridge({ commitLog }));

    renderReview();

    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress')).toBeTruthy();
    });

    // 不点开任何提交，行上即有统计
    fireEvent.click(screen.getByRole('tab', { name: '历史' }));
    const row = await screen.findByRole('button', { name: /stat commit/ });
    expect(row.textContent).toContain('2 文件');
    expect(row.textContent).toContain('+3');
    expect(row.textContent).toContain('−1');
  });

  it('UI-235: history tab summary shows ref, loaded commits and aggregate stats', async () => {
    const commitLog = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          commits: [
            { sha: 'a1b2c3d4e5f6', shortSha: 'a1b2c3d', author: 'tester', isoDate: '2026-08-31T10:00:00Z', subject: 'c1', message: '', stats: { files: 1, added: 5, removed: 2 } },
            { sha: 'b2c3d4e5f6a1', shortSha: 'b2c3d4e', author: 'tester', isoDate: '2026-08-31T09:00:00Z', subject: 'c2', message: '', stats: { files: 3, added: 10, removed: 4 } },
          ],
          count: 2,
        },
      })
    );
    getBridgeMock.mockReturnValue(makeBridge({ commitLog }));

    renderReview();

    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('tab', { name: '历史' }));
    const summary = await screen.findByTestId('rvw-history-summary-stats');
    expect(summary.textContent).toContain('当前分支');
    expect(summary.textContent).toContain('已加载 2 条提交');
    expect(summary.textContent).toContain('合计');
    expect(summary.textContent).toContain('+15');
    expect(summary.textContent).toContain('−6');

    // 工作区统计在历史分区不显示
    expect(screen.queryByTestId('rvw-summary-stats')).toBeNull();

    // 切回改动分区恢复工作区统计
    fireEvent.click(screen.getByRole('tab', { name: '改动' }));
    expect(screen.queryByTestId('rvw-history-summary-stats')).toBeNull();
    expect(screen.getByTestId('rvw-summary-stats')).toBeTruthy();
  });

  it('BLOCK-29.4: commit file fulltext view toggle', async () => {
    const commitLog = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          commits: [
            { sha: 'a1b2c3d4e5f6', shortSha: 'a1b2c3d', author: 'tester', isoDate: '2026-08-30T10:00:00Z', subject: 'fulltext commit', message: '' },
          ],
          count: 1,
        },
      })
    );
    const commitDiff = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          files: [
            { path: 'src/a.py', oldPath: null, binary: false, hunks: [{ oldStart: 1, newStart: 1, lines: [{ type: 'add', text: 'hello' }] }] },
            { path: 'src/new.py', oldPath: null, binary: false, hunks: [{ oldStart: 1, newStart: 1, lines: [{ type: 'add', text: 'new-content-line' }] }] },
          ],
          truncated: false,
          summary: { added: 2, removed: 0 },
        },
      })
    );
    const commitFileContent = vi.fn(({ path }: { path: string }) => {
      if (path === 'src/a.py') {
        return Promise.resolve({ ok: true, data: { original: 'kept\nremoved-line\n', modified: 'kept\nhello\nunique-full-line\n' } });
      }
      return Promise.resolve({ ok: true, data: { original: '', modified: 'new-content-line\n' } });
    });
    getBridgeMock.mockReturnValue(makeBridge({ commitLog, commitDiff, commitFileContent }));

    renderReview();

    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('tab', { name: '历史' }));
    fireEvent.click(await screen.findByText('fulltext commit'));
    await screen.findByTestId('rvw-commit-diff-area');
    await waitFor(() => {
      expect(screen.getAllByText('src/a.py').length).toBeGreaterThan(0);
    });

    // 默认 diff 视图：无全文容器
    expect(screen.queryByTestId('rvw-fulltext')).toBeNull();

    // 全文·改动后：提交时点完整全文（含 diff 折叠区之外的行）
    fireEvent.click(screen.getByRole('button', { name: '全文·改动后' }));
    const full = await screen.findByTestId('rvw-fulltext');
    await waitFor(() => {
      expect(full.textContent).toContain('unique-full-line');
    });

    // 全文·改动前：父提交版本（含被删除行）
    fireEvent.click(screen.getByRole('button', { name: '全文·改动前' }));
    await waitFor(() => {
      expect(screen.getByTestId('rvw-fulltext').textContent).toContain('removed-line');
    });

    // 切到新增文件：视图重置回 diff、改动前禁用
    fireEvent.click(screen.getByRole('tab', { name: /new\.py/ }));
    await waitFor(() => {
      expect(screen.queryByTestId('rvw-fulltext')).toBeNull();
    });
    const beforeBtn = screen.getByRole('button', { name: '全文·改动前' });
    expect(beforeBtn).toHaveProperty('disabled', true);

    // 新增文件的全文·改动后
    fireEvent.click(screen.getByRole('button', { name: '全文·改动后' }));
    await waitFor(() => {
      expect(screen.getByTestId('rvw-fulltext').textContent).toContain('new-content-line');
    });
  });

  it('BLOCK-29.5: branch selector reloads history with ref', async () => {
    const commitLog = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          commits: [
            { sha: 'a1b2c3d4e5f6', shortSha: 'a1b2c3d', author: 'tester', isoDate: '2026-08-30T10:00:00Z', subject: 'branch commit', message: '' },
          ],
          count: 1,
        },
      })
    );
    const branchList = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          branches: [
            { name: 'main', shortSha: 'a1b2c3d', isoDate: '', current: true },
            { name: 'feature', shortSha: 'b2c3d4e', isoDate: '', current: false },
          ],
          count: 2,
        },
      })
    );
    getBridgeMock.mockReturnValue(makeBridge({ commitLog, branchList }));

    renderReview();

    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('tab', { name: '历史' }));
    await screen.findByTestId('rvw-history-list');

    // 选择器渲染默认项 + 分支列表
    const select = screen.getByLabelText('提交历史分支');
    expect(select).toBeTruthy();

    // 切换分支 → commitLog 带 ref 重新加载
    fireEvent.change(select, { target: { value: 'feature' } });
    await waitFor(() => {
      expect(commitLog).toHaveBeenCalledWith(expect.objectContaining({ ref: 'feature' }));
    });
  });

  it('BLOCK-29.5: blame view renders per-line attribution', async () => {
    const commitLog = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          commits: [
            { sha: 'a1b2c3d4e5f6', shortSha: 'a1b2c3d', author: 'tester', isoDate: '2026-08-30T10:00:00Z', subject: 'blame commit', message: '' },
          ],
          count: 1,
        },
      })
    );
    const commitDiff = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          files: [
            { path: 'src/a.py', oldPath: null, binary: false, hunks: [{ oldStart: 1, newStart: 1, lines: [{ type: 'ctx', text: 'l1' }, { type: 'ctx', text: 'l2' }] }] },
          ],
          truncated: false,
          summary: { added: 0, removed: 0 },
        },
      })
    );
    const commitFileContent = vi.fn(() =>
      Promise.resolve({ ok: true, data: { original: 'l1\nl2\n', modified: 'l1\nl2\n' } })
    );
    const blame = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          path: 'src/a.py',
          lines: [
            { line: 1, sha: 'a1b2c3d' },
            { line: 2, sha: 'b2c3d4e' },
          ],
          commits: {
            a1b2c3d: { sha: 'a1b2c3d4e5f6', shortSha: 'a1b2c3d', author: 'alice', isoDate: '2026-08-30T10:00:00Z', subject: 'first' },
            b2c3d4e: { sha: 'b2c3d4e5f6a1', shortSha: 'b2c3d4e', author: 'bob', isoDate: '2026-08-30T11:00:00Z', subject: 'second' },
          },
          truncated: false,
        },
      })
    );
    getBridgeMock.mockReturnValue(makeBridge({ commitLog, commitDiff, commitFileContent, blame }));

    renderReview();

    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('tab', { name: '历史' }));
    fireEvent.click(await screen.findByText('blame commit'));
    await screen.findByTestId('rvw-commit-diff-area');
    await waitFor(() => {
      expect(screen.getAllByText('src/a.py').length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole('button', { name: 'blame' }));
    const grid = await screen.findByTestId('rvw-blame');
    await waitFor(() => {
      expect(grid.textContent).toContain('alice');
    });
    expect(grid.textContent).toContain('a1b2c3d');
    expect(grid.textContent).toContain('bob');
    expect(grid.textContent).toContain('l1');
    expect(grid.textContent).toContain('l2');
    expect(blame).toHaveBeenCalledWith({ path: 'src/a.py', ref: 'a1b2c3d4e5f6' });
  });

  // UI-249 — BLOCK-29.5 两提交对比模式已移除（低频且入口语义不自明），
  // `git:commit-diff` IPC 保留供历史提交行内展开详情消费。

  it('BLOCK-29.5: stash list, tag optgroup and untracked preview', async () => {
    const stashList = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: { stashes: [{ ref: 'stash@{0}', shortSha: 'a1b2c3d', isoDate: '2026-08-30T10:00:00Z', subject: 'WIP on main' }], count: 1 },
      })
    );
    const tagList = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: { tags: [{ name: 'v229-demo', shortSha: 'b2c3d4e', isoDate: '2026-08-30T10:00:00Z' }], count: 1 },
      })
    );
    const fileContent = vi.fn(() =>
      Promise.resolve({ ok: true, data: { content: '# hello untracked\n', encoding: 'utf-8', size: 19 } })
    );
    getBridgeMock.mockReturnValue(makeBridge({ stashList, tagList, fileContent }));

    renderReview();

    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress')).toBeTruthy();
    });

    // 历史 tab：stash 列表 + 标签分组
    fireEvent.click(screen.getByRole('tab', { name: '历史' }));
    const list = await screen.findByTestId('rvw-history-list');
    await waitFor(() => {
      expect(screen.getByTestId('rvw-stash-list')).toBeTruthy();
    });
    expect(screen.getByTestId('rvw-stash-list').textContent).toContain('WIP on main');
    expect(stashList).toHaveBeenCalled();
    const select = screen.getByLabelText('提交历史分支');
    const optgroup = select.querySelector('optgroup');
    expect(optgroup).toBeTruthy();
    expect(optgroup?.getAttribute('label')).toBe('标签');
    expect(list).toBeTruthy();
  });

  it('BLOCK-29.1: dock accordion rows expand inline diff on click', async () => {
    getBridgeMock.mockReturnValue(makeBridge());

    render(
      <MemoryRouter initialEntries={['/project/p1/results']}>
        <ReviewMode variant="dock" onClose={vi.fn()} />
      </MemoryRouter>
    );

    const list = await screen.findByTestId('rvw-file-list');
    expect(list.textContent).toContain('a.py');

    // 当前选中文件（首个 diff 文件）默认展开
    // UI-254 — 右侧常驻文件树与手风琴行同 path，用 data-acc-path 精确定位手风琴行
    const row = document.querySelector<HTMLButtonElement>('[data-acc-path="src/a.py"]');
    expect(row).not.toBeNull();
    // 全量并发下状态刷新可能滞后——切换断言一律 waitFor 轮询（P2 清债稳定化）
    await waitFor(() => {
      expect(row?.getAttribute('aria-expanded')).toBe('true');
      expect(document.querySelector('.rvw-acc-diff')).not.toBeNull();
    });

    // 点击收起
    fireEvent.click(row!);
    await waitFor(() => {
      expect(row!.getAttribute('aria-expanded')).toBe('false');
      expect(document.querySelector('.rvw-acc-diff')).toBeNull();
    });

    // 再次点击展开
    fireEvent.click(row!);
    await waitFor(() => {
      expect(row!.getAttribute('aria-expanded')).toBe('true');
      expect(document.querySelector('.rvw-acc-diff')).not.toBeNull();
    });
  });

  it('BLOCK-29.2: row discard/file-history actions and history head tools', async () => {
    const commitLog = vi.fn(() =>
      Promise.resolve({
        ok: true,
        data: {
          commits: [
            { sha: 'a1b2c3d4e5f6', shortSha: 'a1b2c3d', author: 'tester', isoDate: '2026-08-30T10:00:00Z', subject: 'first commit' },
          ],
          count: 1,
        },
      })
    );
    const discardFile = vi.fn(() => Promise.resolve({ ok: true, data: { discarded: ['src/a.py'], deleted: false } }));
    const undoLastCommit = vi.fn(() => Promise.resolve({ ok: true, data: { undoneCommit: 'a1b2c3d4e5f6' } }));
    getBridgeMock.mockReturnValue(makeBridge({ commitLog, discardFile, undoLastCommit }));
    // happy-dom 未实现 window.confirm；vitest 5 起 spyOn 不再允许代理 undefined 属性 → 用 stubGlobal
    const confirmSpy = vi.fn(() => true);
    vi.stubGlobal('confirm', confirmSpy);

    // 行内操作按钮仅存在于 dock 手风琴
    render(
      <MemoryRouter initialEntries={['/project/p1/results']}>
        <ReviewMode variant="dock" onClose={vi.fn()} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('rvw-review-progress')).toBeTruthy();
    });

    // 1) 行内「放弃更改」→ confirm 后调用 discardFile
    fireEvent.click(screen.getByLabelText('放弃对 a.py 的更改'));
    await waitFor(() => {
      expect(discardFile).toHaveBeenCalledWith({ path: 'src/a.py' });
    });
    expect(confirmSpy).toHaveBeenCalled();

    // 2) 行内「历史」→ 按文件过滤加载
    fireEvent.click(screen.getByLabelText('查看 a.py 的历史提交'));
    await waitFor(() => {
      expect(commitLog).toHaveBeenCalledWith(expect.objectContaining({ file: 'src/a.py' }));
    });
    const filter = await screen.findByText(/文件: src\/a\.py/);
    expect(filter).toBeTruthy();

    // 3) 清除过滤 → file: null
    fireEvent.click(screen.getByLabelText('清除文件过滤'));
    await waitFor(() => {
      expect(commitLog).toHaveBeenCalledWith(expect.objectContaining({ file: null }));
    });

    // 4) BLOCK-29.6 UI-243 — 撤销上次提交入 ⋯ 溢出菜单：开菜单 → confirm 后调用 undoLastCommit
    fireEvent.click(screen.getByLabelText('更多历史操作'));
    fireEvent.click(screen.getByText('撤销上次提交'));
    await waitFor(() => {
      expect(undoLastCommit).toHaveBeenCalled();
    });
    confirmSpy.mockRestore();
  });

  it('shows the empty state when the working tree is clean', async () => {
    getBridgeMock.mockReturnValue(
      makeBridge({
        status: vi.fn(() =>
          Promise.resolve({
            ok: true,
            data: { files: [], totalFiles: 0, hasUntracked: false, hasConflict: false },
          })
        ),
        diff: vi.fn(() =>
          Promise.resolve({
            ok: true,
            data: { files: [], truncated: false, summary: { added: 0, removed: 0 } },
          })
        ),
      })
    );

    renderReview();

    await waitFor(() => {
      expect(screen.getByText('暂无工作区改动。')).not.toBeNull();
    });
  });

  it('shows the graphical empty state when no diff files exist but status has entries', async () => {
    // status 有文件但 diff 未覆盖（如纯 untracked）：右栏出现图形化空态
    getBridgeMock.mockReturnValue(
      makeBridge({
        diff: vi.fn(() =>
          Promise.resolve({
            ok: true,
            data: { files: [], truncated: false, summary: { added: 0, removed: 0 } },
          })
        ),
      })
    );

    const { container } = renderReview();

    await waitFor(() => {
      expect(container.querySelector('.rvw-empty-state')).not.toBeNull();
    });
    expect(container.querySelector('.rvw-empty-title')?.textContent).toBe('审阅');
  });

  it('UI-260/261: dock has no exit button (file-tree toggle instead); Esc still calls onClose', async () => {
    getBridgeMock.mockReturnValue(makeBridge());
    const onClose = vi.fn();

    render(
      <MemoryRouter initialEntries={['/project/p1/results']}>
        <ReviewMode variant="dock" onClose={onClose} />
      </MemoryRouter>
    );

    // dock 最右侧是文件树开合按钮，退出按钮已被替换（关面板走 tab × / Esc）
    await screen.findByLabelText('展开文件树');
    expect(screen.queryByTestId('rvw-exit-button')).toBeNull();

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('BLOCK-28.4: exit button navigates back in mode variant', async () => {
    getBridgeMock.mockReturnValue(makeBridge());
    // jsdom 的 window.history.length 恒为 1，stub 成 >1 才能走 navigate(-1) 分支
    const lengthSpy = vi.spyOn(window.history, 'length', 'get').mockReturnValue(3);
    let pathname = '';
    const LocationProbe = () => {
      const loc = useLocation();
      pathname = loc.pathname;
      return null;
    };

    render(
      <MemoryRouter initialEntries={['/project/p1/results', '/review']} initialIndex={1}>
        <LocationProbe />
        <ReviewMode />
      </MemoryRouter>
    );

    const exitBtn = await screen.findByTestId('rvw-exit-button');
    expect(pathname).toBe('/review');
    fireEvent.click(exitBtn);

    // mode 形态无 onClose，退出走历史回退（navigate(-1)）
    await waitFor(() => {
      expect(pathname).toBe('/project/p1/results');
    });
    lengthSpy.mockRestore();
  });
});

// ============================================================================
// BLOCK-53 P2 / UI-283 — 非 git 工作区一次性 git init 引导：
// 空态引导条出现 / 确认初始化调 initRepository 后 refresh 切回审阅视图 /
// 「不再提示」写一次性记忆且重挂不復现。
// ============================================================================
describe('BLOCK-53 P2 — not-git one-time git init prompt', () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  // 真实 Route 挂载：useParams 必须能解析 projectId（与生产 /project/:projectId 路由一致）。
  // 注意 hook 的 isOpen:true 挂载 effect 会叠加项目切换 effect 触发两次 refresh（既有幂等行为），
  // 所以 status mock 用状态 flag（gitReady）而非调用计数驱动。
  function renderAtProject() {
    return render(
      <MemoryRouter initialEntries={['/project/p1/results']}>
        <Routes>
          <Route path="/project/:projectId/results" element={<ReviewMode variant="dock" onClose={vi.fn()} />} />
        </Routes>
      </MemoryRouter>
    );
  }

  function makeNotGitBridge(overrides: Record<string, unknown> = {}) {
    return makeBridge({
      status: vi.fn(() =>
        Promise.resolve({ ok: false, error: 'project_workspace_not_git', message: 'not a git repo' })
      ),
      ...overrides,
    });
  }

  it('renders the one-time init prompt inside the not-git empty state', async () => {
    getBridgeMock.mockReturnValue(makeNotGitBridge());
    renderAtProject();

    expect(await screen.findByTestId('rvw-not-git')).toBeTruthy();
    expect(screen.getByTestId('git-init-prompt')).toBeTruthy();
    expect(screen.getByRole('button', { name: '初始化 git 仓库…' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '不再提示' })).toBeTruthy();
  });

  it('confirm flow → initRepository({projectId}) → refresh leaves the empty state', async () => {
    let gitReady = false;
    const initRepository = vi.fn(() => {
      gitReady = true;
      return Promise.resolve({ ok: true, data: { initialized: true, committed: true, path: '/tmp/ws' } });
    });
    getBridgeMock.mockReturnValue(
      makeNotGitBridge({
        status: vi.fn(() =>
          gitReady
            ? Promise.resolve({
                ok: true,
                data: { files: [], totalFiles: 0, hasUntracked: false, hasConflict: false },
              })
            : Promise.resolve({ ok: false, error: 'project_workspace_not_git', message: 'not a git repo' })
        ),
        initRepository,
      })
    );
    renderAtProject();

    expect(await screen.findByTestId('git-init-prompt')).toBeTruthy();

    // 内联二次确认：先展开确认行（明示将创建 .git + 初始提交），再点确认
    fireEvent.click(screen.getByRole('button', { name: '初始化 git 仓库…' }));
    // 文案里 .git 被 <code> 包裹打断文本节点，用连续片段断言
    expect(screen.getByText(/把现有全部文件作为初始提交/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '确认初始化' }));

    await waitFor(() => {
      expect(initRepository).toHaveBeenCalledWith({ projectId: 'p1' });
    });
    // init 成功 → refresh → workspaceNotGit 翻转 → 空态消失
    await waitFor(() => {
      expect(screen.queryByTestId('rvw-not-git')).toBeNull();
    });
  });

  it('dismiss writes a one-time memory and the prompt stays gone after remount', async () => {
    getBridgeMock.mockReturnValue(makeNotGitBridge());
    const { unmount } = renderAtProject();

    expect(await screen.findByTestId('git-init-prompt')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '不再提示' }));
    expect(screen.queryByTestId('git-init-prompt')).toBeNull();
    expect(window.localStorage.getItem('petri.gitinit.dismissed.p1')).toBe('1');

    unmount();
    getBridgeMock.mockReturnValue(makeNotGitBridge());
    renderAtProject();

    expect(await screen.findByTestId('rvw-not-git')).toBeTruthy();
    expect(screen.queryByTestId('git-init-prompt')).toBeNull();
  });
});
