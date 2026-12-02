import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RULES_ENGINE_SETTINGS_KEY, setWinbackSetting } from '@/lib/confirmation-center/rules-engine/storage';

/**
 * «لا يرد» ON A WIN-BACK READS THE STORE'S SAVED NUMBERS, through the REAL contact door AND the REAL reader (`winbackBucketSettings` over the stored engine document):
 * «بعد X ساعة، أقصى M محاولات»; nothing saved is 24 hours and 2; a value nobody can read closes nothing.
 */

const { state, db, endOrder } = vi.hoisted(() => {
  const state = { order: {} as Record<string, unknown>, count: 0, lines: [] as Record<string, unknown>[], settings: '' };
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
    order: { updateMany: vi.fn(async () => ({ count: 1 })) },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
    company: { findUnique: vi.fn(async () => ({ settings: state.settings })) },
  };
  const endOrder = vi.fn(async (_input: Record<string, unknown>) => ({ ok: true, afterCommit: vi.fn(async () => undefined) }));
  return { state, db, endOrder };
});

vi.mock('@/lib/db', () => ({ db }));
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
  mustHoldToWork: () => true, NOT_HELD_MESSAGE: 'x', returnToThePool: vi.fn(async () => true), returnsModeOn: vi.fn(async () => false), OPEN_CONFIRMATION: ['NEW', 'IN_PROGRESS', 'POSTPONED'],
}));
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn(async () => undefined) }));
vi.mock('@/lib/desk-refusals', () => ({ logDeskRefusal: vi.fn(async () => undefined) }));
vi.mock('@/lib/call-proof-switch', () => ({ callProofOn: vi.fn(async () => false), callProofReadFailed: () => false }));
vi.mock('@/lib/no-answer-rounds-switch', () => ({ roundsSwitch: vi.fn(async () => ({ enabled: false, enabledAt: null })) }));
vi.mock('@/lib/no-answer-cadence-switch', () => ({ cadenceSince: vi.fn(async () => null) }));

import { POST } from './route';

const saved = (noAnswer: { afterHours: number; maxAttempts: number }) =>
  JSON.stringify({ [RULES_ENGINE_SETTINGS_KEY]: { v: 1, stores: { s1: setWinbackSetting(null, { noAnswer }, true, Date.parse('2026-11-29T00:00:00Z'), 'u') } } });
const press = async () => {
  const res = await POST(
    new Request('http://x/api', { method: 'POST', body: JSON.stringify({ contactMethod: 'PHONE', result: 'NO_ANSWER' }), headers: { 'Content-Type': 'application/json' } }),
    { params: Promise.resolve({ id: 'w1' }) }
  );
  return { status: res.status, body: await res.json() };
};
const hoursAhead = () => Math.round(((state.lines.at(-1)!.nextFollowUpAt as Date).getTime() - Date.now()) / 3_600_000);

beforeEach(() => {
  vi.clearAllMocks();
  state.lines = [];
  state.count = 0;
  state.settings = '{}';
  state.order = {
    id: 'w1', companyId: 'c1', storeId: 's1', confirmationStatus: 'IN_PROGRESS', shippingStatus: 'NOT_READY', shippingBatchId: null, trackingNumber: null,
    labelPrintedAt: null, claimedById: 'u1', claimedAt: null, winbackListUserId: null, nextFollowUpAt: null, followUpStatus: null,
    replacesOrderId: 'old1', winbackListAt: new Date('2026-11-26T00:00:00Z'), winbackTerms: null,
  };
});

describe('the numbers are the store’s', () => {
  it('nothing saved: 24 hours, and the second one closes', async () => {
    expect((await press()).body).toMatchObject({ autoClosed: false, noAnswerLimit: 2 });
    expect(hoursAhead()).toBe(24);
    state.count = 1;
    expect((await press()).body).toMatchObject({ autoClosed: true, winbackClosed: true });
    expect(endOrder).toHaveBeenCalledTimes(1);
  });

  it('saved 5 hours and 3 attempts: the second waits five hours, the third closes', async () => {
    state.settings = saved({ afterHours: 5, maxAttempts: 3 });
    state.count = 1;
    expect((await press()).body).toMatchObject({ autoClosed: false, winbackAttempt: { made: 2, of: 3 } });
    expect(hoursAhead()).toBe(5);
    state.count = 2;
    expect((await press()).body).toMatchObject({ autoClosed: true });
  });

  it('saved 1 attempt: the first «لا يرد» is final', async () => {
    state.settings = saved({ afterHours: 24, maxAttempts: 1 });
    expect((await press()).body).toMatchObject({ autoClosed: true, winbackClosed: true });
  });

  it('NEGATIVE: a stored value nobody can read closes nothing', async () => {
    state.settings = 'not json';
    state.count = 7;
    expect((await press()).body.autoClosed).toBe(false);
    expect(endOrder).not.toHaveBeenCalled();
  });
});
