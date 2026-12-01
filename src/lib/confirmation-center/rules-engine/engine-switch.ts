import { db } from '../../db';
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
