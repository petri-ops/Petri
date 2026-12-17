import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceLoadingState, WorkspaceFatalErrorState } from './WorkspaceEarlyStates';

vi.mock('@/components/desktop/TitleBar', () => ({ TitleBar: () => <div data-testid="titlebar" /> }));

afterEach(cleanup);

describe('WorkspaceEarlyStates (HOST-REFACTOR-F2)', () => {
  it('加载态保留标题栏与提示', () => {
    render(<WorkspaceLoadingState />);
    expect(screen.getByTestId('titlebar')).toBeTruthy();
    expect(screen.getByText('加载项目中…')).toBeTruthy();
  });

  it('致命错误态呈现消息与返回入口', () => {
    render(
      <MemoryRouter>
        <WorkspaceFatalErrorState message="项目不存在或无权访问" />
      </MemoryRouter>,
    );
    expect(screen.getByText('项目不存在或无权访问')).toBeTruthy();
    expect(screen.getByText('← 返回工作台').closest('a')?.getAttribute('href')).toBe('/');
  });
});
