import { beforeEach, describe, expect, it, vi } from 'vitest';
import { winbackVerdict } from '@/lib/winback';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * «لا يرد» ON A WIN-BACK ORDER — ITS OWN CYCLE, through the REAL contact door (the owner, 2/12; it replaces 2.5-D's «the first one is final», which is «الحد 1» now).
 *
 * Before the last attempt the order waits X hours and goes back to the win-back bucket, never reading «لا رد»; the last one closes it in the same transaction, under its own
 * code, and what it leaves never drops into win-back again. No rounds, no three, no price touched. Every other order keeps the old count.
 * ═══════════════════════════════════════════════════════════════════════
 */

const { state, db, endOrder, settings, announce, returnToThePool, mustHold } = vi.hoisted(() => {
  const state = { order: {} as Record<string, unknown>, count: 0, lines: [] as Record<string, unknown>[], writes: [] as Record<string, unknown>[] };
  const db: Record<string, unknown> = {
    orderContactAttempt: {
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => state.count),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.lines.push(data);
        return { id: 'a1', ...data };
      }),
    },
    order: {
      updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push(data);
        return { count: 1 };
      }),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
  };
  const announce = vi.fn(async () => undefined);
  const endOrder = vi.fn(async (_input: Record<string, unknown>) => ({ ok: true, afterCommit: announce }));
  const settings = { winbackBucketSettings: vi.fn() };
  const returnToThePool = vi.fn(async (_tx: unknown, _ask: Record<string, unknown>) => true);
  const mustHold = vi.fn(() => true);
  return { state, db, endOrder, settings, announce, returnToThePool, mustHold };
});

vi.mock('@/lib/db', () => ({ db }));
vi.mock('@/lib/confirmation-center/rules-engine/engine-switch', () => settings);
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
  mustHoldToWork: mustHold, NOT_HELD_MESSAGE: 'x', returnToThePool, returnsModeOn: vi.fn(async () => false), OPEN_CONFIRMATION: ['NEW', 'IN_PROGRESS', 'POSTPONED'],
}));
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn(async () => undefined) }));
vi.mock('@/lib/desk-refusals', () => ({ logDeskRefusal: vi.fn(async () => undefined) }));
vi.mock('@/lib/call-proof-switch', () => ({ callProofOn: vi.fn(async () => false), callProofReadFailed: () => false }));
vi.mock('@/lib/no-answer-rounds-switch', () => ({ roundsSwitch: vi.fn(async () => ({ enabled: false, enabledAt: null })) }));
vi.mock('@/lib/no-answer-cadence-switch', () => ({ cadenceSince: vi.fn(async () => null) }));

import { POST } from './route';

const SAVED = { noAnswer: { afterHours: 24, maxAttempts: 2 }, pause: null, unreadable: false };
const press = async (result: string) => {
  const res = await POST(
    new Request('http://x/api', { method: 'POST', body: JSON.stringify({ contactMethod: 'PHONE', result }), headers: { 'Content-Type': 'application/json' } }),
    { params: Promise.resolve({ id: 'w1' }) }
  );
  return { status: res.status, body: await res.json() };
};
const HOUR = 3_600_000;

beforeEach(() => {
  vi.clearAllMocks();
  state.lines = [];
  state.writes = [];
  state.count = 0;
  state.order = {
    id: 'w1', companyId: 'c1', storeId: 's1', confirmationStatus: 'IN_PROGRESS', shippingStatus: 'NOT_READY', shippingBatchId: null, trackingNumber: null,
    labelPrintedAt: null, claimedById: 'u1', claimedAt: null, winbackListUserId: 'u1', nextFollowUpAt: null, followUpStatus: null,
    replacesOrderId: 'old1', winbackListAt: new Date('2026-11-26T00:00:00Z'), winbackTerms: null,
  };
  settings.winbackBucketSettings.mockResolvedValue(SAVED);
  mustHold.mockReturnValue(true);
});

describe('before the last attempt it goes back to the win-back bucket', () => {
  it.each(['NO_ANSWER', 'BUSY', 'UNREACHABLE'])('%s: dated X hours ahead, out of her hand and off her list, never «لا رد», nothing priced', async (result) => {
    const from = Date.now();
    const { status, body } = await press(result);
    expect(status).toBe(200);
    expect(body).toMatchObject({ autoClosed: false, returnedToQueue: true, noAnswerCount: 1, noAnswerLimit: 2, winbackAttempt: { made: 1, of: 2 } });
    expect(endOrder).not.toHaveBeenCalled();
    const [write] = state.writes;
    const due = write.nextFollowUpAt as Date;
    expect(due.getTime()).toBeGreaterThanOrEqual(from + 24 * HOUR);
    expect(due.getTime()).toBeLessThanOrEqual(Date.now() + 24 * HOUR);
    expect(write).toMatchObject({ postponedUntil: null, winbackListUserId: null, winbackListSince: null, confirmationStatus: 'IN_PROGRESS', status: 'IN_PROGRESS' });
    for (const money of ['totalAmount', 'sellingPrice', 'discountAmount', 'quantity', 'winbackTerms']) expect(write).not.toHaveProperty(money);
    expect(state.lines[0].nextFollowUpAt).toEqual(due);
    expect(returnToThePool).toHaveBeenCalledTimes(1);
    expect(returnToThePool.mock.calls[0][1]).toMatchObject({ orderId: 'w1', holderId: 'u1' });
  });

  it('a press on an order somebody else holds dates it and releases nothing of hers', async () => {
    state.order.claimedById = 'u2';
    mustHold.mockReturnValue(false);
    const { body } = await press('NO_ANSWER');
    expect(body.autoClosed).toBe(false);
    expect(body).not.toHaveProperty('returnedToQueue');
    expect(state.writes[0]).not.toHaveProperty('winbackListUserId');
    expect(state.writes[0]).not.toHaveProperty('confirmationStatus');
    expect(returnToThePool).not.toHaveBeenCalled();
  });
});

describe('the last attempt closes it', () => {
  it('in the attempt’s own transaction, under its own code, with no date to bring it back', async () => {
    state.count = 1;
    const { body } = await press('NO_ANSWER');
    expect(body).toMatchObject({ autoClosed: true, winbackClosed: true, noAnswerCount: 2, noAnswerLimit: 2 });
    expect(endOrder).toHaveBeenCalledTimes(1);
    expect(endOrder.mock.calls[0][0]).toMatchObject({ orderId: 'w1', kind: 'CANCEL', endAs: 'CANCELLED', reason: 'WINBACK_NO_ANSWER', logNote: 'AUTO_CLOSE_WINBACK_NO_ANSWER', tx: db });
    expect(state.lines[0].nextFollowUpAt).toBeNull();
    expect(returnToThePool).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('…and what it leaves never drops into win-back again: it is itself a second chance, and its code is no rule’s reason', () => {
    const verdict = winbackVerdict(
      {
        confirmationStatus: 'CANCELLED', rejectionReason: 'WINBACK_NO_ANSWER', rejectedAt: new Date('2026-10-01'), shippedAt: null,
        replacedByOrderNumber: null, replacesOrderNumber: 'ORD-1', sellingPrice: 25, discountAmount: 0,
      },
      new Date('2026-11-30')
    );
    expect(verdict).toMatchObject({ eligible: false, code: 'ALREADY_A_SECOND_CHANCE' });
  });

  it('NEGATIVE: settings that cannot be read close nothing, however many attempts', async () => {
    state.count = 9;
    settings.winbackBucketSettings.mockResolvedValue({ ...SAVED, unreadable: true });
    const { body } = await press('NO_ANSWER');
    expect(endOrder).not.toHaveBeenCalled();
    expect(body.autoClosed).toBe(false);
    expect(state.writes).toHaveLength(1);
  });

  it('NEGATIVE: a parcel already on its way is neither cancelled nor moved by a call', async () => {
    state.order.shippingStatus = 'SHIPPED';
    state.count = 5;
    await press('NO_ANSWER');
    expect(endOrder).not.toHaveBeenCalled();
    expect(state.writes).toEqual([]);
  });
});

describe('everything else is as it was', () => {
  it('a call press or an answer starts no cycle', async () => {
    for (const result of ['OPENED', 'ANSWERED']) await press(result);
    expect(settings.winbackBucketSettings).not.toHaveBeenCalled();
    expect(endOrder).not.toHaveBeenCalled();
    expect(state.writes).toEqual([]);
  });

  it('NEGATIVE: an ordinary order keeps its three, and the win-back settings are never read', async () => {
    Object.assign(state.order, { replacesOrderId: null, winbackListAt: null, winbackListUserId: null });
    state.count = 1;
    const { body } = await press('NO_ANSWER');
    expect(settings.winbackBucketSettings).not.toHaveBeenCalled();
    expect(endOrder).not.toHaveBeenCalled();
    expect(body.noAnswerLimit).toBe(3);
    expect(body).not.toHaveProperty('winbackAttempt');
    expect(state.writes).toEqual([]);
  });

  it('NEGATIVE: a replacement order that was never offered as a win-back is an ordinary order', async () => {
    state.order.winbackListAt = null;
    await press('NO_ANSWER');
    expect(settings.winbackBucketSettings).not.toHaveBeenCalled();
  });
});
