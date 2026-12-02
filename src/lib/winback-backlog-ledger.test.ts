import { beforeEach, describe, expect, it, vi } from 'vitest';

/** RE2e — the day ledger on its real functions: the audit line is the per-store, per-LOCAL-day guard; only its own store, action and local date count; an unreadable line counts for nothing. */
const m = vi.hoisted(() => ({ rows: [] as { newData: string | null }[], ask: vi.fn(), logAudit: vi.fn() }));
vi.mock('./db', () => ({ db: { auditLog: { findMany: async (a: unknown) => (m.ask(a), m.rows) } } }));
vi.mock('./audit', () => ({ logAudit: m.logAudit }));

import { BACKLOG_RELEASED, releaseDay, writeReleaseLine } from './winback-backlog-ledger';

const NOW = new Date('2026-12-01T10:00:00Z');
const line = (localDate: string, released: number, drained = false) => ({ newData: JSON.stringify({ localDate, released, drained }) });
const scope = { companyId: 'c1', storeId: 's1' };

beforeEach(() => {
  vi.clearAllMocks();
  m.rows = [];
});

describe('releaseDay', () => {
  it('sums the lines of THAT local date only, and says whether a run drained it', async () => {
    m.rows = [line('2026-12-01', 40), line('2026-12-01', 25, true), line('2026-11-30', 99)];
    expect(await releaseDay(scope, '2026-12-01', NOW)).toEqual({ released: 65, drained: true });
    expect(await releaseDay(scope, '2026-11-30', NOW)).toEqual({ released: 99, drained: false });
    expect(await releaseDay(scope, '2026-12-02', NOW)).toEqual({ released: 0, drained: false });
  });

  it('asks for its own store’s lines of this action, from a bounded look-back — never another store’s', async () => {
    await releaseDay(scope, '2026-12-01', NOW);
    expect(m.ask).toHaveBeenCalledWith({
      where: { companyId: 'c1', action: BACKLOG_RELEASED, entity: 'Store', entityId: 's1', createdAt: { gte: new Date('2026-11-28T10:00:00Z') } },
      select: { newData: true },
    });
  });

  it('NEGATIVE: an unreadable or empty line counts for nothing and never throws', async () => {
    m.rows = [{ newData: '{not json' }, { newData: null }, line('2026-12-01', 7)];
    expect(await releaseDay(scope, '2026-12-01', NOW)).toEqual({ released: 7, drained: false });
  });
});

describe('writeReleaseLine', () => {
  it('writes ONE audit line on the store, with counts and the local date — no user, no customer field', async () => {
    const l = { localDate: '2026-12-01', released: 3, remainingForToday: 2, cancelledSeen: 40, failed: 0, drained: false, pool: true };
    await writeReleaseLine(scope, l);
    expect(m.logAudit).toHaveBeenCalledTimes(1);
    expect(m.logAudit).toHaveBeenCalledWith({ companyId: 'c1', userId: null, action: 'WINBACK_BACKLOG_RELEASED', entity: 'Store', entityId: 's1', newData: l });
  });
});
