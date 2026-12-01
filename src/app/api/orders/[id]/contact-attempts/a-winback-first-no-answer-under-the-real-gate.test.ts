import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CENTER_SETTINGS_TODAY } from '@/lib/confirmation-center/settings-model';

/**
 * RE2c — «ما ردّ» ON A WIN-BACK IS FINAL, through the REAL contact door AND THE REAL GATE: the real `winbackPolicy` and `winbackFlowOn` read the store's saved
 * rules; only the two switches' reads are stand-ins. Both ON → the first «لا يرد» closes it for good; the win-back switch OFF (the default) or the girls' flow
 * OFF → today's door: the old count, nothing closed.
 */

const { state, db, endOrder, sw, announce } = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const state = { order: {} as Row, count: 1, lines: [] as Row[], settings: '' };
  const db: { [k: string]: unknown } = {
    orderContactAttempt: {
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => state.count),
      create: vi.fn(async ({ data }: { data: Row }) => {
        state.lines.push(data);
        return { id: 'a1', ...data };
      }),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
    company: { findUnique: vi.fn(async () => ({ settings: state.settings })) },
  };
  const announce = vi.fn(async () => undefined);
  const endOrder = vi.fn(async (input: Row) => ({ ok: true, afterCommit: announce, orderId: input.orderId }));
  const sw = { flow: true, rules: true };
  return { state, db, endOrder, sw, announce };
});

vi.mock('@/lib/db', () => ({ db }));
vi.mock('@/lib/confirmation-center/agent-flow', () => ({ agentFlowOn: async () => sw.flow }));
vi.mock('@/lib/confirmation-center/rules-engine/engine-switch', () => ({ winbackRulesOn: async () => sw.rules }));
vi.mock('@/lib/order-cancel', () => ({ endOrder }));
vi.mock('@/lib/geo-context', () => ({
  requireContext: vi.fn(async () => ({ user: { id: 'u1', name: 'ألف', role: 'AGENT' }, companyId: 'c1', storeId: 's1', country: { timezone: 'Asia/Amman' } })),
}));
vi.mock('@/lib/rbac', () => ({
  ORDER_ACCESS_STATUS: {},
  assertOrderAccess: vi.fn(async () => ({ allowed: true, order: { ...state.order } })),
  assertOrderReadable: vi.fn(),
}));
vi.mock('@/lib/authorization', () => ({ can: () => true, authorize: () => ({ allowed: true }) }));
vi.mock('@/lib/confirmation-queue', () => ({
  mustHoldToWork: () => true, NOT_HELD_MESSAGE: 'x', returnToThePool: vi.fn(async () => true), returnsModeOn: vi.fn(async () => false),
}));
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn(async () => undefined) }));
vi.mock('@/lib/desk-refusals', () => ({ logDeskRefusal: vi.fn(async () => undefined) }));
vi.mock('@/lib/call-proof-switch', () => ({ callProofOn: vi.fn(async () => false), callProofReadFailed: () => false }));
vi.mock('@/lib/no-answer-rounds-switch', () => ({ roundsSwitch: vi.fn(async () => ({ enabled: false, enabledAt: null })) }));
vi.mock('@/lib/no-answer-cadence-switch', () => ({ cadenceSince: vi.fn(async () => null) }));

import { POST } from './route';

const SAVED = '2026-11-29T00:00:00.000Z';
const RULES = { afterDays: 3, reasons: [{ code: 'PRICE_TOO_HIGH', pricing: 'DISCOUNT' }], discounts: [] };
const plant = (winback: unknown) => JSON.stringify({ confirmationCenter: { v: 1, stores: { s1: { v: 1, current: { ...CENTER_SETTINGS_TODAY, winback }, effectiveAt: SAVED, savedAt: SAVED, byUserId: 'u', previous: [] } } } });
const press = async (result: string) => {
  const res = await POST(
    new Request('http://x/api', { method: 'POST', body: JSON.stringify({ contactMethod: 'PHONE', result }), headers: { 'Content-Type': 'application/json' } }),
    { params: Promise.resolve({ id: 'w1' }) }
  );
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  vi.clearAllMocks();
  state.lines = [];
  state.count = 1;
  state.settings = plant(RULES);
  sw.flow = true;
  sw.rules = true;
  state.order = {
    id: 'w1', companyId: 'c1', storeId: 's1', confirmationStatus: 'POSTPONED', shippingStatus: 'NOT_READY', shippingBatchId: null, trackingNumber: null,
    labelPrintedAt: null, claimedById: 'u1', claimedAt: null, winbackListUserId: 'u1', nextFollowUpAt: new Date(), followUpStatus: 'SCHEDULED',
    winbackTerms: { v: 1, productId: 'p1', reason: 'PRICE_TOO_HIGH', returned: false, selected: null },
  };
});

describe('the first «لا يرد» under the real gate', () => {
  it('both switches ON and the rules saved: it closes the order for good, in the attempt’s own transaction', async () => {
    const { status, body } = await press('NO_ANSWER');
    expect(status).toBe(200);
    expect(body).toMatchObject({ autoClosed: true, winbackClosed: true });
    expect(endOrder).toHaveBeenCalledTimes(1);
    expect(endOrder.mock.calls[0][0]).toMatchObject({ orderId: 'w1', kind: 'CANCEL', reason: 'WINBACK_NO_ANSWER', tx: db });
    expect(state.lines[0].nextFollowUpAt).toBeNull();
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('NEGATIVE: the win-back switch OFF (the default) → today’s door: nothing closed', async () => {
    sw.rules = false;
    const { body } = await press('NO_ANSWER');
    expect(endOrder).not.toHaveBeenCalled();
    expect(body.autoClosed).toBe(false);
    expect(body).not.toHaveProperty('winbackClosed');
  });

  it('NEGATIVE: the girls’ flow OFF → nothing closed', async () => {
    sw.flow = false;
    await press('NO_ANSWER');
    expect(endOrder).not.toHaveBeenCalled();
  });

  it('NEGATIVE: both ON but the store saved no win-back rules → nothing closed', async () => {
    state.settings = plant(null);
    await press('NO_ANSWER');
    expect(endOrder).not.toHaveBeenCalled();
  });

  it('OFF pressed between two calls: the second one closes nothing, and the first’s closure stands untouched', async () => {
    await press('NO_ANSWER');
    expect(endOrder).toHaveBeenCalledTimes(1);
    sw.rules = false;
    await press('NO_ANSWER');
    expect(endOrder).toHaveBeenCalledTimes(1);
  });
});
