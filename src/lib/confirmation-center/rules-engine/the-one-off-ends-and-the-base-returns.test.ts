import { World, at, minutesBefore, pullFrom, rule, where, COUNTRY } from './pull-proof-world';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * RE2f PROOF — THE END OF A ONE-OFF («قاعدة عابرة»). The real chain: the rules door (`PUT /api/settings/confirmation-center/rules-engine`) writes the one-off, the real
 * `POST /api/confirmation/pull` follows it while it runs and returns to the base BY ITSELF when it ends (before any job has run), the real `rules-engine-ends` job writes
 * the end down once (an audit line and one notice), and the buttons «مدّدها» · «خلّصها هلق» · «خليها دايمة» · «استعمليها تاني» go through the same door. The clock is injected.
 * (Not a `.proof.test.ts`: no registry entry is flipped by this file — it proves the life of a rule, not an entry.)
 */

const { sink, store } = vi.hoisted(() => ({
  sink: { audit: [] as Record<string, unknown>[], notices: [] as Record<string, unknown>[] },
  store: { companyId: '', id: '' },
}));
vi.mock('@/lib/audit', () => ({ logAudit: async (row: Record<string, unknown>) => void sink.audit.push(row) }));
vi.mock('@/lib/notification', () => ({ createNotification: async (row: Record<string, unknown>) => (sink.notices.push(row), 1) }));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: () => ({ allowed: true, retryAfterSec: 0 }) }));
vi.mock('@/lib/jobs/definitions/shared', () => ({ activeStores: async () => [{ id: store.id, companyId: store.companyId, country: COUNTRY }] }));

let pullRoute: () => Promise<Response>;
let door: { PUT: (r: Request) => Promise<Response>; POST: (r: Request) => Promise<Response> };
let switchDoor: { PUT: (r: Request) => Promise<Response> };
let job: { run: (ctx: never) => Promise<{ processed: number; detail?: string }> };
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  pullRoute = (await import('@/app/api/confirmation/pull/route')).POST;
  door = await import('@/app/api/settings/confirmation-center/rules-engine/route');
  switchDoor = await import('@/app/api/settings/confirmation-center/rules-engine/switch/route');
  job = (await import('@/lib/jobs/definitions/rules-engine-ends')).rulesEngineEnds as never;
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  sink.audit.length = 0;
  sink.notices.length = 0;
});

// ───────────────────────── the world ─────────────────────────

type Doc = { rules: { id: string; oneOff: boolean; enabled: boolean; endedAt?: string; endReason?: string; end: unknown }[]; previous?: unknown };

/** Two girls: the one-off is a1's, and a2 keeps every bucket covered (a rule that narrows the only girl would be a coverage gap, refused). A store whose engine is on, with orders in «new» (the base deals it first) and in «no answer» (what the one-off pulls from). */
function world(): World {
  const w = new World(['a1', 'a2']);
  store.companyId = w.ids.companyId;
  store.id = w.ids.storeId;
  w.order({ id: 'new-1', createdAt: minutesBefore(w.now, 900) });
  for (const n of [1, 2, 3]) w.order({ id: `na-${n}`, createdAt: minutesBefore(w.now, 800 - n), confirmationStatus: 'NO_ANSWER', attempts: 1 });
  w.order({ id: 'new-2', createdAt: minutesBefore(w.now, 700) });
  w.setEngine([], ['a1'], true);
  return w;
}

const oneOff = (id: string, end: Record<string, unknown>, over: Record<string, unknown> = {}) => rule(id, { oneOff: true, end, then: [pullFrom(['NO_ANSWER_DUE'])], ...over } as never);
const save = (w: World, r: ReturnType<typeof rule>, who = ['a1'], when: 'NOW' | 'NEXT_WORK_START' = 'NOW') =>
  w.door(door.PUT, 'PUT', { change: { kind: 'SAVE_RULE', rule: r, assignment: { userIds: who, roleIds: [] } }, when });
const press = (w: World, change: Record<string, unknown>) => w.door(door.PUT, 'PUT', { change });
const stored = (w: World): { current: Doc; previous: { rule: Doc }[] } => (JSON.parse(w.mem.row('company', w.ids.companyId).settings as string) as { rulesEngine: { stores: Record<string, { current: Doc; previous: { rule: Doc }[] }> } }).rulesEngine.stores[w.ids.storeId];
const ruleOf = (w: World, id: string) => stored(w).current.rules.find((r) => r.id === id);
const settings = (w: World): string => w.mem.row('company', w.ids.companyId).settings as string;
/** The caches of the engine live thirty seconds: one minute later the pull sees what the door or the job wrote. */
const settle = (w: World): void => w.advance(1);
const tick = async (w: World) => job.run({ now: w.now } as never);
const ended = () => sink.audit.filter((a) => a.action === 'RULES_ENGINE_ONEOFF_ENDED');

describe('«ساعتين من هلق»: the pull follows the one-off, returns to the base by itself, and the job writes the end once', () => {
  it('duration', async () => {
    const w = world();
    expect((await save(w, oneOff('two-hours', { durationMinutes: 120 }))).status).toBe(200);
    expect(ruleOf(w, 'two-hours')).toMatchObject({ oneOff: true, startedAt: expect.any(String) });
    settle(w);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('na-1'); // running: only «no answer»
    w.advance(60);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('na-2');
    w.advance(70); // 131 minutes after it came into force
    expect((await w.pull(pullRoute, 'a1')).id).toBe('new-1'); // the base is back — no job has run, nothing was undone
    expect(ruleOf(w, 'two-hours')?.endedAt).toBeUndefined();

    const versions = stored(w).previous.length;
    const first = await tick(w);
    expect(first.processed).toBe(1);
    expect(ruleOf(w, 'two-hours')).toMatchObject({ endedAt: expect.any(String), endReason: 'DURATION' });
    expect(ended()).toHaveLength(1);
    expect(ended()[0].newData).toMatchObject({ rule: 'قاعدة two-hours', reason: 'DURATION' });
    expect(JSON.stringify(ended()[0])).not.toMatch(/phone|address|fullName/);
    expect(sink.notices).toHaveLength(1);
    expect(sink.notices[0]).toMatchObject({ audience: { permission: 'confirmation.rules_edit' }, storeId: w.ids.storeId, type: 'SYSTEM_ALERT' });
    expect(String(sink.notices[0].message)).toContain('خلصت المدة');
    expect(stored(w).previous).toHaveLength(versions); // an end adds no version

    const written = settings(w);
    settle(w);
    expect((await tick(w)).processed).toBe(0); // idempotent: nothing written, nobody told
    expect(settings(w)).toBe(written);
    expect(ended()).toHaveLength(1);
    expect(sink.notices).toHaveLength(1);
    expect(w.faults).toEqual([]);
  });

  it('count', async () => {
    const w = world();
    await save(w, oneOff('two-orders', { count: 2 }));
    settle(w);
    expect(await Promise.all([0, 1].map(async () => (await w.pull(pullRoute, 'a1')).id))).toEqual(['na-1', 'na-2']);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('new-1'); // two orders went through it: the base is back
    await tick(w);
    expect(ruleOf(w, 'two-orders')).toMatchObject({ endReason: 'COUNT' });
    expect(ended()).toHaveLength(1);
  });

  it('date: the whole day it names still counts; the day after, the base is back', async () => {
    const w = world();
    await save(w, oneOff('till-wednesday', { at: '2026-12-02' }));
    settle(w);
    w.goto(at(23, 0, 2));
    expect((await w.pull(pullRoute, 'a1')).id).toBe('na-1');
    expect((await tick(w)).processed).toBe(0); // still the 2nd: not ended
    w.goto(at(1, 0, 3));
    expect((await w.pull(pullRoute, 'a1')).id).toBe('new-1');
    await tick(w);
    expect(ruleOf(w, 'till-wednesday')).toMatchObject({ endReason: 'AT' });
  });

  it('condition: «until the no-answer queue is empty»', async () => {
    const w = world();
    await save(w, oneOff('till-empty', { until: where('queue.count.NO_ANSWER_DUE', 'lte', 0) }));
    settle(w);
    expect((await tick(w)).processed).toBe(0); // three are waiting
    expect(await Promise.all([0, 1, 2].map(async () => (await w.pull(pullRoute, 'a1')).id))).toEqual(['na-1', 'na-2', 'na-3']);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('new-1'); // empty: the condition holds, the base is back
    await tick(w);
    expect(ruleOf(w, 'till-empty')).toMatchObject({ endReason: 'UNTIL' });
  });
});

describe('the four buttons', () => {
  it('«مدّدها» keeps it running past its first end — and the job writes nothing', async () => {
    const w = world();
    await save(w, oneOff('long', { durationMinutes: 120 }));
    settle(w);
    w.advance(100);
    const answer = await press(w, { kind: 'EXTEND_ONEOFF', ruleId: 'long', byMinutes: 60 });
    expect(answer.status).toBe(200);
    expect(ruleOf(w, 'long')?.end).toEqual({ durationMinutes: 180 });
    expect(sink.audit.at(-1)).toMatchObject({ action: 'RULES_ENGINE_CHANGED', newData: { did: 'ONEOFF_EXTENDED', changes: ['اتمدّدت القاعدة العابرة «قاعدة long»'] } });
    w.advance(30); // 131 minutes: past the first end
    expect((await w.pull(pullRoute, 'a1')).id).toBe('na-1');
    expect((await tick(w)).processed).toBe(0);
    w.advance(60); // 191 minutes: the new end
    expect((await w.pull(pullRoute, 'a1')).id).toBe('new-1');
  });

  it('«خلّصها هلق» ends it at once, with an audit line, and the base is back at the next pull', async () => {
    const w = world();
    await save(w, oneOff('now', { durationMinutes: 600 }));
    settle(w);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('na-1');
    const answer = await press(w, { kind: 'END_ONEOFF', ruleId: 'now' });
    expect(answer.status).toBe(200);
    expect(ruleOf(w, 'now')).toMatchObject({ endedAt: expect.any(String), endReason: 'MANUAL' });
    expect(sink.audit.at(-1)).toMatchObject({ action: 'RULES_ENGINE_CHANGED', newData: { did: 'ONEOFF_ENDED', changes: ['انتهت القاعدة العابرة «قاعدة now»: انخلّصت يدوي'] } });
    settle(w);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('new-1');
    expect((await tick(w)).processed).toBe(0); // the job finds it ended already
  });

  it('«خليها دايمة» keeps it after the original end', async () => {
    const w = world();
    await save(w, oneOff('stay', { durationMinutes: 120 }, { limits: { count: 50 } }));
    settle(w);
    w.advance(100);
    expect((await press(w, { kind: 'KEEP_ONEOFF', ruleId: 'stay' })).status).toBe(200);
    expect(ruleOf(w, 'stay')).toMatchObject({ oneOff: false, end: null });
    expect(ruleOf(w, 'stay')).not.toHaveProperty('startedAt');
    expect(sink.audit.at(-1)).toMatchObject({ newData: { did: 'ONEOFF_KEPT', changes: ['صارت القاعدة «قاعدة stay» دايمة'] } });
    w.advance(500);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('na-1'); // long past its old end: still her rule
    expect((await tick(w)).processed).toBe(0);
    expect(ended()).toHaveLength(0);
  });

  it('«استعمليها تاني»: an ended one-off stays in the library and is copied into a fresh one', async () => {
    const w = world();
    await save(w, oneOff('old', { durationMinutes: 30 }));
    settle(w);
    w.advance(40);
    await tick(w);
    expect(ruleOf(w, 'old')).toMatchObject({ endReason: 'DURATION' });
    const copy = await press(w, { kind: 'REUSE_ONEOFF', ruleId: 'old', newId: 'again', nameAr: 'من جديد' });
    expect(copy.status).toBe(200);
    expect(ruleOf(w, 'old')?.endedAt).toBeDefined(); // the old one stays «انتهت»
    expect(ruleOf(w, 'again')).toMatchObject({ oneOff: true, enabled: true, end: { durationMinutes: 30 } });
    expect(ruleOf(w, 'again')).not.toHaveProperty('endedAt');
    settle(w);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('na-1'); // the copy runs for the same girl
  });

  it('each button refuses a wrong state, in Arabic, and writes nothing', async () => {
    const w = world();
    await save(w, oneOff('timed', { durationMinutes: 120 }));
    await save(w, rule('plain', { blend: 'ADD', then: [pullFrom(['NO_ANSWER_DUE'])] }), ['a2']);
    const before = settings(w);
    const refused = async (change: Record<string, unknown>) => {
      const a = await press(w, change);
      expect(a.status, JSON.stringify(change)).toBe(400);
      expect(a.body.errorAr).toMatch(/[؀-ۿ]/);
      return String(a.body.errorAr);
    };
    expect(await refused({ kind: 'EXTEND_ONEOFF', ruleId: 'plain', byMinutes: 5 })).toBe('هاي مش قاعدة عابرة.');
    expect(await refused({ kind: 'EXTEND_ONEOFF', ruleId: 'timed', toDate: '2027-01-01' })).toContain('مش بتاريخ');
    expect(await refused({ kind: 'EXTEND_ONEOFF', ruleId: 'timed', byCount: 3 })).toContain('مش بعدد');
    expect(await refused({ kind: 'EXTEND_ONEOFF', ruleId: 'timed' })).toContain('كم بدك تمدّديها');
    expect(await refused({ kind: 'REUSE_ONEOFF', ruleId: 'timed', newId: 'x' })).toContain('لسا شغّالة');
    expect(await refused({ kind: 'END_ONEOFF', ruleId: 'nope' })).toBe('القاعدة مش موجودة.');
    expect(settings(w)).toBe(before);

    await press(w, { kind: 'END_ONEOFF', ruleId: 'timed' });
    expect(await refused({ kind: 'EXTEND_ONEOFF', ruleId: 'timed', byMinutes: 5 })).toContain('انتهت');
    expect(await refused({ kind: 'KEEP_ONEOFF', ruleId: 'timed' })).toContain('انتهت');
    expect(await refused({ kind: 'END_ONEOFF', ruleId: 'timed' })).toContain('انتهت');
    expect(await refused({ kind: 'REUSE_ONEOFF', ruleId: 'timed', newId: 'plain' })).toContain('المعرّف مستخدم');
  });
});

describe('what stops a one-off other than its own end, and what the library keeps', () => {
  it('the rule switched off, or the engine switched off, is today’s pull at the next pull', async () => {
    const w = world();
    await save(w, oneOff('timed', { durationMinutes: 600 }));
    settle(w);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('na-1');
    expect((await w.door(door.PUT, 'PUT', { change: { kind: 'SWITCH_RULE', ruleId: 'timed', enabled: false }, when: 'NOW' })).status).toBe(200);
    settle(w);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('new-1');
    w.advance(700); // its time has run out while it was off: it is not announced as ended, it did nothing
    expect((await tick(w)).processed).toBe(0);
    await w.door(door.PUT, 'PUT', { change: { kind: 'SWITCH_RULE', ruleId: 'timed', enabled: true }, when: 'NOW' });
    expect(ruleOf(w, 'timed')?.endedAt).toBeUndefined();

    const w2 = world();
    await save(w2, oneOff('timed', { durationMinutes: 600 }));
    settle(w2);
    expect((await w2.pull(pullRoute, 'a1')).id).toBe('na-1');
    expect((await w2.door(switchDoor.PUT, 'PUT', { enabled: false })).status).toBe(200);
    settle(w2);
    expect((await w2.pull(pullRoute, 'a1')).id).toBe('new-1');
    w2.advance(700);
    expect((await tick(w2)).processed).toBe(0); // the engine is off: the job looks at nothing
    expect(ended()).toHaveLength(0);
  });

  it('a running one-off blocks an overlapping save like any rule; an ended one never blocks a later save', async () => {
    const w = world();
    await save(w, oneOff('first', { durationMinutes: 60 }));
    const second = oneOff('second', { durationMinutes: 60 });
    const blocked = await save(w, second);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('RULE_CONFLICTS');
    expect(JSON.stringify(blocked.body.conflicts)).toContain('ONE_OFFS_OVERLAP');
    expect(ruleOf(w, 'second')).toBeUndefined();

    settle(w);
    w.advance(90);
    await tick(w);
    expect(ruleOf(w, 'first')?.endedAt).toBeDefined();
    expect((await save(w, second)).status).toBe(200); // the ended one is as good as absent
    expect(ruleOf(w, 'second')?.endedAt).toBeUndefined();
  });

  it('an ended one-off is ended in every kept version, so «رجّع» cannot bring it back to life', async () => {
    const w = world();
    await save(w, oneOff('timed', { durationMinutes: 30 }));
    expect((await save(w, rule('other', { blend: 'ADD', then: [pullFrom(['NO_ANSWER_DUE'])], limits: { perDay: 9 } }), ['a2'])).status).toBe(200);
    expect(stored(w).previous.length).toBeGreaterThan(1);
    w.advance(45);
    await tick(w);
    for (const version of [stored(w).current, ...stored(w).previous.map((p) => p.rule)]) {
      const r = version.rules.find((x) => x.id === 'timed');
      if (r) expect(r).toMatchObject({ endReason: 'DURATION' });
    }
    const back = await w.door(door.POST, 'POST', { action: 'revert', version: 0, when: 'NOW' });
    expect(back.status).toBe(200);
    expect(ruleOf(w, 'timed')?.endedAt).toBeDefined();
    settle(w);
    expect((await w.pull(pullRoute, 'a1')).id).toBe('new-1');
  });
});
