import type { WorkspaceStorage } from '../pro/workspaces/model';

/**
 * THE EDITOR'S MODE «بسيط ⇄ محترف», PER USER (RE3a; pure) — the browser's own preference, like the pro workspaces beside it (`pro/workspaces/model`, whose `WorkspaceStorage`
 * is the storage this takes: the screen passes `localStorage`). One string under one key; no database, no server. Reading never throws and never trusts: a storage that refuses,
 * a value this build does not know — and `pro` while the pro editor is not wired — all read as `simple`.
 */
export type EditorMode = 'simple' | 'pro';

export const EDITOR_MODE_STORAGE_KEY = 'zaki.rulesEditor.mode';
export const EDITOR_MODE_AR: Record<EditorMode, string> = { simple: 'بسيط', pro: 'محترف' };

export function readEditorMode(storage: WorkspaceStorage, proWired: boolean): EditorMode {
  try {
    return proWired && storage.getItem(EDITOR_MODE_STORAGE_KEY) === 'pro' ? 'pro' : 'simple';
  } catch {
    return 'simple';
  }
}

/** False when the storage refused (full, private mode): the choice is simply not remembered. `pro` is never written while it is not wired. */
export function writeEditorMode(storage: WorkspaceStorage, mode: EditorMode, proWired: boolean): boolean {
  try {
    storage.setItem(EDITOR_MODE_STORAGE_KEY, proWired ? mode : 'simple');
    return true;
  } catch {
    return false;
  }
}
