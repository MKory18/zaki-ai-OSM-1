import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * RE2c — `autoDropForStore` WAS NEVER TESTED (Phase 0 found the gap). The planner (`planBulk`) and the dealer (`dealEvenly`) are the REAL ones; the reads, the quote,
 * the creator (`offerOne`) and the list hand-over are stand-ins that record what they were asked. The creator itself is not changed by RE2c.
 */
const m = vi.hoisted(() => ({
  readCandidates: vi.fn(),
  customersWithALiveOrder: vi.fn(),
  customerWinbackVerdicts: vi.fn(),
  offerQuoter: vi.fn(),
  offerOne: vi.fn(),
  handToList: vi.fn(),
  logAudit: vi.fn(),
}));
vi.mock('./db', () => ({ db: { country: { findUnique: async () => ({ orderPrefix: 'JO' }) } } }));
vi.mock('./audit', () => ({ logAudit: m.logAudit }));
vi.mock('./product-fixed-cost', () => ({ fixedCostsOf: async () => new Map() }));
vi.mock('./winback-rule', async () => ({ winbackRule: async () => (await import('./winback')).DEFAULT_WINBACK_RULE }));
vi.mock('./winback-customer', () => ({ customerWinbackVerdicts: m.customerWinbackVerdicts }));
vi.mock('./winback-bulk', async (orig) => ({ ...(await orig<typeof import('./winback-bulk')>()), readCandidates: m.readCandidates, customersWithALiveOrder: m.customersWithALiveOrder }));
vi.mock('./winback-private-list', () => ({ handToList: m.handToList }));
vi.mock('./winback-creator', () => ({ offerOne: m.offerOne }));
vi.mock('./winback-quote', () => ({ offerQuoter: m.offerQuoter }));

import { AUTO_DROP_ACTOR_AR, AUTO_DROP_GRACE_DAYS, AUTO_DROP_PER_RUN, autoDropForStore, droppedSinceWhere } from './winback-auto-drop';

const NOW = new Date('2026-12-01T09:00:00Z');
const DAY = 86_400_000;
const policy = { afterDays: 3, reasons: [{ code: 'PRICE_TOO_HIGH', pricing: 'DISCOUNT' as const }], discounts: [] };
const store = { id: 's1', companyId: 'c1', countryId: 'k1', country: { minorUnit: 2, currencyCode: 'JOD', timezone: 'Asia/Amman', workHoursStart: '09:00', workHoursEnd: '17:00', weekendDays: [5, 6] } };
const takers = [{ id: 'a1', listOpen: 0 }, { id: 'a2', listOpen: 0 }];
const cand = (n: number, customer = `cu${n}`) => ({ orderId: `o${n}`, orderNumber: `N${n}`, customerId: customer, currency: 'JOD', lines: [{ productId: 'p1', quantity: 1, freeQuantity: 0 }], oldCost: 5, unitCost: 5 });

beforeEach(() => {
  vi.clearAllMocks();
  m.readCandidates.mockResolvedValue([]);
  m.customersWithALiveOrder.mockResolvedValue(new Set());
  m.customerWinbackVerdicts.mockResolvedValue(new Map());
  m.offerQuoter.mockResolvedValue(() => ({ ok: true, price: 9, pieces: 1, oldPieces: 1 }));
  m.offerOne.mockImplementation(async (_ctx: unknown, a: { orderId: string }) => ({ ok: true, body: { order: { id: `new-${a.orderId}` } } }));
  m.handToList.mockResolvedValue(true);
});

describe('autoDropForStore', () => {
  it('NEGATIVE: nobody takes win-back → nothing is read, nothing raised', async () => {
    expect(await autoDropForStore(store, policy, [], NOW)).toBe(0);
    expect(m.readCandidates).not.toHaveBeenCalled();
    expect(m.offerOne).not.toHaveBeenCalled();
  });

  it('raises each candidate through the creator at discount 0 (the price is the offer’s), as the system, and deals them evenly to private lists', async () => {
    m.readCandidates.mockResolvedValue([cand(1), cand(2), cand(3)]);
    expect(await autoDropForStore(store, policy, takers, NOW)).toBe(3);
    expect(m.offerOne).toHaveBeenCalledTimes(3);
    for (const call of m.offerOne.mock.calls) {
      expect(call[1]).toEqual({ orderId: expect.stringMatching(/^o\d$/), discount: 0, note: AUTO_DROP_ACTOR_AR });
      expect(call[0]).toMatchObject({ companyId: 'c1', storeId: 's1', user: { id: null, name: AUTO_DROP_ACTOR_AR }, country: { orderPrefix: 'JO', minorUnit: 2, currencyCode: 'JOD' } });
    }
    const handed = m.handToList.mock.calls.map((c) => [c[1].orderId, c[1].agentId, c[1].byUserId]);
    expect(handed).toEqual([['new-o1', 'a1', null], ['new-o2', 'a2', null], ['new-o3', 'a1', null]]);
    expect(m.logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'WINBACK_AUTO_DROPPED', userId: null, newData: { storeId: 's1', afterDays: 3, made: 3, failed: 0, perAgent: { a1: 2, a2: 1 } } }));
  });

  it('NEGATIVE: never more than AUTO_DROP_PER_RUN a run — the rest wait for the next tick', async () => {
    m.readCandidates.mockResolvedValue(Array.from({ length: AUTO_DROP_PER_RUN + 25 }, (_, i) => cand(i)));
    expect(await autoDropForStore(store, policy, takers, NOW)).toBe(AUTO_DROP_PER_RUN);
    expect(m.offerOne).toHaveBeenCalledTimes(AUTO_DROP_PER_RUN);
  });

  it('NEGATIVE: the refusals hold — one per customer, said no twice, a live order, a quote that refuses', async () => {
    m.readCandidates.mockResolvedValue([cand(1, 'same'), cand(2, 'same'), cand(3, 'twice'), cand(4, 'live'), cand(5, 'noquote'), cand(6, 'fine')]);
    m.customerWinbackVerdicts.mockResolvedValue(new Map([['twice', { eligible: false, code: 'CUSTOMER_CANCELLED_TWICE', reason: 'x' }]]));
    m.customersWithALiveOrder.mockResolvedValue(new Set(['live']));
    m.offerQuoter.mockResolvedValue((c: { customerId: string }) => (c.customerId === 'noquote' ? { ok: false, code: 'NO_OFFER' } : { ok: true, price: 9, pieces: 1, oldPieces: 1 }));
    expect(await autoDropForStore(store, policy, takers, NOW)).toBe(2);
    expect(m.offerOne.mock.calls.map((c) => c[1].orderId)).toEqual(['o1', 'o6']);
  });

  it('NEGATIVE: re-asked at the write — a customer who got a live order meanwhile is skipped', async () => {
    m.readCandidates.mockResolvedValue([cand(1), cand(2)]);
    m.customersWithALiveOrder.mockImplementation(async (_s: unknown, ids: string[]) => (ids.length === 1 && ids[0] === 'cu1' ? new Set(['cu1']) : new Set()));
    expect(await autoDropForStore(store, policy, takers, NOW)).toBe(1);
    expect(m.offerOne.mock.calls.map((c) => c[1].orderId)).toEqual(['o2']);
  });

  it('a refused creator, a lost race (throws) and a failed hand-over count as failed — and never stop the next order', async () => {
    m.readCandidates.mockResolvedValue([cand(1), cand(2), cand(3), cand(4)]);
    m.offerOne.mockImplementation(async (_c: unknown, a: { orderId: string }) => {
      if (a.orderId === 'o1') return { ok: false };
      if (a.orderId === 'o2') throw Object.assign(new Error('unique'), { code: 'P2002' });
      return { ok: true, body: { order: { id: `new-${a.orderId}` } } };
    });
    m.handToList.mockImplementation(async (_d: unknown, a: { orderId: string }) => a.orderId !== 'new-o4');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await autoDropForStore(store, policy, takers, NOW)).toBe(1);
    quiet.mockRestore();
    expect(m.logAudit).toHaveBeenCalledWith(expect.objectContaining({ newData: expect.objectContaining({ made: 1, failed: 3 }) }));
  });

  it('nothing to raise → no audit row, no creator, 0', async () => {
    expect(await autoDropForStore(store, policy, takers, NOW)).toBe(0);
    expect(m.logAudit).not.toHaveBeenCalled();
  });

  it('the audit row carries counts and agents’ ids only — no customer field', async () => {
    m.readCandidates.mockResolvedValue([cand(1)]);
    await autoDropForStore(store, policy, takers, NOW);
    expect(JSON.stringify(m.logAudit.mock.calls)).not.toMatch(/cu1|N1|phone|name/i);
  });
});

describe('no backlog is ever dumped', () => {
  it('the window is N days plus the grace, counted from the instant given', () => {
    const where = droppedSinceWhere(new Date(NOW.getTime() - (3 + AUTO_DROP_GRACE_DAYS) * DAY));
    const text = JSON.stringify(where);
    expect(text).toContain(new Date(NOW.getTime() - 5 * DAY).toISOString());
  });

  it('autoDropForStore reads only what was lost inside that window', async () => {
    await autoDropForStore(store, policy, takers, NOW);
    const where = m.readCandidates.mock.calls[0][0] as { AND: unknown[] };
    expect(JSON.stringify(where.AND)).toContain(new Date(NOW.getTime() - (policy.afterDays + AUTO_DROP_GRACE_DAYS) * DAY).toISOString());
    expect(m.readCandidates.mock.calls[0][1]).toBe(500);
  });
});
