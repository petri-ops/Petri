// 断点6：渲染层已收敛到 @petri/copilot-ui（真源 ../petri-copilot-ui），本文件 re-export 共享版。
// UI-818：宿主侧挂载文件引用芯片与对话正文精修 CSS Module，零改动跨仓冻结面。
import type { ReactElement } from 'react';
import chatCraftStyles from './ChatCraft.module.css';
import {
  CopilotMarkdown as BaseCopilotMarkdown,
  type CopilotMarkdownProps,
} from '../../../../vendor/copilot-ui/src/copilotMarkdown';

export type { CopilotMarkdownProps };

export function CopilotMarkdown(props: CopilotMarkdownProps): ReactElement {
  return <BaseCopilotMarkdown {...props} />;
}

// 绑定 CSS Module 导出引用，防止 Rolldown 裁切仅含 :global() 的样式模块（零额外 DOM 包裹）。
Object.defineProperty(CopilotMarkdown, 'displayName', {
  value: `CopilotMarkdown(${chatCraftStyles.craftLoaded ?? 'styled'})`,
});
