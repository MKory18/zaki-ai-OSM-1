import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * RE2d — `autoDropForStore` WITH THE SHARED POOL ON (and the OFF twin). The planner is the REAL one; the reads, the quote and the creator are stand-ins that record what
 * they were asked. Pool ON: orders are raised only through `offerOne` (same refusals, same cap), nothing is dealt, nothing is handed to a list, and «no takers» is not an
 * early return. Pool OFF: the private lists, as `winback-auto-drop.test.ts` (unchanged) pins.
 */
const m = vi.hoisted(() => ({
  pool: { on: true },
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
vi.mock('./winback-shared-pool', () => ({ sharedPoolOn: async () => m.pool.on }));

import { AUTO_DROP_ACTOR_AR, AUTO_DROP_PER_RUN, autoDropForStore } from './winback-auto-drop';

const NOW = new Date('2026-12-01T09:00:00Z');
const policy = { afterDays: 3, reasons: [{ code: 'PRICE_TOO_HIGH', pricing: 'DISCOUNT' as const }], discounts: [] };
const store = { id: 's1', companyId: 'c1', countryId: 'k1', country: { minorUnit: 2, currencyCode: 'JOD', timezone: 'Asia/Amman', workHoursStart: '09:00', workHoursEnd: '17:00', weekendDays: [5, 6] } };
const takers = [{ id: 'a1', listOpen: 0 }, { id: 'a2', listOpen: 0 }];
const cand = (n: number, customer = `cu${n}`) => ({ orderId: `o${n}`, orderNumber: `N${n}`, customerId: customer, currency: 'JOD', lines: [{ productId: 'p1', quantity: 1, freeQuantity: 0 }], oldCost: 5, unitCost: 5 });

beforeEach(() => {
  vi.clearAllMocks();
  m.pool.on = true;
  m.readCandidates.mockResolvedValue([]);
  m.customersWithALiveOrder.mockResolvedValue(new Set());
  m.customerWinbackVerdicts.mockResolvedValue(new Map());
  m.offerQuoter.mockResolvedValue(() => ({ ok: true, price: 9, pieces: 1, oldPieces: 1 }));
  m.offerOne.mockImplementation(async (_ctx: unknown, a: { orderId: string }) => ({ ok: true, body: { order: { id: `new-${a.orderId}` } } }));
  m.handToList.mockResolvedValue(true);
});

describe('pool ON', () => {
  it('raises each candidate through the creator at discount 0 and hands NOTHING to a list; the audit line counts them and says «pool»', async () => {
    m.readCandidates.mockResolvedValue([cand(1), cand(2), cand(3)]);
    expect(await autoDropForStore(store, policy, takers, NOW)).toBe(3);
    expect(m.offerOne).toHaveBeenCalledTimes(3);
    for (const call of m.offerOne.mock.calls) expect(call[1]).toEqual({ orderId: expect.stringMatching(/^o\d$/), discount: 0, note: AUTO_DROP_ACTOR_AR });
    expect(m.handToList).not.toHaveBeenCalled();
    expect(m.logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'WINBACK_AUTO_DROPPED', newData: { storeId: 's1', afterDays: 3, made: 3, failed: 0, perAgent: {}, pool: true } }));
  });

  it('NOBODY takes win-back and the pool is still raised — a pool needs no taker', async () => {
    m.readCandidates.mockResolvedValue([cand(1), cand(2)]);
    expect(await autoDropForStore(store, policy, [], NOW)).toBe(2);
    expect(m.offerOne).toHaveBeenCalledTimes(2);
    expect(m.handToList).not.toHaveBeenCalled();
  });

  it('NEGATIVE: the cap holds — never more than AUTO_DROP_PER_RUN a run', async () => {
    m.readCandidates.mockResolvedValue(Array.from({ length: AUTO_DROP_PER_RUN + 25 }, (_, i) => cand(i)));
    expect(await autoDropForStore(store, policy, [], NOW)).toBe(AUTO_DROP_PER_RUN);
  });

  it('NEGATIVE: the refusals are the same as in private mode — one per customer, said no twice, a live order, a quote that refuses, a live order at the write, a creator that refuses', async () => {
    const list = [cand(1, 'same'), cand(2, 'same'), cand(3, 'twice'), cand(4, 'live'), cand(5, 'noquote'), cand(6, 'fine'), cand(7, 'late'), cand(8, 'refused')];
    const run = async (pool: boolean) => {
      vi.clearAllMocks();
      m.pool.on = pool;
      m.readCandidates.mockResolvedValue(list);
      m.customerWinbackVerdicts.mockResolvedValue(new Map([['twice', { eligible: false, code: 'CUSTOMER_CANCELLED_TWICE', reason: 'x' }]]));
      m.customersWithALiveOrder.mockImplementation(async (_s: unknown, ids: string[]) => (ids.length === 1 ? new Set(ids.filter((i) => i === 'late')) : new Set(['live'])));
      m.offerQuoter.mockResolvedValue((c: { customerId: string }) => (c.customerId === 'noquote' ? { ok: false, code: 'NO_OFFER' } : { ok: true, price: 9, pieces: 1, oldPieces: 1 }));
      m.offerOne.mockImplementation(async (_c: unknown, a: { orderId: string }) => (a.orderId === 'o8' ? { ok: false } : { ok: true, body: { order: { id: `new-${a.orderId}` } } }));
      const made = await autoDropForStore(store, policy, takers, NOW);
      return { made, raised: m.offerOne.mock.calls.map((c) => c[1].orderId) };
    };
    const pooled = await run(true);
    const privately = await run(false);
    expect(pooled).toEqual(privately);
    expect(pooled.raised).toEqual(['o1', 'o6', 'o8']);
    expect(pooled.made).toBe(2);
  });

  it('a creator that throws for one order never stops the next', async () => {
    m.readCandidates.mockResolvedValue([cand(1), cand(2)]);
    m.offerOne.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'P2002' }));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await autoDropForStore(store, policy, [], NOW)).toBe(1);
    quiet.mockRestore();
    expect(m.logAudit).toHaveBeenCalledWith(expect.objectContaining({ newData: expect.objectContaining({ made: 1, failed: 1 }) }));
  });
});

describe('pool OFF (the default)', () => {
  it('private lists as before: dealt evenly, handed to the lists, no «pool» in the audit line; nobody to take → nothing read', async () => {
    m.pool.on = false;
    expect(await autoDropForStore(store, policy, [], NOW)).toBe(0);
    expect(m.readCandidates).not.toHaveBeenCalled();
    m.readCandidates.mockResolvedValue([cand(1), cand(2), cand(3)]);
    expect(await autoDropForStore(store, policy, takers, NOW)).toBe(3);
    expect(m.handToList.mock.calls.map((c) => [c[1].orderId, c[1].agentId])).toEqual([['new-o1', 'a1'], ['new-o2', 'a2'], ['new-o3', 'a1']]);
    expect(m.logAudit).toHaveBeenCalledWith(expect.objectContaining({ newData: { storeId: 's1', afterDays: 3, made: 3, failed: 0, perAgent: { a1: 2, a2: 1 } } }));
  });
});
