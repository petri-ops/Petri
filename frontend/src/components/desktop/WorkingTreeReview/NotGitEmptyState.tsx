// HOST-REFACTOR-F3 — 纯行为保持拆分：原 ReviewMode.tsx 非 git 工作区诚实空态
// （含一次性「初始化 git 仓库」引导 UI-283）原样外迁；DOM/文案/样式/交互逐字不变。
import { Icon } from '@/components/icons/Icon';

export interface NotGitEmptyStateProps {
  isDock: boolean;
  gitInitDismissed: boolean;
  gitInitConfirmOpen: boolean;
  gitInitBusy: boolean;
  gitInitMessage: string | null;
  setGitInitConfirmOpen: (open: boolean) => void;
  dismissGitInitPrompt: () => void;
  handleGitInit: () => Promise<void>;
}

export function NotGitEmptyState({
  isDock,
  gitInitDismissed,
  gitInitConfirmOpen,
  gitInitBusy,
  gitInitMessage,
  setGitInitConfirmOpen,
  dismissGitInitPrompt,
  handleGitInit,
}: NotGitEmptyStateProps) {
  return (
    <div
      className={`rvw-container${isDock ? ' rvw-container--dock' : ''}`}
      role="region"
      aria-label="审阅面板"
      data-testid="rvw-not-git"
    >
      <div className="wt-empty">
        <Icon name="git-branch" size={18} />
        <p>当前项目工作区不是 git 仓库</p>
        <p>审阅基于项目工作区的 git 版本历史。该工作区尚未初始化 git 仓库，暂无可审阅的改动与历史。</p>
        {!gitInitDismissed && (
          <div className="wt-gitinit-prompt" data-testid="git-init-prompt">
            {!gitInitConfirmOpen ? (
              <div className="wt-gitinit-actions">
                <button
                  type="button"
                  className="petri-btn petri-btn--sm"
                  onClick={() => setGitInitConfirmOpen(true)}
                  disabled={gitInitBusy}
                >
                  初始化 git 仓库…
                </button>
                <button
                  type="button"
                  className="petri-btn petri-btn--ghost petri-btn--sm"
                  onClick={dismissGitInitPrompt}
                  disabled={gitInitBusy}
                >
                  不再提示
                </button>
              </div>
            ) : (
              <div className="wt-gitinit-confirm">
                <p className="wt-gitinit-confirm-lead">
                  将在当前项目工作区创建 <code>.git</code> 仓库，并把现有全部文件作为初始提交。
                </p>
                <div className="wt-gitinit-actions">
                  <button
                    type="button"
                    className="petri-btn petri-btn--sm"
                    onClick={() => void handleGitInit()}
                    disabled={gitInitBusy}
                  >
                    {gitInitBusy ? '初始化中…' : '确认初始化'}
                  </button>
                  <button
                    type="button"
                    className="petri-btn petri-btn--ghost petri-btn--sm"
                    onClick={() => setGitInitConfirmOpen(false)}
                    disabled={gitInitBusy}
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
            {gitInitMessage && (
              <p className="wt-gitinit-message" role="alert">{gitInitMessage}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
