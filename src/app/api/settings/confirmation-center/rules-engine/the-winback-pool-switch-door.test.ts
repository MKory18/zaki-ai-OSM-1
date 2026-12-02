import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * RE2d — THE SHARED-POOL SWITCH ON THE ENGINE'S SWITCH DOOR (`{ winbackPool }`), through the real route, storage, gate and conflict judge; the database (one company row
 * in memory), the session, the offers read and the audit sink are stand-ins. Pinned: same permissions as the sibling verbs · ON refused (409, in Arabic, nothing written)
 * while `winbackRules` is OFF, while the girls' flow is OFF, with no saved rules or a conflicting one · OFF is one press with no check · one audit row
 * `WINBACK_POOL_SWITCHED` · GET reports it and says why the pool only waits when `winbackPull` is OFF · the sibling keys are untouched.
 */
const { row, granted, logAudit } = vi.hoisted(() => ({ row: { settings: null as string | null }, granted: new Set<string>(), logAudit: vi.fn() }));

vi.mock('@/lib/db', () => {
  const tx = {
    $queryRaw: async () => [{ settings: row.settings }],
    company: {
      findUnique: async () => ({ settings: row.settings }),
      update: async ({ data }: { data: { settings: string } }) => {
        row.settings = data.settings;
      },
    },
  };
  return { db: { ...tx, $transaction: async <T,>(fn: (t: typeof tx) => Promise<T>) => fn(tx) } };
});
vi.mock('@/lib/geo-context', () => ({
  requireContext: async () => ({ user: { id: 'owner' }, companyId: 'c1', storeId: 's1', countryId: 'k1', country: { timezone: 'Asia/Amman', workHoursStart: '09:00', workHoursEnd: '17:00', weekendDays: [5, 6] } }),
}));
vi.mock('@/lib/authorization', () => ({
  requirePermission: async (k: string) => {
    if (!granted.has(k)) throw new Error(`Forbidden: missing required permission ${k}`);
    return { id: 'owner' };
  },
  can: (_u: unknown, k: string) => granted.has(k),
}));
vi.mock('@/lib/audit', () => ({ logAudit: (...a: unknown[]) => logAudit(...a) }));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: () => ({ allowed: true, retryAfterSec: 1 }) }));
vi.mock('@/lib/confirmation-center/desk-context', () => ({ readOfferPrices: async () => [] }));

import { GET, PUT } from './switch/route';
import { CENTER_SETTINGS_TODAY } from '@/lib/confirmation-center/settings-model';

const SAVED = '2026-11-29T00:00:00.000Z';
const goodRules = { afterDays: 3, reasons: [{ code: 'PRICE_TOO_HIGH', pricing: 'DISCOUNT' }], discounts: [] };
const plantRules = (winback: unknown, agentFlow: 'NEW' | 'OLD' = 'NEW') => {
  const doc = { v: 1, current: { ...CENTER_SETTINGS_TODAY, agentFlow, winback }, effectiveAt: SAVED, savedAt: SAVED, byUserId: 'u', previous: [] };
  row.settings = JSON.stringify({ confirmationCenter: { v: 1, stores: { s1: doc } } });
};
const req = (body: unknown) => new Request('http://localhost/x', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const winbackOf = () => (JSON.parse(row.settings ?? '{}') as { rulesEngine?: { stores: { s1: { current: { winback?: unknown } } } } }).rulesEngine?.stores.s1.current.winback;
const json = async (res: Response): Promise<ReturnType<typeof JSON.parse>> => res.json();

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T09:00:00Z'));
  row.settings = '{}';
  granted.clear();
  for (const k of ['confirmation.rules_view', 'confirmation.mode_switch']) granted.add(k);
});
afterEach(() => vi.useRealTimers());

describe('permissions and the body', () => {
  it('NEGATIVE: «view» alone → 403, nothing written, no audit; «switch» without «view» → 403', async () => {
    plantRules(goodRules);
    granted.delete('confirmation.mode_switch');
    expect((await PUT(req({ winbackPool: true }))).status).toBe(403);
    granted.add('confirmation.mode_switch');
    granted.delete('confirmation.rules_view');
    expect((await PUT(req({ winbackPool: true }))).status).toBe(403);
    expect(winbackOf()).toBeUndefined();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('NEGATIVE: a malformed body is 400 and writes nothing', async () => {
    plantRules(goodRules);
    for (const bad of [{ winbackPool: 'yes' }, { winbackPool: true, enabled: true }]) expect((await PUT(req(bad))).status).toBe(400);
    expect(winbackOf()).toBeUndefined();
  });
});

describe('turning ON', () => {
  it('with the rules acting (flow ON, winbackRules ON, saved rules): on, in the document, one audit row, the other keys kept', async () => {
    plantRules(goodRules);
    await PUT(req({ winbackRules: true }));
    await PUT(req({ winbackPull: true }));
    logAudit.mockClear();
    const res = await PUT(req({ winbackPool: true }));
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ rulesEngineSwitch: { winbackPool: true, winbackRules: true, winbackPull: true, winbackPoolNoteAr: null } });
    expect(winbackOf()).toEqual({ pull: true, rulesOn: true, sharedPool: true });
    expect(logAudit).toHaveBeenCalledTimes(1);
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'WINBACK_POOL_SWITCHED', companyId: 'c1', userId: 'owner', entity: 'Store', entityId: 's1', previousData: { winbackPool: false }, newData: { winbackPool: true } }));
  });

  it('NEGATIVE: winbackRules OFF (no INERT switch) → 409 WINBACK_POOL_NEEDS_RULES in Arabic, nothing written, no audit', async () => {
    plantRules(goodRules);
    const res = await PUT(req({ winbackPool: true }));
    expect(res.status).toBe(409);
    const body = await json(res);
    expect(body.code).toBe('WINBACK_POOL_NEEDS_RULES');
    expect(body.errorAr).toMatch(/[؀-ۿ]/);
    expect(winbackOf()).toBeUndefined();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('NEGATIVE: the girls’ flow OFF → refused the same way', async () => {
    plantRules(goodRules);
    await PUT(req({ winbackRules: true }));
    plantRules(goodRules, 'OLD');
    row.settings = JSON.stringify({ ...JSON.parse(row.settings ?? '{}'), rulesEngine: { v: 1, stores: { s1: { v: 1, current: { version: 1, enabled: false, rules: [], plans: [], assignments: [], winback: { pull: false, rulesOn: true } }, effectiveAt: SAVED, savedAt: SAVED, byUserId: null, previous: [] } } } });
    expect((await json(await PUT(req({ winbackPool: true })))).code).toBe('WINBACK_POOL_NEEDS_RULES');
  });

  it('NEGATIVE: the saved rules went missing or conflict while the rules switch is ON → refused with the rules’ own code', async () => {
    plantRules(goodRules);
    await PUT(req({ winbackRules: true }));
    plantRules({ ...goodRules, reasons: [] });
    const all = JSON.parse(row.settings ?? '{}') as Record<string, unknown>;
    row.settings = JSON.stringify({ ...all, rulesEngine: { v: 1, stores: { s1: { v: 1, current: { version: 1, enabled: false, rules: [], plans: [], assignments: [], winback: { pull: false, rulesOn: true } }, effectiveAt: SAVED, savedAt: SAVED, byUserId: null, previous: [] } } } });
    const res = await PUT(req({ winbackPool: true }));
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe('WINBACK_RULES_CONFLICTS');
    expect(winbackOf()).toEqual({ pull: false, rulesOn: true });
  });

  it('saying the value it already has writes nothing and logs nothing', async () => {
    plantRules(goodRules);
    await PUT(req({ winbackRules: true }));
    await PUT(req({ winbackPool: true }));
    logAudit.mockClear();
    const before = row.settings;
    expect((await PUT(req({ winbackPool: true }))).status).toBe(200);
    expect(row.settings).toBe(before);
    expect(logAudit).not.toHaveBeenCalled();
  });
});

describe('turning OFF, and the GET', () => {
  it('OFF is one press with no check — even with the rules switched off underneath — and logs the change', async () => {
    plantRules(goodRules);
    await PUT(req({ winbackRules: true }));
    await PUT(req({ winbackPool: true }));
    logAudit.mockClear();
    plantRules(goodRules, 'OLD');
    row.settings = JSON.stringify({ ...JSON.parse(row.settings ?? '{}'), rulesEngine: { v: 1, stores: { s1: { v: 1, current: { version: 1, enabled: false, rules: [], plans: [], assignments: [], winback: { pull: false, rulesOn: false, sharedPool: true } }, effectiveAt: SAVED, savedAt: SAVED, byUserId: null, previous: [] } } } });
    const res = await PUT(req({ winbackPool: false }));
    expect(res.status).toBe(200);
    expect(winbackOf()).toEqual({ pull: false, rulesOn: false, sharedPool: false });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'WINBACK_POOL_SWITCHED', previousData: { winbackPool: true }, newData: { winbackPool: false } }));
  });

  it('OFF on a store with nothing stored writes nothing', async () => {
    expect((await PUT(req({ winbackPool: false }))).status).toBe(200);
    expect(row.settings).toBe('{}');
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('turning the win-back rules OFF takes the pool off with it', async () => {
    plantRules(goodRules);
    await PUT(req({ winbackRules: true }));
    await PUT(req({ winbackPool: true }));
    await PUT(req({ winbackRules: false }));
    expect(winbackOf()).toEqual({ pull: false, rulesOn: false, sharedPool: false });
  });

  it('GET: OFF by default; ON with the pull OFF says, in Arabic, why the pool only waits; ON with the pull ON says nothing', async () => {
    expect(await json(await GET())).toMatchObject({ rulesEngineSwitch: { winbackPool: false, winbackPoolNoteAr: null } });
    plantRules(goodRules);
    await PUT(req({ winbackRules: true }));
    await PUT(req({ winbackPool: true }));
    const waiting = (await json(await GET())).rulesEngineSwitch;
    expect(waiting.winbackPool).toBe(true);
    expect(waiting.winbackPoolNoteAr).toMatch(/[؀-ۿ]/);
    await PUT(req({ winbackPull: true }));
    expect(await json(await GET())).toMatchObject({ rulesEngineSwitch: { winbackPool: true, winbackPoolNoteAr: null } });
  });
});
