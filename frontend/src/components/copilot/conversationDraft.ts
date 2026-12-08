const COMPOSER_DRAFT_PREFIX = 'petri:composer-draft:';
import { readStorage, writeStorage, removeStorage } from '@/lib/safeStorage'; // W9-11

function conversationDraftKey(projectId: string, conversationId: string | null): string {
  return `${projectId}:${conversationId || 'new'}`;
}

function storageKey(projectId: string, conversationId: string | null): string {
  return COMPOSER_DRAFT_PREFIX + conversationDraftKey(projectId, conversationId);
}

export function loadConversationDraft(projectId: string, conversationId: string | null): string {
  try {
    return readStorage(storageKey(projectId, conversationId)) || '';
  } catch {
    return '';
  }
}

export function saveConversationDraft(
  projectId: string,
  conversationId: string | null,
  text: string,
): void {
  try {
    const key = storageKey(projectId, conversationId);
    if (text) writeStorage(key, text);
    else removeStorage(key);
  } catch {
    // Ignore quota and private-mode failures; the live input remains usable.
  }
}

export function clearConversationDraft(projectId: string, conversationId: string | null): void {
  try {
    removeStorage(storageKey(projectId, conversationId));
  } catch {
    // Ignore storage availability failures.
  }
}

export function migrateConversationDraft(
  projectId: string,
  sourceConversationId: string | null,
  targetConversationId: string,
): void {
  const sourceDraft = loadConversationDraft(projectId, sourceConversationId);
  const targetDraft = loadConversationDraft(projectId, targetConversationId);
  if (sourceDraft && !targetDraft) {
    saveConversationDraft(projectId, targetConversationId, sourceDraft);
  }
  clearConversationDraft(projectId, sourceConversationId);
}
