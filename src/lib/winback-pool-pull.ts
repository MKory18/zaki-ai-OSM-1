import type { Prisma } from '@prisma/client';
import { db } from './db';
import { LOST_STATUSES } from './winback';
import { AUTO_DROP_GRACE_DAYS } from './winback-auto-drop';
import { customersWithALiveOrder } from './winback-bulk';
import { customerWinbackVerdicts } from './winback-customer';
import { winbackPolicy } from './winback-policy';
import { winbackPoolWhere } from './winback-private-list';
import { winbackRule } from './winback-rule';
import { notHeldForOthersWhere } from './order-reservation';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE WIN-BACK POOL, AS THE PULL READS IT (RE2b). Server only.
 *
 * WHAT IS PULLED: a win-back order of the pool (`winbackPoolWhere` — let go from a list or never handed, nobody's, NEW, no open issue, its customer not closed for good,
 * on no private list). It is never part of the NEW queue: `claimableWhere` keeps it out and this file is the only door that reads it for the pull. After she pulls it it
 * is hers like any pulled order — the hand limit, the twenty-minute return, the pace, the win-back card — and nothing here writes it: the claim is the pull's own.
 *
 * NEW AND OLD (decision D7, no order column): classified at pull time from the CANCELLED source order's loss date. «جديد» = lost no longer ago than the store's «after N
 * days» plus the auto-drop's grace plus one day of slack; «قديم» = older. One function (`newSince`) draws the line for the SQL predicate (a superset: a win-back order is
 * born after its source's loss, so «lost after the line» implies «created after the line») and for the exact in-memory check. Oldest loss first inside each.
 *
 * REFUSED AT PICK TIME, whatever the pool said when the row was written: a customer with a LIVE order of his own (`customersWithALiveOrder`, the very function the offer
 * uses, told to leave this win-back order out), a customer the verdict refuses (cancelled twice), and one closed for good (`winbackNeverAt`, in the predicate).
 *
 * NO CUSTOMER LEAVES THIS FILE: the window carries ids, times, counts and the order's own value — never a name, phone or address.
 * ═══════════════════════════════════════════════════════════════════════
 */

const DAY_MS = 86_400_000;
/** How many pool rows are looked at to find the first that passes. */
export const WINBACK_WINDOW = 100;

export type WinbackKind = 'NEW' | 'OLD';

/** What the pull needs of the store, read BEFORE the transaction (a cached read away): the days after which a cancellation drops. */
export interface WinbackReading {
  afterDays: number;
}

/** The store's own «after N days» when its rules act; else the company rule's cooling days. */
export async function winbackReadingOf(companyId: string, storeId: string, now: Date): Promise<WinbackReading> {
  const policy = await winbackPolicy(db, companyId, storeId, now);
  return { afterDays: policy ? policy.afterDays : (await winbackRule(companyId)).coolingDays };
}

/** THE LINE between new and old: a source lost at or after it is «جديد». */
export const newSince = (now: Date, reading: WinbackReading): Date => new Date(now.getTime() - (reading.afterDays + AUTO_DROP_GRACE_DAYS + 1) * DAY_MS);

/** The exact in-memory check, from the loss date (unknown = old: nothing says it is recent). */
export const kindOf = (lostAt: Date | null, now: Date, reading: WinbackReading): WinbackKind => (lostAt && lostAt >= newSince(now, reading) ? 'NEW' : 'OLD');

type Tx = Prisma.TransactionClient;

export interface PoolAsk {
  scope: { companyId: string; storeId: string };
  now: Date;
  forUserId?: string;
  only?: Prisma.OrderWhereInput;
}

export interface PoolRow {
  id: string;
  kind: WinbackKind;
  createdAt: Date;
  /** When the cancelled source was lost (or its return received); null when nothing says. */
  lostAt: Date | null;
  source: string | null;
  productId: string | null;
  offerId: string | null;
  regionId: string | null;
  rejectionReason: string | null;
  totalAmount: unknown;
  currency: string;
  channelKind: string | null;
}

const SELECT = {
  id: true, createdAt: true, customerId: true, replacesOrderId: true, source: true, productId: true, offerId: true, regionId: true, rejectionReason: true, totalAmount: true,
  currency: true, channel: { select: { kind: true } },
} satisfies Prisma.OrderSelect;

/** When each cancelled source was lost: the latest «lost» line of its confirmation, or — a parcel that came back — its return receipt. Two flat reads. */
async function lossDates(tx: Tx, sourceIds: readonly string[]): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  if (sourceIds.length === 0) return out;
  const [logs, receipts] = await Promise.all([
    tx.orderStatusLog.findMany({ where: { orderId: { in: [...sourceIds] }, statusType: 'CONFIRMATION', newValue: { in: [...LOST_STATUSES] } }, select: { orderId: true, createdAt: true } }),
    tx.returnReceipt.findMany({ where: { orderId: { in: [...sourceIds] } }, select: { orderId: true, inspectedAt: true } }),
  ]);
  for (const { orderId, at } of [...logs.map((l) => ({ orderId: l.orderId, at: l.createdAt })), ...receipts.map((r) => ({ orderId: r.orderId, at: r.inspectedAt }))]) {
    const held = out.get(orderId);
    if (!held || at > held) out.set(orderId, at);
  }
  return out;
}

/**
 * THE WINDOW OF THE POOL for one kind (or all of it), refusals applied, the oldest loss first. `ask.only` is the puller's routing filter, ANDed like in every bucket;
 * a row held for a colleague is not hers. Reads only; the claim is the pull's.
 */
export async function winbackPoolWindow(tx: Tx, ask: PoolAsk, reading: WinbackReading, kind: WinbackKind | 'ANY'): Promise<PoolRow[]> {
  const where: Prisma.OrderWhereInput[] = [
    winbackPoolWhere(ask.scope),
    ...(ask.forUserId ? [notHeldForOthersWhere(ask.forUserId, ask.now)] : []),
    // «new» is a superset in SQL; «old» is read from the window and told apart below.
    ...(kind === 'NEW' ? [{ createdAt: { gte: newSince(ask.now, reading) } }] : []),
    ...(ask.only ? [ask.only] : []),
  ];
  const rows = await tx.order.findMany({ where: { AND: where }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: WINBACK_WINDOW, select: SELECT });
  if (rows.length === 0) return [];
  const lost = await lossDates(tx, rows.flatMap((r) => (r.replacesOrderId ? [r.replacesOrderId] : [])));
  const classified = rows.map((r) => {
    const lostAt = (r.replacesOrderId && lost.get(r.replacesOrderId)) || null;
    return { row: r, lostAt, kind: kindOf(lostAt, ask.now, reading) };
  });
  const wanted = classified.filter((c) => kind === 'ANY' || c.kind === kind);
  if (wanted.length === 0) return [];
  const customerIds = wanted.flatMap((c) => (c.row.customerId ? [c.row.customerId] : []));
  const [live, verdicts] = await Promise.all([
    customersWithALiveOrder(ask.scope, customerIds, wanted.map((c) => c.row.id)),
    customerWinbackVerdicts(tx, ask.scope, customerIds),
  ]);
  return wanted
    .filter((c) => !c.row.customerId || (!live.has(c.row.customerId) && verdicts.get(c.row.customerId)?.eligible !== false))
    .sort((a, b) => (a.lostAt ?? a.row.createdAt).getTime() - (b.lostAt ?? b.row.createdAt).getTime() || (a.row.id < b.row.id ? -1 : 1))
    .map(({ row, lostAt, kind: k }) => ({
      id: row.id, kind: k, createdAt: row.createdAt, lostAt, source: row.source, productId: row.productId, offerId: row.offerId, regionId: row.regionId,
      rejectionReason: row.rejectionReason, totalAmount: row.totalAmount, currency: row.currency, channelKind: row.channel?.kind ?? null,
    }));
}

/** The first win-back order she may take now — or null. */
export async function pickWinback(tx: Tx, ask: PoolAsk, reading: WinbackReading, kind: WinbackKind | 'ANY'): Promise<PoolRow | null> {
  return (await winbackPoolWindow(tx, ask, reading, kind))[0] ?? null;
}
