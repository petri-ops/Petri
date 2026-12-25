// LoopStatusPanel 契约 — UI-437 v5.17
// completed 态不渲染（与时间线运行摘要行/回答正文三重冗余，用户裁决取消）；
// 运行/阻断态保留（实时反馈与失败可见性是本面板的真实价值）。
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

afterEach(() => cleanup());

import { LoopStatusPanel } from './LoopStatusPanel';
import type { ConversationLoopState } from '../conversationRunStore/types';

function mkLoop(overrides: Partial<ConversationLoopState>): ConversationLoopState {
  return {
    loopRunId: 'loop-1',
    phase: 'completed',
    recoveryRequired: false,
    iterations: [],
    ...overrides,
  };
}

describe('LoopStatusPanel（UI-437 v5.17）', () => {
  it('completed 态不渲染：无「已完成」条', () => {
    const { container } = render(
      <LoopStatusPanel
        loop={mkLoop({
          lastDecision: 'complete',
          latestConclusion: '已根据真实工具与产物状态完成本轮交付。',
        })}
        pending={false}
      />
    );
    expect(container.querySelector('.sc-loop-panel')).toBeNull();
    expect(screen.queryByText('已完成')).toBeNull();
  });

  it('running 态使用动态 SVG 图标直显最新结论，省略重复「执行中」与轮次', () => {
    const { container } = render(
      <LoopStatusPanel
        loop={mkLoop({
          phase: 'started',
          lastDecision: 'continue',
          latestConclusion: '工具执行中（1 个运行中）。继续监控。',
          iterations: [{
            iterationId: 'it-1', sequence: 1, decision: 'continue', status: 'running',
            publicConclusion: '工具执行中（1 个运行中）。继续监控。',
          }],
        } as Partial<ConversationLoopState>)}
        pending={false}
      />
    );
    expect(screen.getByTestId('loop-running-spinner').getAttribute('aria-label')).toBe('执行中');
    expect(container.querySelector('.sc-loop-status-label')).toBeNull();
    expect(container.querySelector('.sc-loop-attempts')).toBeNull();
    expect(container.querySelector('.sc-loop-latest')?.textContent).toBe('工具执行中（1 个运行中）。');
  });

  it('blocked 态保留：失败可见（已阻断 + 轮次 + 结论）', () => {
    const { container } = render(
      <LoopStatusPanel
        loop={mkLoop({
          phase: 'blocked',
          lastDecision: 'block',
          latestConclusion: '检测到假成功：任务失败但产生了文件（1 个）。',
          iterations: [{
            iterationId: 'it-1', sequence: 1, decision: 'block', status: 'blocked',
            publicConclusion: '检测到假成功：任务失败但产生了文件（1 个）。',
          }],
        } as Partial<ConversationLoopState>)}
        pending={false}
      />
    );
    expect(screen.getByText('已阻断')).toBeTruthy();
    expect(container.querySelector('.sc-loop-attempts')?.textContent).toContain('1 轮');
  });

  it('过滤模板套话并对相邻重复结论去重，latestConclusion 回退最近真实说明', () => {
    const { container } = render(
      <LoopStatusPanel
        loop={mkLoop({
          phase: 'started',
          lastDecision: 'continue',
          latestConclusion: '本阶段已完成 3 项操作，继续推进。',
          iterations: [
            { iterationId: 'it-1', sequence: 1, decision: 'continue', status: 'running', publicConclusion: '先定位图标来源。' },
            { iterationId: 'it-2', sequence: 2, decision: 'continue', status: 'running', publicConclusion: '本阶段已完成 3 项操作，继续推进。' },
            { iterationId: 'it-3', sequence: 3, decision: 'continue', status: 'running', publicConclusion: '本阶段已完成 3 项操作，继续推进。' },
            { iterationId: 'it-4', sequence: 4, decision: 'continue', status: 'running', publicConclusion: '先定位图标来源。' },
          ],
        } as Partial<ConversationLoopState>)}
        pending={false}
      />
    );
    expect(container.querySelector('.sc-loop-latest')?.textContent).toContain('先定位图标来源。');
    expect(container.textContent).not.toContain('本阶段已完成 3 项操作');
    fireEvent.click(within(container).getByRole('button', { name: '展开循环详情' }));
    expect(container.querySelectorAll('.sc-loop-iteration')).toHaveLength(1);
    expect(container.querySelector('.sc-loop-iteration-decision')).toBeNull();
    expect(container.textContent).not.toContain('继续');
  });

  it('全为模板套话时不展示废话也不暴露无意义的展开态', () => {
    const { container } = render(
      <LoopStatusPanel
        loop={mkLoop({
          phase: 'started',
          lastDecision: 'continue',
          latestConclusion: '本阶段已完成 2 项操作，继续推进。',
          iterations: [
            { iterationId: 'it-1', sequence: 1, decision: 'continue', status: 'running', publicConclusion: '本阶段已完成 2 项操作，继续推进。' },
          ],
        } as Partial<ConversationLoopState>)}
        pending={false}
      />
    );
    expect(container.querySelector('.sc-loop-latest')).toBeNull();
    expect(container.querySelector('.sc-loop-status-label')?.textContent).toBe('处理中');
    expect(screen.getByTestId('loop-running-spinner')).toBeTruthy();
    expect(container.querySelector('.sc-loop-summary')?.getAttribute('aria-expanded')).toBeNull();
  });
});
