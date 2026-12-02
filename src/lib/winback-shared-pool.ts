import { db } from './db';
import { winbackFlowOn } from './winback-flow-gate';
import { engineAt, readEngineDocument } from './confirmation-center/rules-engine/storage';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * «IS THE SHARED WIN-BACK POOL ON IN THIS STORE?» (RE2d) — `winback.sharedPool` in the engine's document, AND the store's win-back rules acting (`winbackFlowOn`).
 *
 * ON: the orders the auto-drop raises are nobody's — they wait in the pool the win-back pull reads (`winbackPoolWhere`) — and the 3-day expiry / full-shift move do not
 * apply to them. OFF (the default): the private lists, exactly as before.
 *
 * FAILS CLOSED, NOT CACHED, ON PURPOSE: any failure to read either switch → `false` (the private lists), and «إطفاء» reaches the very next job tick. Orders already in the pool
 * stay where they are — turning it off touches no order.
 * ═══════════════════════════════════════════════════════════════════════
 */
export async function sharedPoolOn(companyId: string, storeId: string): Promise<boolean> {
  try {
    if (!companyId || !storeId) return false;
    if (!(await winbackFlowOn(companyId, storeId))) return false;
    const { doc, unreadable } = await readEngineDocument(db, companyId, storeId);
    if (unreadable) return false;
    return engineAt(doc, Date.now()).inForce.winback?.sharedPool === true;
  } catch (error) {
    console.warn('[winback/shared-pool] unreadable — the win-back stays on private lists:', error instanceof Error ? error.name : 'unknown');
    return false;
  }
}
