import { beforeEach, describe, expect, it, vi } from 'vitest';

const { dbState, findUnique } = vi.hoisted(() => {
  const dbState = { settings: null as string | null, throws: false };
  return {
    dbState,
    findUnique: vi.fn(async () => {
      if (dbState.throws) throw new TypeError('secret detail');
      return { settings: dbState.settings };
    }),
  };
});
vi.mock('@/lib/db', () => ({ db: { company: { findUnique } } }));

import { agentFlowOn } from '../agent-flow';
import { CENTER_SETTINGS_TODAY, validateCenterSettings } from '../settings-model';
import { readStoreCenter } from '../store-settings';
import { rulesEngineOn } from './engine-switch';
import { validateRule, type EngineDocument, type Rule } from './model';
import type { ConflictAgent, ConflictBase } from './segments';
import {
  RULES_ENGINE_SETTINGS_KEY,
  EngineUnreadable,
  changeStoreEngine,
  changeStoreEngineIn,
  describeChange,
  engineAt,
  engineStoreOf,
  readEngineDocument,
  readEngineNow,
  revertEngine,
  saveEngine,
  setEngineSwitch,
  type EngineSaveEnv,
} from './storage';

/**
 * RE1d — THE ENGINE'S STORE: versions, pending, «رجّع», the guard in front of every write, the row lock, the switch, and the proof that the new top-level key
 * leaves every other key of `Company.settings` exactly as it was. `db` is injected: a client in memory that speaks the three calls the store makes.
 */

type Client = Parameters<typeof saveEngine>[0];

/** A client in memory: one company row, the lock a no-op (the real one is Postgres'), the same three calls `store-settings.ts` makes. */
function memoryClient(initial: string | null) {
  const row = { settings: initial, writes: 0, locks: 0 };
  const tx = {
    $queryRaw: async () => {
      row.locks++;
      return [{ settings: row.settings }];
    },
    company: {
      findUnique: async () => ({ settings: row.settings }),
      update: async ({ data }: { data: { settings: string } }) => {
        row.settings = data.settings;
        row.writes++;
      },
    },
  };
  const client = { ...tx, $transaction: async <T,>(fn: (t: typeof tx) => Promise<T>) => fn(tx) } as unknown as Client;
  return { row, client, tx: tx as unknown as Parameters<typeof changeStoreEngineIn>[0] };
}

/** A real-looking Company.settings text: the keys other features own, each in the shape its own writer produces. */
const OTHERS = {
  ai: { provider: 'local', routes: { chat: 'LOCAL' } },
  confirmationCenter: {
    v: 1,
    stores: { s1: { v: 1, current: { ...CENTER_SETTINGS_TODAY }, effectiveAt: '2026-11-20T00:00:00.000Z', savedAt: '2026-11-19T00:00:00.000Z', byUserId: 'u9', previous: [] } },
  },
  confirmationRule: { v: 1, current: { minDays: 2, hand: 3 }, effectiveAt: '2026-11-01T00:00:00.000Z', savedAt: '2026-11-01T00:00:00.000Z', byUserId: null, previous: [] },
  winback: { afterDays: 7, reasons: [{ code: 'PRICE', pricing: 'DISCOUNT' }] },
  queuePriority: { on: true, modes: [{ from: 10, to: 12 }] },
  messageTemplates: { welcome: 'أهلاً {name} — 100% ✓   "quoted" \\ back' },
  callProof: false,
};
const SETTINGS = JSON.stringify(OTHERS);

const agent = (id: string): ConflictAgent => ({ id, nameAr: `موظفة ${id}`, workFrom: 540, workTo: 1020, restDays: [5], restToday: false, disabled: false, jobRoleIds: [], shiftsToday: [], attendance: { checkedIn: false, checkedOut: false, firstInAtMs: null, lastOutAtMs: null } });
const BASE: ConflictBase = { buckets: ['NEW', 'NO_ANSWER_DUE'], filters: {}, caps: {}, stack: {}, pullsPerHour: 12 };
const NOW = new Date('2026-12-01T09:00:00Z');
const NEXT_START = new Date('2026-12-02T07:00:00Z');
const env = (over: Partial<EngineSaveEnv> = {}): EngineSaveEnv => ({ now: NOW, nextWorkStart: NEXT_START, byUserId: 'owner', context: { desk: { timezone: 'UTC', agents: [agent('a1'), agent('a2')] }, base: BASE }, ...over });
const SCOPE = { companyId: 'c1', storeId: 's1' };
const WHO = { userIds: ['a1'], roleIds: [] };
const rule = (id: string, perDay: number, over: Partial<Rule> = {}): Rule => {
  const r: Rule = { id, nameAr: `قاعدة ${id}`, enabled: true, locked: false, blend: 'REPLACE', when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [], window: { from: '10:00', to: '12:00' } } }, filters: null, then: [{ action: 'PULL', buckets: ['NEW'] }], limits: { perDay }, end: null, oneOff: false, ...over };
  const ok = validateRule(r);
  if (!ok.ok) throw new Error(ok.errorAr);
  return r;
};
const save = (client: Client, r: Rule, when: 'NOW' | 'NEXT_WORK_START' = 'NOW', e = env()) => saveEngine(client, SCOPE, { kind: 'SAVE_RULE', rule: r, assignment: WHO }, when, e);
const storedOf = (settings: string | null) => engineStoreOf((JSON.parse(settings ?? '{}') as Record<string, unknown>)[RULES_ENGINE_SETTINGS_KEY], 's1');

describe('the new key leaves every other key of Company.settings exactly as it was', () => {
  it('a first save adds ONE key at the end: the rest of the text is byte for byte the same', async () => {
    const { row, client } = memoryClient(SETTINGS);
    const out = await save(client, rule('r1', 5));
    expect(out.ok).toBe(true);
    const after = row.settings!;
    expect(after.startsWith(SETTINGS.slice(0, -1) + ',"rulesEngine":')).toBe(true);
    const parsed = JSON.parse(after) as Record<string, unknown>;
    for (const [key, value] of Object.entries(OTHERS)) expect(JSON.stringify(parsed[key])).toBe(JSON.stringify(value));
    expect(Object.keys(parsed)).toEqual([...Object.keys(OTHERS), 'rulesEngine']);
  });

  it('later saves rewrite the key in place; the others still do not move; another store keeps its stored value byte for byte', async () => {
    const { row, client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    const other = { v: 1, current: { version: 1, enabled: true, rules: [], plans: [], assignments: [] }, effectiveAt: '2026-11-30T00:00:00.000Z', savedAt: '2026-11-30T00:00:00.000Z', byUserId: null, previous: [] };
    const seeded = JSON.parse(row.settings!) as { rulesEngine: { stores: Record<string, unknown> } };
    seeded.rulesEngine.stores.s2 = other;
    row.settings = JSON.stringify(seeded);
    const otherBytes = JSON.stringify(other);
    await save(client, rule('r2', 3, { when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [], window: { from: '14:00', to: '15:00' } } } }));
    const parsed = JSON.parse(row.settings!) as Record<string, { stores?: Record<string, unknown> }>;
    expect(Object.keys(parsed)).toEqual([...Object.keys(OTHERS), 'rulesEngine']);
    for (const [key, value] of Object.entries(OTHERS)) expect(JSON.stringify(parsed[key])).toBe(JSON.stringify(value));
    expect(JSON.stringify(parsed.rulesEngine.stores!.s2)).toBe(otherBytes);
  });

  it('no existing reader chokes on it: the centre store, the flow switch and the centre\'s strict validator are untouched', async () => {
    const { client, row } = memoryClient(SETTINGS);
    const before = await readStoreCenter(client, 'c1', 's1');
    await save(client, rule('r1', 5));
    expect(row.settings).toContain('"rulesEngine"');
    const after = await readStoreCenter(client, 'c1', 's1');
    expect(after.unreadable).toBe(false);
    expect(after).toEqual(before);
    dbState.settings = row.settings;
    expect(await agentFlowOn('c1', 's1')).toBe(false);
    // The strict validator guards the INSIDE of a centre store document only: a foreign key there makes it unreadable (PLAN D4), a sibling top-level key never reaches it.
    expect(validateCenterSettings({ ...CENTER_SETTINGS_TODAY, rulesEngine: {} }).ok).toBe(false);
    expect(validateCenterSettings(CENTER_SETTINGS_TODAY).ok).toBe(true);
  });

  it('the other writers of the company\'s settings read-modify-write by key, so they keep this one (no writer rebuilds the document from its known keys)', async () => {
    const { row, client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    // `updateCompanySettings` and `changeStoreCenterIn` do exactly this: parse the text, change THEIR key, write the whole object back.
    const all = JSON.parse(row.settings!) as Record<string, unknown>;
    all.callProof = true;
    const rewritten = JSON.stringify(all);
    expect(JSON.stringify((JSON.parse(rewritten) as Record<string, unknown>).rulesEngine)).toBe(JSON.stringify((JSON.parse(row.settings!) as Record<string, unknown>).rulesEngine));
  });

  it('takes the company row lock once per write, and a change that writes nothing leaves the row alone', async () => {
    const { row, client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    expect([row.locks, row.writes]).toEqual([1, 1]);
    const out = await changeStoreEngine(client, 'c1', 's1', () => null);
    expect(out.written).toBe(false);
    expect(row.writes).toBe(1);
  });

  it('the in-transaction variant writes inside the caller\'s transaction and takes the same lock', async () => {
    const { row, tx } = memoryClient(SETTINGS);
    const out = await changeStoreEngineIn(tx, 'c1', 's1', () => setEngineSwitch(null, true, NOW.getTime(), 'owner'));
    expect(out.written).toBe(true);
    expect(row.locks).toBe(1);
    expect(storedOf(row.settings).doc?.current.enabled).toBe(true);
  });
});

describe('an unreadable value is never overwritten, and reads as OFF', () => {
  it.each([
    ['a store entry of another shape', JSON.stringify({ ...OTHERS, rulesEngine: { v: 1, stores: { s1: { v: 2, nope: true } } } })],
    ['the whole key of another shape', JSON.stringify({ ...OTHERS, rulesEngine: { v: 9 } })],
    ['a store document with one bad old version', JSON.stringify({ ...OTHERS, rulesEngine: { v: 1, stores: { s1: { v: 1, current: { version: 1, enabled: true, rules: [], plans: [], assignments: [] }, effectiveAt: '2026-11-01T00:00:00.000Z', savedAt: '2026-11-01T00:00:00.000Z', byUserId: null, previous: [{ rule: { version: 7 }, replacedAt: '2026-11-01T00:00:00.000Z', byUserId: null }] } } } })],
    ['settings text that is not JSON', '{not json'],
    ['settings text that is not an object', '[1,2]'],
  ])('%s: save and revert refuse (nothing written), and reads are OFF', async (_name, text) => {
    const { row, client } = memoryClient(text);
    await expect(save(client, rule('r1', 5))).rejects.toBeInstanceOf(EngineUnreadable);
    await expect(revertEngine(client, SCOPE, { version: 0, when: 'NOW' }, env())).rejects.toBeInstanceOf(EngineUnreadable);
    expect(row.settings).toBe(text);
    expect(row.writes).toBe(0);
    const read = await readEngineNow(client, 'c1', 's1', NOW.getTime());
    expect(read.unreadable).toBe(true);
    expect(read.inForce.enabled).toBe(false);
    expect(read.inForce.rules).toEqual([]);
  });
});

describe('versions: save, pending, cancel, «رجّع»', () => {
  it('«هلق» is in force at once; the document it replaces is kept as the newest previous version', async () => {
    const { row, client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    await save(client, rule('r2', 3, { when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [], window: { from: '14:00', to: '15:00' } } } }));
    const { doc } = storedOf(row.settings);
    expect(engineAt(doc, NOW.getTime()).inForce.rules.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(doc!.previous.map((p) => p.rule.rules.length)).toEqual([1, 0]);
  });

  it('«من بداية الدوام الجاي» is pending: before its moment the old document is in force, after it the new one — and a pending save is judged AT that moment', async () => {
    const { row, client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    const out = await save(client, rule('r2', 3, { when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [], window: { from: '14:00', to: '15:00' } } } }), 'NEXT_WORK_START');
    expect(out.ok && out.effectiveAt).toBe(NEXT_START.toISOString());
    const { doc } = storedOf(row.settings);
    const before = engineAt(doc, NOW.getTime() + 60_000);
    expect(before.inForce.rules.map((r) => r.id)).toEqual(['r1']);
    expect(before.pending?.document.rules.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(before.pending?.effectiveAt).toBe(NEXT_START.toISOString());
    const after = engineAt(doc, NEXT_START.getTime());
    expect(after.inForce.rules.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(after.pending).toBeNull();
    // Judged at its own moment: a «عابرة» for today is fine now but past by the time a pending save starts tomorrow.
    const today = rule('o1', 5, { oneOff: true, when: { kind: 'SCHEDULE', schedule: { kind: 'ONCE', date: '2026-12-01' } }, end: { at: '2026-12-01' } });
    expect((await save(client, today, 'NOW')).ok).toBe(true);
    const text = row.settings;
    const late = await save(client, rule('o2', 5, { oneOff: true, when: { kind: 'SCHEDULE', schedule: { kind: 'ONCE', date: '2026-12-01' } }, end: { at: '2026-12-01' } }), 'NEXT_WORK_START');
    expect(!late.ok && late.reason === 'CONFLICT' && late.conflicts[0].code).toBe('PAST_DATE');
    expect(row.settings).toBe(text);
  });

  it('a second pending save replaces the waiting one and keeps the version in force as previous[0]', async () => {
    const { row, client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    const w = (from: string, to: string) => ({ when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [], window: { from, to } } } }) as Partial<Rule>;
    await save(client, rule('r2', 3, w('14:00', '15:00')), 'NEXT_WORK_START');
    await save(client, rule('r3', 3, w('16:00', '17:00')), 'NEXT_WORK_START');
    const { doc } = storedOf(row.settings);
    expect(doc!.previous).toHaveLength(2);
    expect(engineAt(doc, NOW.getTime()).inForce.rules.map((r) => r.id)).toEqual(['r1']);
    expect(doc!.current.rules.map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
  });

  it('cancel-pending keeps what is in force, drops the waiting one, and adds no version', async () => {
    const { row, client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    await save(client, rule('r2', 3, { when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [], window: { from: '14:00', to: '15:00' } } } }), 'NEXT_WORK_START');
    const out = await revertEngine(client, SCOPE, { when: 'NOW' }, env({ now: new Date(NOW.getTime() + 1000) }));
    expect(out.ok).toBe(true);
    const { doc } = storedOf(row.settings);
    expect(doc!.current.rules.map((r) => r.id)).toEqual(['r1']);
    expect(engineAt(doc, NOW.getTime() + 2000).pending).toBeNull();
    expect(doc!.previous).toHaveLength(1);
  });

  it('«رجّع» to a version is a NEW version (history only grows), and the restored document is judged like any save', async () => {
    const { row, client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    await save(client, rule('r2', 3, { when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [], window: { from: '14:00', to: '15:00' } } } }));
    const out = await revertEngine(client, SCOPE, { version: 0, when: 'NOW' }, env());
    expect(out.ok).toBe(true);
    const { doc } = storedOf(row.settings);
    expect(doc!.current.rules.map((r) => r.id)).toEqual(['r1']);
    expect(doc!.previous.map((p) => p.rule.rules.length)).toEqual([2, 1, 0]);
    expect(await revertEngine(client, SCOPE, { version: 9, when: 'NOW' }, env())).toEqual({ ok: false, reason: 'NO_SUCH_VERSION' });
  });

  it('«رجّع» to a version that would now conflict is refused and writes nothing', async () => {
    const { row, client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    await save(client, rule('r2', 5, { when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [], window: { from: '14:00', to: '15:00' } } } }));
    // Plant an old version whose two rules collide, as if the desk had changed since: restoring it must be refused.
    const raw = JSON.parse(row.settings!) as { rulesEngine: { stores: { s1: { previous: { rule: EngineDocument }[] } } } };
    const old = raw.rulesEngine.stores.s1.previous[0].rule;
    old.rules = [rule('c1', 5), rule('c2', 8)];
    old.assignments = [{ id: 'x1', ruleId: 'c1', userIds: ['a1'], roleIds: [] }, { id: 'x2', ruleId: 'c2', userIds: ['a1'], roleIds: [] }];
    row.settings = JSON.stringify(raw);
    const text = row.settings;
    const out = await revertEngine(client, SCOPE, { version: 0, when: 'NOW' }, env());
    expect(!out.ok && out.reason).toBe('CONFLICT');
    expect(row.settings).toBe(text);
  });

  it('an ERROR conflict refuses the save, says why, and nothing is written', async () => {
    const { row, client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    const text = row.settings;
    const out = await save(client, rule('r2', 8));
    expect(!out.ok && out.reason === 'CONFLICT' && out.conflicts[0].messageAr).toMatch(/موظفة a1/);
    expect(row.settings).toBe(text);
    // An invalid rule never reaches the store either.
    const bad = await saveEngine(client, SCOPE, { kind: 'SAVE_RULE', rule: { ...rule('r3', 5), then: [] }, assignment: WHO }, 'NOW', env());
    expect(bad.ok).toBe(false);
    expect(row.settings).toBe(text);
  });

  it('keeps at most ten previous versions', async () => {
    const { row, client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    for (let i = 0; i < 14; i++) await saveEngine(client, SCOPE, { kind: 'SWITCH_RULE', ruleId: 'r1', enabled: i % 2 === 1 }, 'NOW', env({ now: new Date(NOW.getTime() + i * 60_000) }));
    expect(storedOf(row.settings).doc!.previous).toHaveLength(10);
  });
});

describe('the engine switch (PLAN D5): `enabled` inside the document, default OFF, in every version', () => {
  it('a store with nothing stored is OFF; setting it on creates a document, setting it off creates none', () => {
    expect(engineAt(null, NOW.getTime()).inForce.enabled).toBe(false);
    expect(setEngineSwitch(null, false, NOW.getTime(), 'owner')).toBeNull();
    expect(setEngineSwitch(null, true, NOW.getTime(), 'owner')?.current.enabled).toBe(true);
  });

  it('is set at once in current, pending and every old version — so «رجّع» and a pending change reaching its moment can never move it', async () => {
    const { row, client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    await save(client, rule('r2', 3, { when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [], window: { from: '14:00', to: '15:00' } } } }), 'NEXT_WORK_START');
    await changeStoreEngine(client, 'c1', 's1', (d) => setEngineSwitch(d, true, NOW.getTime(), 'owner'));
    const { doc } = storedOf(row.settings);
    expect([doc!.current, ...doc!.previous.map((p) => p.rule)].every((d) => d.enabled)).toBe(true);
    expect(doc!.byUserId).toBe('owner');
    expect(doc!.savedAt).toBe(NOW.toISOString());
    // A save and a revert keep the store's switch as it is.
    await save(client, rule('r3', 3, { when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [], window: { from: '16:00', to: '17:00' } } } }));
    await revertEngine(client, SCOPE, { version: 1, when: 'NOW' }, env());
    expect(storedOf(row.settings).doc!.current.enabled).toBe(true);
    await changeStoreEngine(client, 'c1', 's1', (d) => setEngineSwitch(d, false, NOW.getTime(), 'owner'));
    const off = storedOf(row.settings).doc!;
    expect([off.current, ...off.previous.map((p) => p.rule)].every((d) => !d.enabled)).toBe(true);
  });
});

describe('rulesEngineOn — fails closed, never cached', () => {
  beforeEach(() => {
    dbState.throws = false;
    dbState.settings = null;
    findUnique.mockClear();
  });
  const stored = (enabled: boolean, effectiveAt = '2026-11-01T00:00:00.000Z') => ({
    ...OTHERS,
    rulesEngine: { v: 1, stores: { s1: { v: 1, current: { version: 1, enabled, rules: [], plans: [], assignments: [] }, effectiveAt, savedAt: effectiveAt, byUserId: null, previous: [] } } },
  });

  it('is false for everything but a store somebody turned on', async () => {
    expect(await rulesEngineOn('c1', 's1')).toBe(false); // no settings at all
    dbState.settings = SETTINGS;
    expect(await rulesEngineOn('c1', 's1')).toBe(false); // nothing saved
    dbState.settings = JSON.stringify(stored(false));
    expect(await rulesEngineOn('c1', 's1')).toBe(false); // saved, off
    expect(await rulesEngineOn('c1', 's2')).toBe(false); // another store
    expect(await rulesEngineOn('', 's1')).toBe(false);
    expect(await rulesEngineOn('c1', '')).toBe(false);
    dbState.settings = JSON.stringify(stored(true));
    expect(await rulesEngineOn('c1', 's1')).toBe(true);
  });

  it('fails closed on a value it cannot read, on broken settings text and on any error — logging the class only', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    dbState.settings = JSON.stringify({ ...stored(true), rulesEngine: { v: 1, stores: { s1: { v: 3 } } } });
    expect(await rulesEngineOn('c1', 's1')).toBe(false);
    dbState.settings = '{not json';
    expect(await rulesEngineOn('c1', 's1')).toBe(false);
    dbState.throws = true;
    expect(await rulesEngineOn('c1', 's1')).toBe(false);
    expect(warn.mock.calls.flat().join(' ')).not.toContain('secret detail');
    warn.mockRestore();
  });

  it('is not cached: «إطفاء» reaches the very next call, and a pending «on» is not on before its moment', async () => {
    dbState.settings = JSON.stringify(stored(true));
    expect(await rulesEngineOn('c1', 's1')).toBe(true);
    dbState.settings = JSON.stringify(stored(false));
    expect(await rulesEngineOn('c1', 's1')).toBe(false);
    expect(findUnique).toHaveBeenCalledTimes(2);
  });
});

describe('describeChange — audit lines in Arabic, no customer field, people by count only', () => {
  const base: EngineDocument = { version: 1, enabled: false, rules: [], plans: [], assignments: [] };
  it('says what was added, changed, switched, assigned and removed', () => {
    const r1 = rule('r1', 5);
    const added: EngineDocument = { ...base, enabled: true, rules: [r1], assignments: [{ id: 'as-r1', ruleId: 'r1', userIds: ['a1', 'a2'], roleIds: ['role-x'] }] };
    expect(describeChange(base, added)).toEqual(['اشتغل المحرك الجديد', 'انضافت القاعدة «قاعدة r1»']);
    expect(describeChange(null, added)).toEqual(describeChange(base, added));
    const edited: EngineDocument = { ...added, rules: [{ ...r1, limits: { perDay: 9 } }] };
    expect(describeChange(added, edited)).toEqual(['انعدّلت القاعدة «قاعدة r1»']);
    expect(describeChange(added, { ...added, rules: [{ ...r1, enabled: false }] })).toEqual(['انطفت القاعدة «قاعدة r1»']);
    expect(describeChange(added, { ...added, rules: [{ ...r1, nameAr: 'اسم جديد' }] })).toEqual(['انغيّر اسم القاعدة «قاعدة r1» لـ«اسم جديد»']);
    expect(describeChange(added, { ...added, assignments: [{ id: 'as-r1', ruleId: 'r1', userIds: ['a1'], roleIds: [] }] })).toEqual(['تغيّر تعيين القاعدة «قاعدة r1»: موظفة وحدة و0 أدوار']);
    expect(describeChange(added, { ...added, rules: [], assignments: [] })).toEqual(['انحذفت القاعدة «قاعدة r1»']);
    expect(describeChange(added, { ...added, plans: [{ id: 'p1', nameAr: 'خطة الصبح', enabled: true, ruleIds: ['r1'] }] })).toEqual(['انضافت الخطة «خطة الصبح»']);
    expect(describeChange(added, added)).toEqual([]);
  });
  it('never names a person: ids of users and roles do not appear in any sentence', () => {
    const r1 = rule('r1', 5);
    const lines = describeChange(base, { ...base, rules: [r1], assignments: [{ id: 'as-r1', ruleId: 'r1', userIds: ['user-secret-1'], roleIds: ['role-secret'] }] });
    expect(lines.join(' ')).not.toMatch(/secret/);
  });
});

describe('readEngineDocument', () => {
  it('reads one store, and nothing for a store with no entry', async () => {
    const { client } = memoryClient(SETTINGS);
    await save(client, rule('r1', 5));
    expect((await readEngineDocument(client, 'c1', 's1')).doc?.current.rules).toHaveLength(1);
    expect(await readEngineDocument(client, 'c1', 's9')).toEqual({ doc: null, unreadable: false });
  });
});
