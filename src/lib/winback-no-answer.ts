import type { Prisma } from '@prisma/client';
import { OPEN_CONFIRMATION, returnToThePool } from './confirmation-queue';
import { NO_ANSWER_RESULTS } from './confirmation-workflow';
import { NO_ANSWER_RETURNED_REASON } from './no-answer-returns';
import { OFF_THE_LIST } from './winback-private-list';
import type { WinbackBucketSettings } from './confirmation-center/rules-engine/engine-switch';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * «لا يرد» ON A WIN-BACK — ITS OWN CYCLE, NEVER THE ORDINARY ONE (the owner, 2/12). Server only; the contact door asks it inside its transaction.
 *
 *  · Every «didn't answer» is one win-back attempt: «استرجاع — محاولة N من M» (the store's numbers; default 24 hours and 2).
 *  · Before the last: the order waits X hours and goes back to the WIN-BACK bucket — out of her hand and off her list. Its status is never «لا رد», and no ordinary bucket
 *    deals it (`notAWinbackOrder`). No rounds, no cadence, no saved no-answer plan, no price change.
 *  · The last one closes it as «استرجاع بلا ردّ» (`WINBACK_NO_ANSWER_CLOSE`) — it is a second chance already, and never drops into win-back again.
 *  · Settings that cannot be read never close an order: the attempt is kept and it waits.
 * ═══════════════════════════════════════════════════════════════════════
 */

export interface WinbackPress {
  /** The win-back attempt this press is, from 1. */
  made: number;
  of: number;
  /** This one is the last: the order closes. */
  closes: boolean;
  /** When it comes back; null when it closes. */
  dueAt: Date | null;
  afterHours: number;
}

/** What she is told of the press, written here once. */
export function winbackPressWords(press: WinbackPress, closed: boolean): string {
  if (closed) return `استرجاع بلا ردّ — محاولة ${press.made} من ${press.of}. الطلب تسكّر.`;
  if (press.dueAt) return `انسجّلت محاولة استرجاع ${press.made} من ${press.of}. بيرجع للاسترجاع بعد ${press.afterHours} ساعة.`;
  return `انسجّلت محاولة استرجاع ${press.made} من ${press.of}.`;
}

/** Judged BEFORE the line of this press is written. */
export async function winbackPressOf(tx: Prisma.TransactionClient, ask: { companyId: string; orderId: string; at: Date; settings: WinbackBucketSettings }): Promise<WinbackPress> {
  const before = await tx.orderContactAttempt.count({ where: { orderId: ask.orderId, companyId: ask.companyId, result: { in: [...NO_ANSWER_RESULTS] } } });
  const made = before + 1;
  const { afterHours, maxAttempts } = ask.settings.noAnswer;
  const closes = !ask.settings.unreadable && made >= maxAttempts;
  return { made, of: maxAttempts, closes, afterHours, dueAt: closes ? null : new Date(ask.at.getTime() + afterHours * 3_600_000) };
}

/** NOT THE LAST: it waits for its date and, when the presser holds it, leaves her hand and her list for the win-back bucket. True when it left her hand. */
export async function sendWinbackBack(tx: Prisma.TransactionClient, ask: { companyId: string; orderId: string; userId: string; holderId: string | null; dueAt: Date }): Promise<boolean> {
  const stillOpen = { id: ask.orderId, companyId: ask.companyId, confirmationStatus: { in: OPEN_CONFIRMATION }, shippingStatus: 'NOT_READY' };
  const hers = ask.holderId === ask.userId;
  const waiting = await tx.order.updateMany({
    where: stillOpen,
    // Its own date alone decides when it is dealt again; an appointment that was on it is spent. Out of her hand it reads «قيد المتابعة», never «لا رد».
    data: { nextFollowUpAt: ask.dueAt, postponedUntil: null, ...(hers ? { ...OFF_THE_LIST, confirmationStatus: 'IN_PROGRESS', status: 'IN_PROGRESS' } : {}) },
  });
  if (!hers || waiting.count !== 1) return false;
  return returnToThePool(tx, { companyId: ask.companyId, orderId: ask.orderId, holderId: ask.userId, reason: NO_ANSWER_RETURNED_REASON });
}
