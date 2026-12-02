import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * RE3a — THE NEW EDITOR'S SCREEN SWITCH ON THE ENGINE'S SWITCH DOOR (`{ editor }`), through the real route and storage; the database (one company row in memory), the session
 * and the audit sink are stand-ins. Pinned: same permissions as the sibling verbs (owner · read-only supervisor · agent) · OFF is one press with no check · ON needs no rule check ·
 * one audit row `RULES_EDITOR_SWITCHED` · GET reports it · saying the value it has writes nothing · an old document (no `editor`) reads OFF · `rulesEditorOn` fails closed · the
 * sibling keys are untouched.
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

import { GET, PUT } from './switch/route';
import { rulesEditorOn } from '@/lib/confirmation-center/rules-engine/engine-switch';

const req = (body: unknown) => new Request('http://localhost/x', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const docOf = () => (JSON.parse(row.settings ?? '{}') as { rulesEngine?: { stores: { s1: { current: { editor?: unknown; enabled: boolean; winback?: unknown }; previous: { rule: { editor?: unknown } }[] } } } }).rulesEngine?.stores.s1;
const json = async (res: Response): Promise<ReturnType<typeof JSON.parse>> => res.json();

beforeEach(() => {
  vi.clearAllMocks();
  row.settings = '{}';
  granted.clear();
  for (const k of ['confirmation.rules_view', 'confirmation.mode_switch']) granted.add(k);
});
afterEach(() => vi.restoreAllMocks());

describe('permissions and the body', () => {
  it('NEGATIVE: a read-only supervisor («view» without «switch») and an agent (neither) are 403 — nothing written, no audit', async () => {
    granted.delete('confirmation.mode_switch');
    expect((await PUT(req({ editor: true }))).status).toBe(403);
    granted.clear();
    expect((await PUT(req({ editor: true }))).status).toBe(403);
    expect(docOf()).toBeUndefined();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('NEGATIVE: a supervisor may read (GET) and is told she cannot switch', async () => {
    granted.delete('confirmation.mode_switch');
    const body = await json(await GET());
    expect(body.rulesEngineSwitch.editor).toBe(false);
    expect(body.rulesEngineSwitch.canSwitch).toBe(false);
  });

  it('NEGATIVE: a malformed body (not a boolean, or two keys) is 400 and writes nothing', async () => {
    for (const bad of [{ editor: 'yes' }, { editor: true, enabled: true }]) expect((await PUT(req(bad))).status).toBe(400);
    expect(docOf()).toBeUndefined();
  });
});

describe('the switch', () => {
  it('owner: ON then OFF — in the document, one audit row each, GET reports it, the engine keys stay as they were', async () => {
    const on = await PUT(req({ editor: true }));
    expect(on.status).toBe(200);
    expect((await json(on)).rulesEngineSwitch.editor).toBe(true);
    expect(docOf()?.current.editor).toEqual({ enabled: true });
    expect(docOf()?.current.enabled).toBe(false);
    expect(logAudit).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'RULES_EDITOR_SWITCHED', previousData: { rulesEditor: false }, newData: { rulesEditor: true } }));
    expect((await json(await GET())).rulesEngineSwitch.editor).toBe(true);
    expect(await rulesEditorOn('c1', 's1')).toBe(true);

    expect((await json(await PUT(req({ editor: false })))).rulesEngineSwitch.editor).toBe(false);
    expect(docOf()?.current.editor).toEqual({ enabled: false });
    expect(logAudit).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'RULES_EDITOR_SWITCHED', previousData: { rulesEditor: true }, newData: { rulesEditor: false } }));
    expect(await rulesEditorOn('c1', 's1')).toBe(false);
  });

  it('saying the value it already has writes nothing and logs nothing; OFF on a store with nothing stored creates no document', async () => {
    expect((await PUT(req({ editor: false }))).status).toBe(200);
    expect(docOf()).toBeUndefined();
    expect(logAudit).not.toHaveBeenCalled();
    await PUT(req({ editor: true }));
    logAudit.mockClear();
    await PUT(req({ editor: true }));
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('it moves in every version the store keeps, and leaves the other switches alone', async () => {
    const SAVED = '2026-11-29T00:00:00.000Z';
    const base = { version: 1, enabled: true, rules: [], plans: [], assignments: [], winback: { pull: true } };
    row.settings = JSON.stringify({ rulesEngine: { v: 1, stores: { s1: { v: 1, current: base, effectiveAt: SAVED, savedAt: SAVED, byUserId: 'u', previous: [{ rule: base, replacedAt: SAVED, byUserId: 'u' }] } } } });
    await PUT(req({ editor: true }));
    const doc = docOf();
    expect(doc?.current.editor).toEqual({ enabled: true });
    expect(doc?.previous[0].rule.editor).toEqual({ enabled: true });
    expect(doc?.current.enabled).toBe(true);
    expect(doc?.current.winback).toEqual({ pull: true });
  });
});

describe('the reader', () => {
  it('an old document (no `editor`) is OFF', async () => {
    const SAVED = '2026-11-29T00:00:00.000Z';
    const base = { version: 1, enabled: true, rules: [], plans: [], assignments: [] };
    row.settings = JSON.stringify({ rulesEngine: { v: 1, stores: { s1: { v: 1, current: base, effectiveAt: SAVED, savedAt: SAVED, byUserId: 'u', previous: [] } } } });
    expect(await rulesEditorOn('c1', 's1')).toBe(false);
    expect((await json(await GET())).rulesEngineSwitch.editor).toBe(false);
  });

  it('NEGATIVE: fails closed — no store, an unreadable document, a stored value of the wrong shape, a database error → OFF', async () => {
    expect(await rulesEditorOn('c1', '')).toBe(false);
    expect(await rulesEditorOn('', 's1')).toBe(false);
    row.settings = '{not json';
    expect(await rulesEditorOn('c1', 's1')).toBe(false);
    const SAVED = '2026-11-29T00:00:00.000Z';
    row.settings = JSON.stringify({ rulesEngine: { v: 1, stores: { s1: { v: 1, current: { version: 1, enabled: false, rules: [], plans: [], assignments: [], editor: { enabled: 'yes' } }, effectiveAt: SAVED, savedAt: SAVED, byUserId: 'u', previous: [] } } } });
    expect(await rulesEditorOn('c1', 's1')).toBe(false);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    row.settings = null;
    const bad = vi.spyOn(JSON, 'parse').mockImplementation(() => {
      throw new Error('boom');
    });
    expect(await rulesEditorOn('c1', 's1')).toBe(false);
    bad.mockRestore();
  });
});
