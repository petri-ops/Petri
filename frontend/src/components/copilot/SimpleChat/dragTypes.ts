/** BLOCK-255 C17 — 会话拖拽的唯一 MIME（拖拽源与 composer 共用，避免第二套协议）。 */
export const CONVERSATION_DRAG_MIME = 'application/x-petri-conversation';

/** 与 FileTreeItem.tsx 导出的 TREE_DRAG_MIME 同值（避免反向跨层依赖）。 */
export const WORKSPACE_TREE_DRAG_MIME = 'application/x-petri-tree-item';
