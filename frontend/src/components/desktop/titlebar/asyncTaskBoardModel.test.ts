import { describe, expect, it } from 'vitest';
import type { ConversationRunSnapshot } from '@/components/copilot/conversationRunStore/types';
import type { BackgroundProcessView } from '@/components/copilot/backgroundProcesses';
import type { ToolJob } from '@/lib/project-types';
import {
  buildAsyncTaskBoardItems,
  formatTaskElapsed,
  summarizeAsyncTaskPill,
} from './asyncTaskBoardModel';

function makeRun(overrides: Partial<ConversationRunSnapshot> = {}): ConversationRunSnapshot {
  return {
    conversationId: 'c1',
    projectId: 'p1',
    status: 'running',
    userContent: '重构文件区顶栏并补齐测试',
    userTs: '2026-12-27T08:00:00.000Z',
    assistantContent: '',
    assistantTs: '2026-12-27T08:00:01.000Z',
    assistantPending: true,
    assistantError: false,
    progressUpdates: [],
    resultEditProgress: [],
    toolActivities: [],
    pendingApproval: null,
    startedAt: 1_000_000,
    ...overrides,
  };
}

describe('asyncTaskBoardModel（UI-843）', () => {
  it('优先读取 task_todo 计算步骤序号与进度，摘要显示 进行中 · 2/5', () => {
    const todosByConv = new Map([
      ['c1', [
        { id: '1', content: '盘点现有结构', status: 'completed' as const },
        { id: '2', content: '重构顶栏组件', status: 'in_progress' as const },
        { id: '3', content: '补单元测试', status: 'pending' as const },
        { id: '4', content: '跑门禁检查', status: 'pending' as const },
        { id: '5', content: '实机截图复验', status: 'pending' as const },
      ]],
    ]);
    const items = buildAsyncTaskBoardItems({
      primaryRuns: [makeRun()],
      subAgentRuns: [],
      todosByConv,
      jobs: [],
      processes: [],
      conversationTitles: new Map([['c1', '文件区改造']]),
      activeConvId: 'c1',
      activeProjectId: 'p1',
      now: 1_025_000,
    });
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('文件区改造');
    expect(items[0].stepLabel).toBe('2/5');
    expect(items[0].currentStepText).toBe('重构顶栏组件');
    expect(items[0].completedSteps).toBe(1);
    expect(items[0].totalSteps).toBe(5);

    const summary = summarizeAsyncTaskPill(items);
    expect(summary.mode).toBe('running');
    expect(summary.pillText).toBe('进行中 · 2/5');
    expect(summary.tooltip).toContain('重构顶栏组件');
  });

  it('无 task_todo 时回退到轮次与当前运行中工具名', () => {
    const run = makeRun({
      iteration: 3,
      toolActivities: [
        { key: 'k1', name: 'workspace_read', status: 'success', actionLabel: '读取文件' },
        { key: 'k2', name: 'workspace_replace', status: 'running', actionLabel: '编辑文件' },
      ],
    });
    const items = buildAsyncTaskBoardItems({
      primaryRuns: [run],
      subAgentRuns: [],
      todosByConv: new Map(),
      jobs: [],
      processes: [],
      conversationTitles: new Map(),
      activeConvId: 'c1',
      activeProjectId: 'p1',
      now: 1_010_000,
    });
    expect(items[0].stepLabel).toBe('第 3 轮');
    expect(items[0].currentStepText).toBe('正在执行 workspace_replace');
    expect(items[0].toolSummary).toBe('共 2 个工具 · 1 运行中');
    expect(summarizeAsyncTaskPill(items).pillText).toBe('进行中 · 第 3 轮');
  });

  it('待审批置顶并聚合子代理/作业/进程，超过 30 分钟的终态自动过滤', () => {
    const now = 5_000_000;
    const oldDone = makeRun({
      conversationId: 'c-old',
      status: 'done',
      startedAt: now - 40 * 60 * 1000,
      completedAt: now - 35 * 60 * 1000,
    });
    const approvalRun = makeRun({
      conversationId: 'c-approve',
      startedAt: now - 5_000,
      pendingApproval: { ackToken: 'ack-1', toolId: 'workspace_exec', message: '确认执行删除旧缓存' },
    });
    const subRun = makeRun({
      conversationId: 'c1',
      taskId: 'sub-1',
      agentRole: '检索员',
      userContent: '检查历史引用',
      startedAt: now - 8_000,
    });
    const jobs: ToolJob[] = [
      { id: 'j-active', tool_id: 'build_report', name: '生成报告', status: 'pending', created_at: now - 3_000, project_id: 'p1', conversationId: 'c1' },
      { id: 'j-done', tool_id: 'old_job', status: 'done', created_at: now - 60 * 60 * 1000, completed_at: now - 50 * 60 * 1000 },
    ];
    const processes: BackgroundProcessView[] = [
      { processId: 'proc-1', pid: 4321, status: 'running', command: 'npm run dev', startedAtIso: new Date(now - 12_000).toISOString(), durationMs: 12_000, logTail: 'ready in 200ms' },
    ];

    const items = buildAsyncTaskBoardItems({
      primaryRuns: [oldDone, approvalRun],
      subAgentRuns: [subRun],
      todosByConv: new Map(),
      jobs,
      processes,
      conversationTitles: new Map(),
      activeConvId: 'c1',
      activeProjectId: 'p1',
      now,
    });

    expect(items.map((item) => item.id)).toEqual([
      'primary:c-approve',
      'job:j-active',
      'subagent:sub-1',
      'process:proc-1',
    ]);
    const summary = summarizeAsyncTaskPill(items);
    expect(summary.mode).toBe('approval');
    expect(summary.approvalCount).toBe(1);
    expect(summary.pillText).toBe('待确认 · 1');
  });

  it('formatTaskElapsed 按秒/分/时格式化', () => {
    expect(formatTaskElapsed(1000, 9500, 20000)).toBe('8s');
    expect(formatTaskElapsed(0, 75_000, 75_000)).toBe('1m 15s');
    expect(formatTaskElapsed(0, 3_665_000, 3_665_000)).toBe('1h 1m');
  });

  it('只去重仍在运行的任务关联作业，失败和非零退出不误报成功或取消', () => {
    const tool = { key: 't', name: 'build', toolJobId: 'j1', status: 'running' as const, actionLabel: '构建' };
    const items = buildAsyncTaskBoardItems({
      primaryRuns: [makeRun({ status: 'done', toolActivities: [tool] })],
      subAgentRuns: [makeRun({ taskId: 's', toolActivities: [{ ...tool, toolJobId: 'j2' }] })],
      jobs: ['j1', 'j2', 'j3'].map(id => ({ id, tool_id: 'build', status: id === 'j3' ? 'failed' : 'running', created_at: 999999 })),
      processes: [{ processId: 'p', command: 'check', pid: 2, status: 'exited', exitCode: 1, startedAtIso: new Date(999999).toISOString(), durationMs: 1 }],
      todosByConv: new Map(), conversationTitles: new Map(), activeConvId: 'c1', activeProjectId: 'p1', now: 1001000,
    });
    expect(items.find(i => i.id === 'job:j1')).toBeDefined();
    expect(items.find(i => i.id === 'job:j2')).toBeUndefined();
    expect(items.find(i => i.id === 'job:j3')?.currentStepText).toBe('执行失败');
    expect(items.find(i => i.id === 'process:p')?.status).toBe('error');
    expect(items.find(i => i.kind === 'primary')?.currentStepText).toBe('已完成');
  });
});
