import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  deriveSourceLabel,
  formatToolDuration,
  formatToolSideEffects,
  mergeToolCallActivity,
  mergeToolResultActivity,
  restoreToolActivities,
  summarizeToolCall,
  TOOL_ACTIVITY_ICONS,
} from './toolActivity';

const structuredResult = {
  name: 'run_tool',
  summary: '错误: read_only',
  toolResult: {
    contractVersion: '1.0.0',
    traceId: 'trace_1',
    callId: 'call_1',
    tool: 'run_tool',
    status: 'denied' as const,
    terminationReason: 'read_only',
    durationMs: 12.4,
    truncated: true,
    sideEffects: {
      type: 'none' as const,
      riskTier: 'R0' as const,
      resources: [],
    },
  },
};

describe('tool activity projection', () => {
  it('updates by callId and does not downgrade a terminal replay', () => {
    const call = { name: 'run_tool', args: {}, traceId: 'trace_1', callId: 'call_1', iteration: 2 };
    const running = mergeToolCallActivity([], call);
    expect(running).toHaveLength(1);
    expect(running[0].status).toBe('running');

    const denied = mergeToolResultActivity(running, { ...structuredResult, iteration: 2 });
    expect(denied).toHaveLength(1);
    expect(denied[0]).toMatchObject({
      key: 'call_1',
      status: 'denied',
      terminationReason: 'read_only',
      durationMs: 12.4,
      truncated: true,
      iteration: 2,
    });

    expect(mergeToolCallActivity(denied, call)).toBe(denied);
    expect(mergeToolResultActivity(denied, structuredResult)).toHaveLength(1);
  });

  it('keeps successful bounded results distinct from tool failures', () => {
    const running = mergeToolCallActivity([], {
      name: 'workspace_list',
      args: { path: 'data' },
      traceId: 'trace_summary',
      callId: 'call_summary',
    });
    const summarized = mergeToolResultActivity(running, {
      name: 'workspace_list',
      summary: 'ok',
      toolResult: {
        contractVersion: '1.0.0',
        traceId: 'trace_summary',
        callId: 'call_summary',
        tool: 'workspace_list',
        status: 'success',
        terminationReason: 'success',
        durationMs: 5,
        sourceTruncated: true,
        previewTruncated: true,
        truncated: true,
        sideEffects: { type: 'none', riskTier: 'R0', resources: [] },
      },
    });

    expect(summarized[0]).toMatchObject({
      status: 'success',
      sourceTruncated: true,
      previewTruncated: true,
      truncated: true,
    });
  });

  it('correlates legacy results with the newest same-name running call', () => {
    let activities = mergeToolCallActivity([], { name: 'query', args: {} });
    activities = mergeToolResultActivity(activities, { name: 'query', summary: 'ok' });
    activities = mergeToolCallActivity(activities, { name: 'query', args: {} });

    expect(activities).toHaveLength(2);
    expect(activities.map((item) => item.status)).toEqual(['success', 'running']);

    activities = mergeToolResultActivity(activities, {
      name: 'query',
      summary: '错误: handler_error',
    });
    expect(activities.map((item) => item.status)).toEqual(['success', 'error']);
  });

  it('keeps an approval-only result waiting instead of marking it completed', () => {
    const running = mergeToolCallActivity([], {
      name: 'run_tool',
      args: {},
      traceId: 'trace_approval',
      callId: 'call_approval',
    });
    const waiting = mergeToolResultActivity(running, {
      name: 'run_tool',
      summary: 'ok',
      needApproval: true,
      toolResult: {
        contractVersion: '1.0.0',
        traceId: 'trace_approval',
        callId: 'call_approval',
        tool: 'run_tool',
        status: 'success',
        terminationReason: 'approval_required',
        durationMs: 3,
        truncated: false,
        sideEffects: {
          type: 'state-write',
          riskTier: 'R1',
          resources: ['tool_job'],
        },
      },
    });

    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({
      status: 'awaiting_confirmation',
      terminationReason: 'approval_required',
      sideEffects: { type: 'state-write', resources: ['tool_job'] },
    });
  });

  it('formats duration and side-effect summaries for the activity card', () => {
    expect(formatToolDuration(42.4)).toBe('42 ms');
    expect(formatToolDuration(1450)).toBe('1.4 s');
    expect(formatToolDuration(329_000)).toBe('5m 29s');
    expect(formatToolDuration(undefined)).toBeNull();
    expect(formatToolSideEffects({
      type: 'state-write',
      riskTier: 'R1',
      resources: ['tool_job'],
    })).toBe('state-write · R1 · tool_job');
    expect(formatToolSideEffects(structuredResult.toolResult.sideEffects)).toBeNull();
    expect(formatToolSideEffects({ type: 'none', riskTier: 'R0', resources: [] }))
      .toBeNull();
  });

  it('restores bounded activity metadata from conversation history', () => {
    expect(restoreToolActivities([{
      key: 'call_history',
      name: 'workspace_read',
      status: 'success',
      durationMs: 18,
      actionLabel: '已读取',
      actionDetail: 'README.md',
    }])).toEqual([expect.objectContaining({
      key: 'call_history',
      name: 'workspace_read',
      status: 'success',
      durationMs: 18,
      actionDetail: 'README.md',
    })]);
    expect(restoreToolActivities([{ name: 'workspace_read', status: 'unknown' }])).toEqual([]);
  });

  it('BLOCK-34 P2: restores the backend tool-activity recorder snapshot shape without drops', () => {
    // 后端 createToolActivityRecorder.recordResult 的持久化形状（summary +
    // actionLabel/actionDetail + callId/iteration + 截断标记）。恢复链路必须
    // 不丢项，否则历史会话的工具 chip 将整体消失（BLOCK-34 根因的展示面）。
    const persisted = [{
      key: 'call_bg',
      callId: 'call_bg',
      traceId: 'trace_bg',
      iteration: 2,
      name: 'workspace_exec_background',
      status: 'success',
      durationMs: 120,
      truncated: true,
      summary: '启动 node server.js（后台）',
      actionLabel: '已运行',
      actionDetail: 'node server.js',
      sideEffects: { type: 'none', riskTier: 'R0', resources: [] },
    }];
    expect(restoreToolActivities(persisted)).toEqual([expect.objectContaining({
      key: 'call_bg',
      callId: 'call_bg',
      iteration: 2,
      name: 'workspace_exec_background',
      status: 'success',
      durationMs: 120,
      truncated: true,
      summary: '启动 node server.js（后台）',
      actionLabel: '已运行',
      actionDetail: 'node server.js',
      sideEffects: { type: 'none', riskTier: 'R0', resources: [] },
    })]);
  });

  it('projects safe Codex-style activity details without exposing write content', () => {
    expect(summarizeToolCall('workspace_exec', { command: 'pwd' }))
      .toEqual({ actionLabel: '已运行', actionDetail: 'pwd' });
    expect(summarizeToolCall('workspace_read', { path: 'scripts/dev-electron.js', startLine: 1 }))
      .toEqual({ actionLabel: '已读取', actionDetail: 'scripts/dev-electron.js · 第 1 行起' });
    expect(summarizeToolCall('workspace_write', {
      path: 'notes.txt',
      content: 'Authorization: secret-value',
    })).toEqual({ actionLabel: '已写入', actionDetail: 'notes.txt' });
  });

  // UI-437 v5.18 — 工具动词/图标注册表：与 test/fixtures/tool-activity-labels.json
  // 逐工具一致（该 fixture 同时钉住后端 tool-events.js 侧，双端同构由其保证）
  it('UI-437 v5.18 工具注册表：动词+图标与 fixture 全量一致', () => {
    // vitest 的 import.meta.url 非 file 协议，用 cwd 候选定位（cwd=frontend 或仓库根）
    const fixturePath = [
      path.resolve(process.cwd(), 'test/fixtures/tool-activity-labels.json'),
      path.resolve(process.cwd(), '../test/fixtures/tool-activity-labels.json'),
    ].find((p) => existsSync(p));
    expect(fixturePath, 'fixture 未找到').toBeTruthy();
    const fixture = JSON.parse(readFileSync(fixturePath!, 'utf8')) as Record<string, { label: string; icon: string }>;
    const tools = Object.keys(fixture);
    expect(tools.length).toBeGreaterThanOrEqual(71);
    for (const name of tools) {
      expect(summarizeToolCall(name).actionLabel, name).toBe(fixture[name].label);
      expect(TOOL_ACTIVITY_ICONS[name], name).toBe(fixture[name].icon);
    }
    // 未登记（MCP/插件动态工具）保持「已调用 name（参数摘要）」兜底
    expect(summarizeToolCall('mcp__ext__lookup', { q: 'x' }))
      .toEqual({ actionLabel: '已调用', actionDetail: 'mcp__ext__lookup（q=x）' });
  });

  // BLOCK-59 P4 — agent 管理工具结果携带 agentId → 活动行「详情窗」入口数据面
  it('extracts agentRunId from agent-management tool results only', () => {
    const spawnResult = {
      name: 'spawn_agent',
      summary: '已派生子 agent',
      toolResult: {
        contractVersion: '1.0.0',
        traceId: 'trace_sp',
        callId: 'call_sp',
        tool: 'spawn_agent',
        status: 'success' as const,
        terminationReason: 'completed',
        durationMs: 5,
        truncated: false,
        sideEffects: { type: 'state-write' as const, riskTier: 'R2' as const, resources: [] },
        data: { ok: true, agentId: 'task-child-1' },
      },
    };
    const items = mergeToolResultActivity([], spawnResult);
    expect(items[0].agentRunId).toBe('task-child-1');

    // 非 agent 工具不提取（run_tool 的 data 不进 agentRunId）
    const runTool = {
      name: 'run_tool',
      summary: '完成',
      toolResult: {
        ...spawnResult.toolResult,
        traceId: 'trace_rt',
        callId: 'call_rt',
        tool: 'run_tool',
        data: { agentId: 'not-an-agent' },
      },
    };
    expect(mergeToolResultActivity([], runTool)[0].agentRunId).toBeUndefined();

    // wait_agent 结果同样携带 agentId
    const waitResult = {
      ...spawnResult,
      name: 'wait_agent',
      toolResult: {
        ...spawnResult.toolResult,
        traceId: 'trace_w',
        callId: 'call_w',
        tool: 'wait_agent',
      },
    };
    expect(mergeToolResultActivity([], waitResult)[0].agentRunId).toBe('task-child-1');
  });
});

// UI-315 — exec 工具原生终端块：命令捕获 + 流式输出累积 + 持久化往返
import {
  EXEC_TOOL_NAMES,
  mergeToolOutputActivity,
} from './toolActivity';

describe('exec terminal block (UI-315)', () => {
  it('captures the full command from workspace_exec tool_call args', () => {
    const activities = mergeToolCallActivity([], {
      name: 'workspace_exec',
      callId: 'call_exec_1',
      args: { command: 'sed -n \'1,5p\' data/counts.csv | head -3' },
    });
    expect(activities[0]?.command).toBe('sed -n \'1,5p\' data/counts.csv | head -3');
    expect(activities[0]?.actionLabel).toBe('已运行');
  });

  it('does not capture command for non-exec tools', () => {
    const activities = mergeToolCallActivity([], {
      name: 'workspace_read',
      callId: 'call_read_1',
      args: { path: 'data/counts.csv' },
    });
    expect(activities[0]?.command).toBeUndefined();
    expect(EXEC_TOOL_NAMES.has('workspace_read')).toBe(false);
  });

  it('accumulates streamed output into the tail and marks truncation', () => {
    let items = mergeToolCallActivity([], {
      name: 'workspace_exec',
      callId: 'call_exec_2',
      args: { command: 'grep -c "x" file.txt' },
    });
    items = mergeToolOutputActivity(items, {
      name: 'workspace_exec',
      callId: 'call_exec_2',
      text: 'line one\n',
    });
    items = mergeToolOutputActivity(items, {
      name: 'workspace_exec',
      callId: 'call_exec_2',
      text: 'line two\n',
      truncated: true,
    });
    expect(items[0]?.output?.tail).toBe('line one\nline two\n');
    expect(items[0]?.output?.truncated).toBe(true);
  });

  it('restores command and bounded output from persisted meta (round-trip)', () => {
    const restored = restoreToolActivities([
      {
        key: 'call_exec_3',
        callId: 'call_exec_3',
        name: 'workspace_exec',
        status: 'success',
        command: 'grep -rn "pattern" src/',
        output: { tail: 'src/a.ts:1\nsrc/b.ts:2\n', truncated: false },
      },
    ]);
    expect(restored[0]?.command).toBe('grep -rn "pattern" src/');
    expect(restored[0]?.output?.tail).toBe('src/a.ts:1\nsrc/b.ts:2\n');

    const oversized = restoreToolActivities([
      {
        name: 'workspace_exec',
        status: 'success',
        command: 'x'.repeat(800),
        output: { tail: 'y'.repeat(5000), truncated: false },
      },
    ]);
    expect((oversized[0]?.command || '').length).toBeLessThanOrEqual(400);
    expect((oversized[0]?.output?.tail || '').length).toBeLessThanOrEqual(2000);
  });

  it('result merge preserves the live-accumulated output tail', () => {
    let items = mergeToolCallActivity([], {
      name: 'workspace_exec',
      callId: 'call_exec_4',
      args: { command: 'pwd' },
    });
    items = mergeToolOutputActivity(items, {
      name: 'workspace_exec',
      callId: 'call_exec_4',
      text: '/project/root\n',
    });
    items = mergeToolResultActivity(items, {
      name: 'workspace_exec',
      summary: 'ok',
      toolResult: {
        callId: 'call_exec_4',
        tool: 'workspace_exec',
        status: 'success',
        durationMs: 120,
      },
    } as never);
    expect(items[0]?.output?.tail).toBe('/project/root\n');
    expect(items[0]?.status).toBe('success');
  });
});

describe('UI-382/UI-384 — 持久化快照回程保留 agentRunId 与输出尾部', () => {
  it('restoreToolActivities 保留 agentRunId 与 output.tail（重建后内联实况卡数据源）', () => {
    const persisted = [{
      key: 'call_spawn_1',
      callId: 'call_spawn_1',
      name: 'spawn_agent',
      status: 'success',
      durationMs: 3,
      actionLabel: '已调用',
      actionDetail: 'spawn_agent',
      agentRunId: 'task-child-9',
    }];
    expect(restoreToolActivities(persisted)).toEqual([expect.objectContaining({
      name: 'spawn_agent',
      agentRunId: 'task-child-9',
    })]);

    const persistedRead = [{
      key: 'call_read_1',
      callId: 'call_read_1',
      name: 'workspace_read',
      status: 'success',
      durationMs: 6,
      actionLabel: '已读取',
      actionDetail: 'datasets/raw/b.txt',
      output: { tail: '[读取 datasets/raw/b.txt · 第 1-1 行 / 共 1 行]\nblock89 move me', truncated: false },
    }];
    const restoredRead = restoreToolActivities(persistedRead);
    expect(restoredRead).toHaveLength(1);
    expect(restoredRead[0]).toMatchObject({ name: 'workspace_read' });
    expect(restoredRead[0].output?.tail).toContain('block89 move me');
    expect(restoredRead[0].output?.truncated).toBe(false);
  });
});

// BLOCK-247（Q2b）— 联网来源标签派生：只取主机名，不取正文（来源要可核，内容看「返回」详情）
describe('BLOCK-247 联网来源标签派生', () => {
  it('web_fetch 取顶层 source 主机名', () => {
    expect(deriveSourceLabel('web_fetch', { source: 'wiki.example.org' })).toBe('wiki.example.org');
  });

  it('web_search 取 results[].source，去重且最多 3 个', () => {
    expect(deriveSourceLabel('web_search', {
      results: [
        { source: 'wiki.example.org' },
        { source: 'notes.example.net' },
        { source: 'wiki.example.org' },
        { source: 'third.example.com' },
        { source: 'fourth.example.com' },
      ],
    })).toBe('wiki.example.org、notes.example.net、third.example.com');
  });

  it('非联网工具或无来源时返回 undefined（不硬造来源）', () => {
    expect(deriveSourceLabel('workspace_read', { source: 'x' })).toBeUndefined();
    expect(deriveSourceLabel('web_search', { results: [] })).toBeUndefined();
    expect(deriveSourceLabel('web_fetch', {})).toBeUndefined();
    expect(deriveSourceLabel('web_fetch', null)).toBeUndefined();
  });

  it('历史恢复：旧记录无 sourceLabel 时按 resultData 重新派生；落库字段优先', () => {
    const restored = restoreToolActivities([{
      key: 'call_web_old',
      name: 'web_search',
      status: 'success',
      actionLabel: '已检索',
      resultData: { results: [{ source: 'wiki.example.org' }, { source: 'notes.example.net' }] },
    }]);
    expect(restored[0].sourceLabel).toBe('wiki.example.org、notes.example.net');

    const withLabel = restoreToolActivities([{
      key: 'call_web_new',
      name: 'web_search',
      status: 'success',
      actionLabel: '已检索',
      sourceLabel: 'audit.example.org',
      resultData: { results: [{ source: 'wiki.example.org' }] },
    }]);
    expect(withLabel[0].sourceLabel).toBe('audit.example.org');
  });
});

describe('BLOCK-342 切片6交接 svg_edit propose → petri:svg-proposal 派发', () => {
  const captured: Array<CustomEvent> = [];
  const listener = (e: Event) => captured.push(e as CustomEvent);

  const resultEvent = (overrides: Record<string, unknown> = {}, callId = 'call-1') => ({
    name: 'svg_edit',
    toolJobId: 'job-1',
    toolResult: {
      tool: 'svg_edit',
      callId,
      ok: true,
      data: {
        propose: true,
        filePath: 'scenes/plot.svg',
        beforeSha256: 'aaaaaaaaaaaaaaaa',
        previewMarkup: '<svg xmlns="http://www.w3.org/2000/svg"><rect id="box" fill="#770000"/></svg>',
        ops: [{ op: 'set_attr', target: { id: 'box' }, name: 'fill', value: '#770000' }],
        ...overrides,
      },
    },
  }) as never;

  it('实时 svg_edit propose 结果派发 petri:svg-proposal（载荷含 path/previewMarkup/ops）', () => {
    window.addEventListener('petri:svg-proposal', listener);
    try {
      captured.length = 0;
      mergeToolResultActivity([], resultEvent({}, 'dedup-a'));
      expect(captured).toHaveLength(1);
      const detail = captured[0].detail as { path: string; previewMarkup: string; ops: unknown[]; source: string };
      expect(detail.path).toBe('scenes/plot.svg');
      expect(detail.previewMarkup).toContain('#770000');
      expect(detail.ops).toHaveLength(1);
      expect(detail.source).toBe('chat:svg_edit');
    } finally {
      window.removeEventListener('petri:svg-proposal', listener);
    }
  });

  it('callId 去重：同一结果二次 merge 不重复派发（独立 callId 隔离其他用例）', () => {
    window.addEventListener('petri:svg-proposal', listener);
    try {
      captured.length = 0;
      const items = mergeToolResultActivity([], resultEvent({}, 'dedup-b'));
      mergeToolResultActivity(items, resultEvent({}, 'dedup-b'));
      expect(captured).toHaveLength(1);
    } finally {
      window.removeEventListener('petri:svg-proposal', listener);
    }
  });

  it('apply 结果 / 空预览 / 空 ops / 非 svg_edit 一律不派发', () => {
    window.addEventListener('petri:svg-proposal', listener);
    try {
      captured.length = 0;
      mergeToolResultActivity([], resultEvent({ propose: false }, 'neg-1'));
      mergeToolResultActivity([], resultEvent({ previewMarkup: '' }, 'neg-2'));
      mergeToolResultActivity([], resultEvent({ ops: [] }, 'neg-3'));
      mergeToolResultActivity([], {
        name: 'read_file',
        toolJobId: 'job-2',
        toolResult: {
          tool: 'read_file',
          callId: 'neg-4',
          ok: true,
          data: {
            propose: true,
            filePath: 'scenes/plot.svg',
            previewMarkup: '<svg/>',
            ops: [{ op: 'set_attr', target: { id: 'box' }, name: 'fill', value: '#770000' }],
          },
        },
      } as never);
      expect(captured).toHaveLength(0);
    } finally {
      window.removeEventListener('petri:svg-proposal', listener);
    }
  });
});

describe('BLOCK-344 P3 — model3d_propose → petri:model3d-proposal 派发', () => {
  const captured: Array<CustomEvent> = [];
  const listener = (e: Event) => captured.push(e as CustomEvent);

  const resultEvent = (overrides: Record<string, unknown> = {}, callId = 'm3d-1') => ({
    name: 'model3d_propose',
    toolJobId: 'm3d-job',
    toolResult: {
      tool: 'model3d_propose',
      callId,
      ok: true,
      data: {
        proposal: true,
        path: 'model3d/scene.scene3d.json',
        scene: { version: 'scene3d/v1', nodes: [{ id: 'n1' }] },
        operations: [{ op: 'set_parameter', name: 'w', value: 120 }],
        beforeHash: 'bbbbbbbbbbbbbbbb',
        afterHash: 'cccccccccccccccc',
        ...overrides,
      },
    },
  }) as never;

  it('实时 model3d_propose 结果派发 petri:model3d-proposal（载荷含 path/scene/ops/双哈希）', () => {
    window.addEventListener('petri:model3d-proposal', listener);
    try {
      captured.length = 0;
      mergeToolResultActivity([], resultEvent({}, 'm3d-first'));
      expect(captured).toHaveLength(1);
      const detail = captured[0].detail as { path: string; scene: unknown; operations: unknown[]; beforeHash: string; source: string };
      expect(detail.path).toBe('model3d/scene.scene3d.json');
      expect(detail.operations).toHaveLength(1);
      expect(detail.beforeHash).toBe('bbbbbbbbbbbbbbbb');
      expect(detail.source).toBe('chat:model3d_propose');
    } finally {
      window.removeEventListener('petri:model3d-proposal', listener);
    }
  });

  it('callId 去重：同结果二次 merge 不重复派发（独立 callId 隔离其他用例）', () => {
    window.addEventListener('petri:model3d-proposal', listener);
    try {
      captured.length = 0;
      const items = mergeToolResultActivity([], resultEvent({}, 'm3d-dedup'));
      mergeToolResultActivity(items, resultEvent({}, 'm3d-dedup'));
      expect(captured).toHaveLength(1);
    } finally {
      window.removeEventListener('petri:model3d-proposal', listener);
    }
  });

  it('空 ops / 非 proposal / 非 model3d_propose 一律不派发', () => {
    window.addEventListener('petri:model3d-proposal', listener);
    try {
      captured.length = 0;
      mergeToolResultActivity([], resultEvent({ operations: [] }, 'm3d-neg-1'));
      mergeToolResultActivity([], resultEvent({ proposal: false }, 'm3d-neg-2'));
      mergeToolResultActivity([], {
        name: 'read_file',
        toolJobId: 'j',
        toolResult: { tool: 'read_file', callId: 'm3d-neg-3', ok: true, data: { proposal: true, operations: [{ op: 'x' }] } },
      } as never);
      expect(captured).toHaveLength(0);
    } finally {
      window.removeEventListener('petri:model3d-proposal', listener);
    }
  });
});
