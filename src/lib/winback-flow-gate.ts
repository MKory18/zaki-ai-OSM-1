import { agentFlowOn } from './confirmation-center/agent-flow';
import { winbackRulesOn } from './confirmation-center/rules-engine/engine-switch';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * ARE THE STORE'S NEW WIN-BACK RULES SWITCHED ON? — as `winbackPolicy` asks it (RE2c).
 *
 * Both, or nothing:
 *   1. the girls' new flow is on for the store (`agentFlowOn`: per store, default OFF, fails closed), AND
 *   2. the owner turned the win-back rules on (`winbackRulesOn`: `winback.rulesOn` in the engine document, default OFF, fails closed).
 *
 * NOT CACHED, ON PURPOSE: OFF is the owner's one press back to today, and it reaches the very next job tick and the very next door. ANY failure to
 * read either switch → `false`, which is the company's old win-back rule, in every door. Orders already created under the rules stay as they are.
 *
 * (Until RE2c this was a stub that said OFF for every store, held there by `the-win-back-flow-gate-is-off-until-wired.test.ts`.)
 * ═══════════════════════════════════════════════════════════════════════
 */
export async function winbackFlowOn(companyId: string, storeId: string): Promise<boolean> {
  try {
    if (!companyId || !storeId) return false;
    if (!(await agentFlowOn(companyId, storeId))) return false;
    return await winbackRulesOn(companyId, storeId);
  } catch {
    return false;
  }
}
