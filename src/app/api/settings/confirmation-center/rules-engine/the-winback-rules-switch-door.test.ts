import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * RE2c — THE WIN-BACK RULES SWITCH ON THE ENGINE'S SWITCH DOOR, through the real route, storage and conflict judge; the database (one company row in memory),
 * the session, the offers read and the audit sink are stand-ins. Pinned: same permissions as the sibling verbs · ON refused (409, nothing written) with no saved
 * rules, with a pending-only save, or with a conflicting one · OFF is one press with no check · one audit row `WINBACK_RULES_SWITCHED` · the other keys untouched ·
 * GET carries the state for the Phase 3 editor.
 */
const { row, granted, logAudit, offers } = vi.hoisted(() => ({
  row: { settings: null as string | null },
  granted: new Set<string>(),
  logAudit: vi.fn(),
  offers: { list: [] as unknown[] },
}));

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
vi.mock('@/lib/confirmation-center/desk-context', () => ({ readOfferPrices: async () => offers.list }));

import { GET, PUT } from './switch/route';
import { CENTER_SETTINGS_TODAY } from '@/lib/confirmation-center/settings-model';

const NOW = new Date('2026-12-01T09:00:00Z');
const SAVED = '2026-11-29T00:00:00.000Z';
const OTHER = { ai: { provider: 'local' }, callProof: false };
const goodRules = { afterDays: 3, reasons: [{ code: 'PRICE_TOO_HIGH', pricing: 'DISCOUNT' }], discounts: [] };
const plantRules = (winback: unknown, effectiveAt = SAVED) => {
  const doc = { v: 1, current: { ...CENTER_SETTINGS_TODAY, winback }, effectiveAt, savedAt: SAVED, byUserId: 'u', previous: [{ rule: CENTER_SETTINGS_TODAY, replacedAt: effectiveAt, byUserId: null }] };
  row.settings = JSON.stringify({ ...OTHER, confirmationCenter: { v: 1, stores: { s1: doc } } });
};
const req = (body: unknown) => new Request('http://localhost/x', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const engineOf = () => (JSON.parse(row.settings ?? '{}') as { rulesEngine?: { stores: { s1: { current: { winback?: unknown }; previous: { rule: { winback?: unknown } }[] } } } }).rulesEngine?.stores.s1;
const json = async (res: Response): Promise<ReturnType<typeof JSON.parse>> => res.json();

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  row.settings = JSON.stringify(OTHER);
  offers.list = [];
  granted.clear();
  for (const k of ['confirmation.rules_view', 'confirmation.mode_switch']) granted.add(k);
});
afterEach(() => vi.useRealTimers());

describe('permissions', () => {
  it('NEGATIVE: «view» alone (a supervisor) → 403, nothing written, no audit', async () => {
    granted.delete('confirmation.mode_switch');
    expect((await PUT(req({ winbackRules: true }))).status).toBe(403);
    expect(row.settings).toBe(JSON.stringify(OTHER));
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('NEGATIVE: «mode_switch» without «view» → 403', async () => {
    granted.delete('confirmation.rules_view');
    expect((await PUT(req({ winbackRules: true }))).status).toBe(403);
  });

  it('NEGATIVE: a malformed body is 400 and writes nothing', async () => {
    plantRules(goodRules);
    for (const bad of [{ winbackRules: 'yes' }, { winbackRules: true, enabled: true }, {}]) {
      expect((await PUT(req(bad))).status).toBe(400);
    }
    expect(engineOf()).toBeUndefined();
  });
});

describe('turning ON', () => {
  it('with saved, in-force, conflict-free rules: on, in the document, one audit row', async () => {
    plantRules(goodRules);
    const res = await PUT(req({ winbackRules: true }));
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ rulesEngineSwitch: { winbackRules: true, winbackPull: false, enabled: false } });
    expect(engineOf()?.current.winback).toEqual({ pull: false, rulesOn: true });
    expect(logAudit).toHaveBeenCalledTimes(1);
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'WINBACK_RULES_SWITCHED', companyId: 'c1', userId: 'owner', entity: 'Store', entityId: 's1', previousData: { winbackRules: false }, newData: { winbackRules: true } }));
    expect(JSON.parse(row.settings ?? '{}')).toMatchObject(OTHER);
  });

  it('NEGATIVE: no win-back rules saved → 409 WINBACK_RULES_MISSING, in Arabic, nothing written', async () => {
    const res = await PUT(req({ winbackRules: true }));
    expect(res.status).toBe(409);
    const body = await json(res);
    expect(body.code).toBe('WINBACK_RULES_MISSING');
    expect(body.errorAr).toMatch(/[؀-ۿ]/);
    expect(row.settings).toBe(JSON.stringify(OTHER));
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('NEGATIVE: rules saved but only PENDING (a pending save does not act) → refused', async () => {
    plantRules(goodRules, '2026-12-02T09:00:00.000Z');
    expect((await PUT(req({ winbackRules: true }))).status).toBe(409);
    expect(engineOf()).toBeUndefined();
  });

  it('NEGATIVE: rules with a conflict (no reason at all) → 409 WINBACK_RULES_CONFLICTS naming it, nothing written', async () => {
    plantRules({ ...goodRules, reasons: [] });
    const res = await PUT(req({ winbackRules: true }));
    expect(res.status).toBe(409);
    const body = await json(res);
    expect(body.code).toBe('WINBACK_RULES_CONFLICTS');
    expect(body.conflicts.map((c: { code: string }) => c.code)).toContain('WINBACK_NO_REASON');
    expect(engineOf()).toBeUndefined();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('saying the value it already has writes nothing and logs nothing', async () => {
    plantRules(goodRules);
    await PUT(req({ winbackRules: true }));
    logAudit.mockClear();
    const before = row.settings;
    expect((await PUT(req({ winbackRules: true }))).status).toBe(200);
    expect(row.settings).toBe(before);
    expect(logAudit).not.toHaveBeenCalled();
  });
});

describe('turning OFF', () => {
  it('is one press with no check — even while the saved rules conflict — and moves only its own key', async () => {
    plantRules(goodRules);
    await PUT(req({ winbackRules: true }));
    plantRulesKeepingEngine({ ...goodRules, reasons: [] });
    logAudit.mockClear();
    const res = await PUT(req({ winbackRules: false }));
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ rulesEngineSwitch: { winbackRules: false } });
    expect(engineOf()?.current.winback).toEqual({ pull: false, rulesOn: false });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'WINBACK_RULES_SWITCHED', previousData: { winbackRules: true }, newData: { winbackRules: false } }));
  });

  it('OFF on a store with nothing stored writes nothing', async () => {
    expect((await PUT(req({ winbackRules: false }))).status).toBe(200);
    expect(row.settings).toBe(JSON.stringify(OTHER));
    expect(logAudit).not.toHaveBeenCalled();
  });
});

function plantRulesKeepingEngine(winback: unknown) {
  const all = JSON.parse(row.settings ?? '{}') as { confirmationCenter: { stores: { s1: { current: Record<string, unknown> } } } };
  all.confirmationCenter.stores.s1.current = { ...CENTER_SETTINGS_TODAY, winback };
  row.settings = JSON.stringify(all);
}

describe('the other verbs and the GET', () => {
  it('the pull switch and the rules switch are independent, and both ride in every version', async () => {
    plantRules(goodRules);
    await PUT(req({ winbackRules: true }));
    await PUT(req({ winbackPull: true }));
    expect(engineOf()?.current.winback).toEqual({ pull: true, rulesOn: true });
    await PUT(req({ winbackPull: false }));
    expect(engineOf()?.current.winback).toEqual({ pull: false, rulesOn: true });
  });

  it('GET says the gate state (OFF by default, ON after the press)', async () => {
    expect(await json(await GET())).toMatchObject({ rulesEngineSwitch: { winbackRules: false, winbackPull: false } });
    plantRules(goodRules);
    await PUT(req({ winbackRules: true }));
    expect(await json(await GET())).toMatchObject({ rulesEngineSwitch: { winbackRules: true } });
  });
});
