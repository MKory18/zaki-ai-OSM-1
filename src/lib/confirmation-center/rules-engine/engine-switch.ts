import { db } from '../../db';
import { WINBACK_NO_ANSWER_DEFAULT, type WinbackNoAnswer, type WinbackPause } from './model';
import { engineAt, readEngineDocument } from './storage';

/**
 * «IS THE NEW RULES ENGINE ON IN THIS STORE?» — THE ONE QUESTION THE PULL ADAPTER OF PHASE 2 WILL ASK (PLAN D5). Same shape as `agentFlowOn`.
 *
 * FAILS CLOSED: no store, nothing saved, a stored value this build cannot read, or any error at all → `false`, which is today's pull, byte for byte.
 * NOT CACHED, ON PURPOSE: «إطفاء» is the way back when something goes wrong, so it reaches the very next request.
 */
export async function rulesEngineOn(companyId: string, storeId: string): Promise<boolean> {
  try {
    if (!companyId || !storeId) return false;
    const { doc, unreadable } = await readEngineDocument(db, companyId, storeId);
    if (unreadable) return false;
    return engineAt(doc, Date.now()).inForce.enabled === true;
  } catch (error) {
    // The class of the failure only: nothing of a person or an order reaches the log.
    console.warn('[confirmation/rules-engine] unreadable — the pull stays as before:', error instanceof Error ? error.name : 'unknown');
    return false;
  }
}

/**
 * «IS THE WIN-BACK PULL ON IN THIS STORE?» (RE2b) — its own switch inside the engine's document (`winback.pull`), independent of the engine's `enabled`: when the new
 * queue is empty the pull may hand her a win-back order. Same pattern as `rulesEngineOn`: FAILS CLOSED, NOT CACHED — «إطفاء» reaches the very next pull.
 */
export async function winbackPullOn(companyId: string, storeId: string): Promise<boolean> {
  try {
    if (!companyId || !storeId) return false;
    const { doc, unreadable } = await readEngineDocument(db, companyId, storeId);
    if (unreadable) return false;
    return engineAt(doc, Date.now()).inForce.winback?.pull === true;
  } catch (error) {
    console.warn('[confirmation/winback-pull] unreadable — the pull stays as before:', error instanceof Error ? error.name : 'unknown');
    return false;
  }
}

/**
 * «ARE THE STORE'S NEW WIN-BACK RULES SWITCHED ON?» (RE2c) — `winback.rulesOn` in the engine document, the second half of `winbackFlowOn` (the first is the girls' flow).
 * Independent of the engine's `enabled` and of `winback.pull`. FAILS CLOSED, NOT CACHED — «إطفاء» reaches the very next job tick and the very next door.
 */
export async function winbackRulesOn(companyId: string, storeId: string): Promise<boolean> {
  try {
    if (!companyId || !storeId) return false;
    const { doc, unreadable } = await readEngineDocument(db, companyId, storeId);
    if (unreadable) return false;
    return engineAt(doc, Date.now()).inForce.winback?.rulesOn === true;
  } catch (error) {
    console.warn('[confirmation/winback-rules] unreadable — the win-back stays on the old rules:', error instanceof Error ? error.name : 'unknown');
    return false;
  }
}

export interface WinbackBucketSettings {
  noAnswer: WinbackNoAnswer;
  pause: WinbackPause | null;
  /** The stored document could not be read: the defaults stand, and nothing destructive is done on them. */
  unreadable: boolean;
}

/** The win-back bucket's own settings — «لما ما يرد» and the auto-pause. Not cached, like the switches; a database failure throws. */
export async function winbackBucketSettings(companyId: string, storeId: string): Promise<WinbackBucketSettings> {
  const { doc, unreadable } = await readEngineDocument(db, companyId, storeId);
  const winback = unreadable ? undefined : engineAt(doc, Date.now()).inForce.winback;
  return { noAnswer: winback?.noAnswer ?? WINBACK_NO_ANSWER_DEFAULT, pause: winback?.pause ?? null, unreadable };
}

/**
 * «IS THE NEW RULES EDITOR ON IN THIS STORE?» (RE3a) — `editor.enabled` in the engine's document: `/confirmation/rules` draws the new editor shell. Independent of the
 * engine's `enabled` and of every win-back switch. FAILS CLOSED, NOT CACHED — «إطفاء» reaches the very next page load: any doubt means the old page.
 */
export async function rulesEditorOn(companyId: string, storeId: string): Promise<boolean> {
  try {
    if (!companyId || !storeId) return false;
    const { doc, unreadable } = await readEngineDocument(db, companyId, storeId);
    if (unreadable) return false;
    return engineAt(doc, Date.now()).inForce.editor?.enabled === true;
  } catch (error) {
    console.warn('[confirmation/rules-editor] unreadable — the page stays the old one:', error instanceof Error ? error.name : 'unknown');
    return false;
  }
}
