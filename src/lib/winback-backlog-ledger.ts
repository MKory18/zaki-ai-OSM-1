import { db } from './db';
import { logAudit } from './audit';

/**
 * THE BACKLOG RELEASE'S DAY LEDGER (RE2e) — one audit line per release, `WINBACK_BACKLOG_RELEASED`, which is also the per-store, per-LOCAL-day idempotency guard (the job's run
 * log is per job, not per store). The line carries counts and the local date, never a customer field.
 *
 * `released` — orders raised by this run · `remainingForToday` — what is left of the day's `max` after it · `cancelledSeen` — candidates this run read · `failed` — orders that did not
 * go through (they are tried again: `replacesOrderId` is unique) · `drained` — the run found nothing more to raise (the day is done even if `max` is not reached).
 */
export const BACKLOG_RELEASED = 'WINBACK_BACKLOG_RELEASED';
const LOOKBACK_MS = 3 * 86_400_000;

export interface ReleaseLine {
  localDate: string;
  released: number;
  remainingForToday: number;
  cancelledSeen: number;
  failed: number;
  drained: boolean;
  pool: boolean;
}

/** What the store's LOCAL day `localDate` already holds: the orders raised and whether a run found nothing more. */
export async function releaseDay(scope: { companyId: string; storeId: string }, localDate: string, now: Date): Promise<{ released: number; drained: boolean }> {
  const rows = await db.auditLog.findMany({
    where: { companyId: scope.companyId, action: BACKLOG_RELEASED, entity: 'Store', entityId: scope.storeId, createdAt: { gte: new Date(now.getTime() - LOOKBACK_MS) } },
    select: { newData: true },
  });
  let released = 0;
  let drained = false;
  for (const row of rows) {
    try {
      const line = JSON.parse(row.newData ?? '{}') as Partial<ReleaseLine>;
      if (line.localDate !== localDate) continue;
      released += typeof line.released === 'number' ? line.released : 0;
      if (line.drained === true) drained = true;
    } catch {
      // A line this build cannot read counts for nothing — the cap is then the stricter reading of the others.
    }
  }
  return { released, drained };
}

export async function writeReleaseLine(scope: { companyId: string; storeId: string }, line: ReleaseLine): Promise<void> {
  await logAudit({ companyId: scope.companyId, userId: null, action: BACKLOG_RELEASED, entity: 'Store', entityId: scope.storeId, newData: { ...line } });
}
