import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// 品牌头像契约：assistant 侧使用真实品牌 PNG（.sc-msg-avatar-logo），
// 不再渲染线性 N 缩略 mark；用户侧保持 Icon(user) 不变。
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

describe('SimpleChatMessageRow 品牌头像', () => {
  it('assistant 行渲染品牌 PNG 头像，不含线性 petri 图标', () => {
    const { container } = render(<SimpleChatMessageRow {...baseProps('assistant')} />);
    const avatar = container.querySelector('.sc-msg-assistant .sc-msg-avatar');
    const logo = avatar?.querySelector('img.sc-msg-avatar-logo');
    expect(logo).not.toBeNull();
    expect(logo?.getAttribute('alt')).toBe('Petri');
    expect(logo?.getAttribute('width')).toBe('20');
    expect(avatar?.querySelector('svg')).toBeNull();
  });

  it('user 行不渲染品牌 PNG 头像', () => {
    const { container } = render(<SimpleChatMessageRow {...baseProps('user')} />);
    const avatar = container.querySelector('.sc-msg-user .sc-msg-avatar');
    expect(avatar?.querySelector('img.sc-msg-avatar-logo')).toBeNull();
    expect(avatar?.querySelector('svg')).not.toBeNull();
  });
});
