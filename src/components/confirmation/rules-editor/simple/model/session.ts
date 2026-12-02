import type { GuardState } from '@/lib/confirmation-center/rules-engine/guard';
import { canRedo as historyCanRedo, canUndo as historyCanUndo, createHistory, edit, isDirty as historyIsDirty, markSaved as historyMarkSaved, presentOf, redo, undo, type History, type TravelOutcome } from '@/components/confirmation/rules-editor/pro/history';
import { runOp, type LibraryOp } from './library';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE SIMPLE EDITOR'S UNDO (RE3b; pure): the pro editor's history (`pro/history`, imported as it is) holding the saved rules and their assignments.
 *
 * `perform` runs a library operation, and what the engine accepted becomes ONE step of the history (a move is one step, not two) — recorded as a restore of the very state
 * the engine returned, which the history sends through `applyChange` again. A refusal is the engine's sentence and the history is the same object.
 * ═══════════════════════════════════════════════════════════════════════
 */

export interface Session {
  history: History;
}

export type StepResult = { ok: true; session: Session; line: string } | { ok: false; sentence: string };

export const createSession = (baseline: GuardState): Session => ({ history: createHistory(baseline) });
export const stateOf = (s: Session): GuardState => presentOf(s.history);
export const canUndo = (s: Session): boolean => historyCanUndo(s.history);
export const canRedo = (s: Session): boolean => historyCanRedo(s.history);
export const isDirty = (s: Session): boolean => historyIsDirty(s.history);
export const markSaved = (s: Session): Session => ({ history: historyMarkSaved(s.history) });

/** `at`: the clock in milliseconds, given by the caller. */
export function perform(s: Session, op: LibraryOp, at: number): StepResult {
  const out = runOp(stateOf(s), op);
  if (!out.ok) return out;
  const res = edit(s.history, { kind: 'RESTORE', document: out.state.document, pending: out.state.pending }, { at });
  return res.ok ? { ok: true, session: { history: res.history }, line: out.line } : { ok: false, sentence: res.conflicts[0]?.messageAr ?? 'ما انحفظ التغيير' };
}

const travelled = (s: Session, r: TravelOutcome, nothingAr: string): StepResult =>
  r.ok ? { ok: true, session: { history: r.history }, line: 'تم' } : { ok: false, sentence: r.conflicts[0]?.messageAr ?? nothingAr };

export const undoStep = (s: Session): StepResult => travelled(s, undo(s.history), 'ما في شي أتراجع عنه');
export const redoStep = (s: Session): StepResult => travelled(s, redo(s.history), 'ما في شي أعيده');
