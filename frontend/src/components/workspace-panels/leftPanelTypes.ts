import type * as React from 'react';
import type { Project } from '@/lib/project-types';
import type { ConversationSummary } from '@/components/copilot/copilotConversationsClient';
import type { WorkspaceMode } from '@/hooks/useWorkspaceRouting';

/**
 * LeftPanel 公共类型（自 LeftPanel.tsx 外迁，LARGE-FILE-OPT W2B）。
 * 由 LeftPanel.tsx 统一 re-export（原导出面不变）。
 */

export interface LeftPanelContext {
  // Layout
  width: number;
  /**
   * BLOCK-62 P1b — 列级 header：渲染为 aside 第一个子元素。aside 交叉轴 stretch
   * → header 宽 = aside 宽 = 栏宽（同一元素派生、同一次 commit → 分隔线物理一体）。
   * 未注入（测试）时零变化。
   */
  columnHeader?: React.ReactNode;

  // Project + workspace
  /** UI-341 加映三：壳层左栏在全局页（Skills/知识空间/后端等）没有当前项目；
      LeftPanel 本身不消费该字段（仅类型占位），故可选。 */
  project?: Project;
  workspacePath?: string;
  compactWorkspacePath: string;

  // Project tree
  visibleProjects: Project[];
  projectConversations: Record<string, ConversationSummary[]>;
  projectId?: string;
  conversations: ConversationSummary[];
  activeConvId: string | null;
  expandedProjects: Set<string>;

  // One-click creators
  creatingProject: boolean;
  creatingConversation: boolean;
  /** UI-304 简化版 — 点 + 直接弹原生面板创建，无需面板 UI */
  createPanel: {
    open: boolean; // 保持为 false
    error: string; // 仅用于显示错误
    onOpen: () => void | Promise<void>;
    /** UI-282 — 拖拽目录直达创建：路径已由拖拽方校验，直接走创建链 */
    onPickExternal: (path: string) => void | Promise<void>;
  };
  createConversationForProject: (projectId?: string) => void | Promise<void>;
  renameProject: (projectId: string, name: string) => Promise<boolean>;
  renameConversation: (conversationId: string, title: string) => Promise<boolean>;
  archiveProject: (projectId: string) => Promise<boolean>;
  archiveConversation: (conversationId: string) => Promise<boolean>;
  /** Fork an existing conversation and switch to the new one */
  forkConversation: (conversationId: string, title?: string) => Promise<ConversationSummary | null>;

  /** BLOCK-67 加映（UI-325）：ssh 项目「远程连接」——连通性检测 + 诚实反馈（D5 重连入口） */
  sshConnectProject: (project: Project) => void | Promise<void>;
  /** UI-327 向导①：连通性检测（返回远端 $HOME 供路径浏览起点） */
  sshConnectHost: (alias: string) => Promise<{ ok: boolean; home?: string; error?: string; retryable?: boolean }>;
  /** UI-327 向导②：浏览远端目录（仅目录条目） */
  sshListDirs: (alias: string, path: string) => Promise<{ ok: boolean; path?: string; dirs?: Array<{ name: string; path: string }>; error?: string; retryable?: boolean }>;
  /** UI-327 密码模式①：注册主机（一次性装公钥 + 写别名），密码不存储 */
  sshRegisterHost: (p: { ip: string; port: string; username: string; password: string }) => Promise<{ ok: boolean; alias?: string; error?: string }>;
  /** UI-327 向导③：在选定路径创建项目并导航（内部完成 validate + create + navigate） */
  sshCreateAt: (p: { alias: string; remotePath: string }) => Promise<{ ok: boolean; error?: string }>;

  // Workspace routing
  workspaceMode: WorkspaceMode;
  handleShowScheduled: () => void;
  /** BLOCK-156 — 插件/Skills 两入口收敛为扩展中心单入口（四货架） */
  handleShowExtensions: () => void;
  handleShowOverview: () => void;
  handleShowSettings: () => void;
  /** BLOCK-72 / UI-320 — 全局工作台页入口（知识空间/后端为设备级全局能力，非项目关联） */
  handleNavigateToKnowledge: () => void;
  // UI-366 — handleNavigateToBackend 随 /backend 页退役移除
  /** UI-328 — 左栏顶部「新建任务」：回工作台创建页（页内选本地/手输/SSH 路径） */
  handleNavigateToHome: () => void;

  // Project / conversation switching
  switchToProject: (id: string) => void;
  handleSwitchConversation: (id: string) => void;
  /** item89 attempt2：跨项目会话点击专用，preselect + 导航。 */
  switchConversationInProject: (conversationId: string, projectId: string) => void;
  toggleProjectExpand: (id: string) => void;
  handleOpenWorkspacePath: () => void | Promise<void>;

  // Desktop mode: hide conversations in sidebar (use TitleBar selector instead)
  showConversations?: boolean;
}

export interface LeftPanelProps {
  ctx: LeftPanelContext;
  /** UI-341 加映二 — 侧栏开关。false 时保持挂载、宽度收到 0（走 .leftCol 的
      width transition 平滑收起），而非卸载——卸载会让开合瞬时跳变。 */
  open?: boolean;
}

