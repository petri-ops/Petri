import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// UI-819（owner 裁决「取消吧」）：移除主对话用户头像与 Agent Logo，回归纯粹文档流。
vi.mock('../copilotMarkdown', () => ({
  CopilotMarkdown: vi.fn((props: { text: string }) => (
    <div data-testid="md-probe">{props.text}</div>
  )),
}));

import { SimpleChatMessageRow } from './SimpleChatMessageRow';
import type { SimpleChatMessageRowProps } from './SimpleChatMessageRow';

function baseProps(role: 'user' | 'assistant'): SimpleChatMessageRowProps {
  return {
    m: { role, content: 'hello world' },
    messageKey: `${role}-1`,
    isTopicShiftStart: false,
    topicShiftReason: '',
    segments: [],
    streaming: false,
    settledContext: null,
    resolveNonce: 0,
    extraRenderersFlag: false,
    conversationId: 'conv-1',
    projectId: 'proj-1',
    copiedMessageKey: null,
    forkingAtIndex: null,
    forkAbsoluteIndex: 0,
    summaryRetryState: {},
    summaryRetryErrors: {},
    summaryRetryAttempts: {},
    summaryRetryCooldownUntil: {},
    cooldownNow: 1_000,
    maxSummaryRetries: 2,
    formatError: (error) => ({
      code: 'UNKNOWN',
      userMessage: String(error),
      severity: 'error',
      showDetails: false,
    }),
    getTechnicalDetails: () => undefined,
    onFileReferenceClick: vi.fn(),
    onCopyMessage: vi.fn(),
    onRegenerate: vi.fn(),
    onForkAt: vi.fn(),
    onRetrySummary: vi.fn(),
  };
}

afterEach(() => cleanup());

describe('SimpleChatMessageRow 去头像极简布局（UI-819）', () => {
  it('assistant 行不再渲染头像或品牌 PNG Logo', () => {
    const { container, getByTestId } = render(<SimpleChatMessageRow {...baseProps('assistant')} />);
    expect(container.querySelector('.sc-msg-assistant .sc-msg-avatar')).toBeNull();
    expect(container.querySelector('img.sc-msg-avatar-logo')).toBeNull();
    expect(getByTestId('md-probe').textContent).toBe('hello world');
  });

  it('user 行不再渲染头像或品牌 PNG Logo', () => {
    const { container, getByTestId } = render(<SimpleChatMessageRow {...baseProps('user')} />);
    expect(container.querySelector('.sc-msg-user .sc-msg-avatar')).toBeNull();
    expect(container.querySelector('img.sc-msg-avatar-logo')).toBeNull();
    expect(getByTestId('md-probe').textContent).toBe('hello world');
  });
});
