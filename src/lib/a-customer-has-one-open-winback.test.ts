import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * «نفس الزبون ما بينزل إله طلبين استرجاع مفتوحين» (the owner, 2/12), at the ONE creator every door comes through (`offerOne`): while a second chance of the customer is
 * still alive, another lost order of theirs raises nothing and nothing is written. A closed one stops nothing.
 */

const { state, db } = vi.hoisted(() => {
  const state = { others: [] as Record<string, unknown>[] };
  const db = {
    order: {
      findFirst: vi.fn(async () => ({
        id: 'lost2', companyId: 'c1', storeId: 's1', customerId: 'cu1', orderNumber: 'N-2', confirmationStatus: 'CANCELLED', shippingStatus: 'NOT_READY', rejectionReason: 'PRICE_TOO_HIGH',
        shippedAt: null, sellingPrice: 25, discountAmount: 0, createdAt: new Date('2026-09-01T00:00:00Z'), replacedBy: null, replaces: null, returnReceipt: null, customer: { winbackNeverAt: null },
      })),
      findMany: vi.fn(async (_q: { where: Record<string, unknown> }) => state.others),
    },
    orderStatusLog: { findFirst: vi.fn(async () => ({ createdAt: new Date('2026-09-02T00:00:00Z') })) },
    // Reached only when the guard let the offer through.
    orderItem: { findMany: vi.fn(async () => { throw new Error('PAST_THE_GUARD'); }) },
    $transaction: vi.fn(),
  };
  return { state, db };
});

vi.mock('./db', () => ({ db }));
vi.mock('./winback-rule', async () => ({ winbackRule: async () => (await import('./winback')).DEFAULT_WINBACK_RULE }));
vi.mock('./winback-policy', () => ({ winbackPolicy: async () => null }));
vi.mock('./winback-customer', () => ({ customerWinbackVerdicts: async () => new Map() }));

import { offerOne } from './winback-creator';

const offer = () => offerOne({ companyId: 'c1', storeId: 's1', country: { orderPrefix: 'N', minorUnit: 2 }, user: { id: 'u1', name: 'ألف' } }, { orderId: 'lost2', discount: 0 });
const winback = (extra: Record<string, unknown> = {}) => ({ replacesOrderId: 'lost1', winbackListAt: new Date(), ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  state.others = [];
});

describe('one open win-back per customer', () => {
  it('NEGATIVE: a living one refuses the second, and nothing is written', async () => {
    state.others = [winback()];
    const out = await offer();
    expect(out).toMatchObject({ ok: false, status: 409, body: { code: 'WINBACK_ALREADY_OPEN' } });
    expect(db.$transaction).not.toHaveBeenCalled();
    // Asked of this customer in this store, of second chances only, and never of one already lost, delivered or gone back.
    expect(db.order.findMany.mock.calls[0][0].where).toMatchObject({
      companyId: 'c1', storeId: 's1', customerId: 'cu1', AND: [{ replacesOrderId: { not: null } }, { winbackListAt: { not: null } }],
      confirmationStatus: { notIn: ['REJECTED', 'CANCELLED'] }, shippingStatus: { notIn: ['DELIVERED', 'PARTIALLY_DELIVERED', 'RETURNED', 'CANCELLED'] },
    });
  });

  it('none open: the offer goes on', async () => {
    await expect(offer()).rejects.toThrow('PAST_THE_GUARD');
  });

  it('an ordinary order of the customer’s is not a win-back', async () => {
    state.others = [winback({ replacesOrderId: null, winbackListAt: null })];
    await expect(offer()).rejects.toThrow('PAST_THE_GUARD');
  });
});
