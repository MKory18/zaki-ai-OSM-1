import { readStoreCenter, centerAt } from '../store-settings';
import { findConflicts } from '../conflicts';
import { readOfferPrices } from '../desk-context';
import { db } from '../../db';

export interface WinbackRulesRefusal {
  code: 'WINBACK_RULES_MISSING' | 'WINBACK_RULES_CONFLICTS';
  errorAr: string;
  conflicts: { code: string; messageAr: string }[];
}

const MISSING_AR = 'ما انشغّلت قواعد الاسترجاع: ما في قواعد استرجاع محفوظة وسارية لهالمتجر. احفظها أول من شاشة المركز.';
const CONFLICTS_AR = 'ما انشغّلت قواعد الاسترجاع: في تعارض بالقواعد المحفوظة. صلّح كل تعارض وجرّب.';

/**
 * MAY THE STORE'S WIN-BACK RULES BE SWITCHED ON NOW? (RE2c) — null when yes. Only the saved rules IN FORCE at `now` count (a pending save does not act, so it cannot
 * make the switch legal). They are judged by the same `findConflicts` the settings door uses, against the live offers, and only the win-back section matters here.
 * Read only; nothing about a customer is read.
 */
export async function winbackRulesRefusal(companyId: string, storeId: string, now: Date): Promise<WinbackRulesRefusal | null> {
  const stored = await readStoreCenter(db, companyId, storeId);
  const settings = centerAt(stored.doc, now.getTime()).rule;
  if (stored.unreadable || !settings.winback) return { code: 'WINBACK_RULES_MISSING', errorAr: MISSING_AR, conflicts: [] };
  const offers = await readOfferPrices(companyId, settings.winback.discounts.map((d) => d.offerId));
  const found = findConflicts(settings, { agents: [], offers }).filter((c) => c.section === 'winback');
  if (found.length === 0) return null;
  return { code: 'WINBACK_RULES_CONFLICTS', errorAr: CONFLICTS_AR, conflicts: found.map((c) => ({ code: c.code, messageAr: c.messageAr })) };
}
