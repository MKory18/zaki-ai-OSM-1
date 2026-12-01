import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateRule, type Assignment, type EngineDocument, type Plan, type Rule, type Selection } from './model';
import { BUCKET_KEYS, type BucketKey, type QueueFacts } from './registry';
import { isEnded, matches, momentOf, resolve, type AgentContext, type BaseState, type ResolveState, type RuleRun } from './resolve';

/**
 * RE1b — the resolver. The truth table of PLAN §5 row by row (each blend × buckets / filters / caps / stack), its seven guaranteed properties, layer precedence, the
 * one-off's end, events, quotas moving on, determinism, identity, the budget, and the privacy guard.
 */

// ───────────────────────── fixtures ─────────────────────────

const ZEROS = Object.fromEntries(BUCKET_KEYS.map((b) => [b, 0])) as Record<BucketKey, number>;
const NULLS = Object.fromEntries(BUCKET_KEYS.map((b) => [b, null])) as Record<BucketKey, null>;
const queue = (over: Partial<Record<BucketKey, number>> = {}): QueueFacts => ({ count: { ...ZEROS, NEW: 5, ...over }, oldestAgeMinutes: { ...ZEROS } });

const TUESDAY_10 = momentOf(new Date('2026-12-01T10:00:00Z'), 'UTC');
const at = (iso: string) => momentOf(new Date(iso), 'UTC');

const agent = (over: Partial<AgentContext> = {}): AgentContext => ({
  id: 'a1',
  roleIds: ['role-x'],
  workFrom: 540,
  workTo: 1020,
  facts: { role: 'role-x', inShift: true, inHand: 0, doneToday: { ...ZEROS }, quotaLeft: { ...NULLS } },
  counters: {},
  ...over,
});

const piece = (key: string, on = true, params: Record<string, unknown> = {}) => ({ piece: key as never, on, params });
const stack = (...pieces: ReturnType<typeof piece>[]) => ({ none: false, pieces });
const SRC = (value: string): Selection => ({ op: 'AND', items: [{ field: 'order.source', operator: 'is', value }] });

const rule = (id: string, over: Partial<Rule> = {}): Rule => {
  const r: Rule = {
    id,
    nameAr: `قاعدة ${id}`,
    enabled: true,
    locked: false,
    blend: 'REPLACE',
    when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [] } },
    filters: null,
    then: [{ action: 'PULL', buckets: ['NEW'] }],
    limits: {},
    end: null,
    oneOff: false,
    ...over,
  };
  const checked = validateRule(r);
  if (!checked.ok) throw new Error(`fixture is invalid: ${checked.errorAr}`);
  return r;
};
const pull = (buckets: BucketKey[], st?: ReturnType<typeof stack>) => ({ action: 'PULL', buckets, ...(st && { stack: st }) });

const give = (rules: Rule[], who = 'a1'): Assignment[] => rules.map((r) => ({ id: `as-${r.id}`, ruleId: r.id, userIds: [who], roleIds: [] }));
const docOf = (rules: Rule[], extra: Partial<EngineDocument> = {}): EngineDocument => ({ version: 1, enabled: true, rules, plans: [], assignments: give(rules), ...extra });

const BASE: BaseState = {
  buckets: ['NEW', 'NO_ANSWER_DUE'],
  filters: { NEW: SRC('base') },
  caps: { NEW: { DAY: 10 }, NO_ANSWER_DUE: { DAY: 5 } },
  stack: { NEW: stack(piece('OLDEST')), NO_ANSWER_DUE: stack(piece('NEWEST')) },
};

const stateOf = (document: EngineDocument, base: BaseState = BASE, runs?: Record<string, RuleRun>): ResolveState => ({ document, base, queue: queue(), runs });
const run = (rules: Rule[], over: Partial<EngineDocument> = {}, m = TUESDAY_10, a = agent(), runs?: Record<string, RuleRun>) => resolve(stateOf(docOf(rules, over), BASE, runs), a, m);
const shape = (r: ReturnType<typeof resolve>) => ({ buckets: r.buckets, filters: r.filters, caps: r.caps, stack: r.stack });

// ───────────────────────── the truth table, row by row ─────────────────────────

describe('truth table · يستبدل (REPLACE)', () => {
  const layer = rule('rep', { blend: 'REPLACE', filters: SRC('web'), limits: { perDay: 3 }, then: [pull(['NO_ANSWER_DUE', 'WINBACK_NEW'], stack(piece('NEWEST')))] });
  const out = run([layer]);

  it('buckets := L.buckets', () => expect(out.buckets).toEqual(['NO_ANSWER_DUE', 'WINBACK_NEW']));
  it('filters := L.filters for the named buckets (the dropped bucket leaves nothing behind)', () => {
    expect(out.filters).toEqual({ NO_ANSWER_DUE: SRC('web'), WINBACK_NEW: SRC('web') });
  });
  it('caps := L.caps for the named buckets', () => expect(out.caps).toEqual({ NO_ANSWER_DUE: { DAY: 3 }, WINBACK_NEW: { DAY: 3 } }));
  it('stack := L.stack for the named buckets', () => {
    const fresh = stack(piece('NEWEST'));
    expect(out.stack).toEqual({ NO_ANSWER_DUE: fresh, WINBACK_NEW: fresh });
  });
  it('a quota-only replace names no bucket: it replaces the period it names and leaves the rest', () => {
    const quota = rule('q', { then: [{ action: 'QUOTA', per: 'HOUR', limit: 2 }] });
    expect(run([quota]).caps).toEqual({ NEW: { DAY: 10, HOUR: 2 }, NO_ANSWER_DUE: { DAY: 5, HOUR: 2 } });
    expect(run([quota]).buckets).toEqual(BASE.buckets);
  });
});

describe('truth table · يضيف (ADD)', () => {
  const layer = rule('add', { blend: 'ADD', filters: SRC('web'), limits: { perDay: 3 }, then: [pull(['NO_ANSWER_DUE', 'WINBACK_NEW'], stack(piece('NEWEST')))] });
  const out = run([layer]);

  it('buckets := S ∪ L (the new ones after the existing, in L’s order)', () => expect(out.buckets).toEqual(['NEW', 'NO_ANSWER_DUE', 'WINBACK_NEW']));
  it('filters: the added bucket brings its own; an existing one does not change', () => {
    expect(out.filters).toEqual({ NEW: SRC('base'), WINBACK_NEW: SRC('web') });
  });
  it('caps: an added bucket gets L.cap; an existing one S.cap + L.cap; an unnamed one stays', () => {
    expect(out.caps).toEqual({ NEW: { DAY: 10 }, NO_ANSWER_DUE: { DAY: 8 }, WINBACK_NEW: { DAY: 3 } });
  });
  it('caps: «بلا حد» wins the sum', () => {
    const unlimited = rule('u', { blend: 'ADD', limits: { perDay: 'UNLIMITED' }, then: [pull(['NO_ANSWER_DUE'])] });
    expect(run([unlimited]).caps.NO_ANSWER_DUE).toEqual({ DAY: 'UNLIMITED' });
  });
  it('stack: an added bucket gets L.stack; an existing one is not touched', () => {
    expect(out.stack).toEqual({ NEW: BASE.stack.NEW, NO_ANSWER_DUE: BASE.stack.NO_ANSWER_DUE, WINBACK_NEW: stack(piece('NEWEST')) });
  });
});

describe('truth table · يقيّد (RESTRICT)', () => {
  const layer = rule('res', { blend: 'RESTRICT', filters: SRC('web'), limits: { perDay: 4 }, then: [pull(['NEW', 'WINBACK_NEW'])] });
  const out = run([layer]);

  it('buckets := S ∩ L', () => expect(out.buckets).toEqual(['NEW']));
  it('filters := S.filter AND L.filter', () => expect(out.filters).toEqual({ NEW: { op: 'AND', items: [SRC('base'), SRC('web')] } }));
  it('caps := min(S.cap, L.cap), and «بلا حد» gives way to a number', () => {
    expect(out.caps).toEqual({ NEW: { DAY: 4 } });
    const loose = rule('l', { blend: 'RESTRICT', limits: { perDay: 'UNLIMITED' }, then: [pull(['NEW'])] });
    expect(run([loose]).caps.NEW).toEqual({ DAY: 10 });
  });
  it('stack is unchanged', () => expect(out.stack).toEqual({ NEW: BASE.stack.NEW }));
  it('an empty intersection is refused as a coverage gap — the state stays as it was', () => {
    const gap = rule('gap', { blend: 'RESTRICT', then: [pull(['RETURNS'])] });
    const r = run([gap]);
    expect(shape(r)).toEqual(shape(run([])));
    expect(r.why.map((w) => w.code)).toContain('REJECTED_EMPTY');
  });
});

describe('truth table · يرتّب (ORDER)', () => {
  const layer = rule('ord', { blend: 'ORDER', filters: SRC('web'), limits: { perDay: 1 }, then: [pull(['NEW', 'WINBACK_NEW'], stack(piece('SOURCE_RANK', true, { ranking: ['web'] })))] });
  const out = run([layer]);

  it('buckets, filters and caps do not change', () => {
    expect(out.buckets).toEqual(BASE.buckets);
    expect(out.filters).toEqual(BASE.filters);
    expect(out.caps).toEqual(BASE.caps);
  });
  it('stack := L.stack for the named buckets; the pieces it does not name stay after them, in their order', () => {
    expect(out.stack.NEW).toEqual(stack(piece('SOURCE_RANK', true, { ranking: ['web'] }), piece('OLDEST')));
    expect(out.stack.NO_ANSWER_DUE).toEqual(BASE.stack.NO_ANSWER_DUE);
    expect(out.stack.WINBACK_NEW).toBeUndefined();
  });
  it('a piece that is OFF in the layer stays off and keeps its settings; the one it replaces is not duplicated', () => {
    const off = rule('off', { blend: 'ORDER', then: [pull(['NEW'], stack(piece('OLDEST', false), piece('VALUE_RANGE_FIRST', false, { ranges: [{ from: 21, to: 35 }] })))] });
    expect(run([off]).stack.NEW).toEqual(stack(piece('OLDEST', false), piece('VALUE_RANGE_FIRST', false, { ranges: [{ from: 21, to: 35 }] })));
  });
  it('«بلا» clears the pieces', () => {
    const none = rule('none', { blend: 'ORDER', then: [pull(['NEW'], { none: true, pieces: [] })] });
    expect(run([none]).stack.NEW).toEqual({ none: true, pieces: [] });
  });
});

// ───────────────────────── the 7 guaranteed properties ─────────────────────────

describe('the seven guaranteed properties', () => {
  const loud = (id: string, over: Partial<Rule> = {}) => rule(id, { filters: SRC('web'), limits: { perDay: 1 }, then: [pull(['RETURNS'])], ...over });
  const today = shape(run([]));

  it('P1 · a layer that is switched off, locked, ended or outside its mask changes nothing', () => {
    expect(shape(run([loud('a', { enabled: false })]))).toEqual(today);
    expect(shape(run([loud('a', { locked: true })]))).toEqual(today);
    expect(shape(run([loud('a', { when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [0] } } })]))).toEqual(today); // Tuesday ≠ Sunday
    expect(shape(run([loud('a')], { assignments: give([loud('a')], 'somebody-else') }))).toEqual(today);
    expect(shape(run([loud('a', { oneOff: true, end: { at: '2026-11-30' } })]))).toEqual(today);
    expect(shape(run([loud('a')], { enabled: false }))).toEqual(today);
    expect(shape(run([loud('a')], { plans: [{ id: 'p', nameAr: 'خطة', enabled: false, ruleIds: ['a'] }] }))).toEqual(today);
    expect(shape(run([loud('a')]))).not.toEqual(today); // and the same layer, on, does bite
  });

  it('P2 · every piece OFF is skipped and keeps its settings; with all of them off the bucket orders as today (see sort.test.ts)', () => {
    const allOff = rule('o', { blend: 'ORDER', then: [pull(['NEW'], stack(piece('SOURCE_RANK', false, { ranking: ['a', 'b'] }), piece('NEWEST', false)))] });
    const kept = run([allOff]).stack.NEW!;
    expect(kept.pieces.map((p) => [p.piece, p.on])).toEqual([['SOURCE_RANK', false], ['NEWEST', false], ['OLDEST', true]]);
    expect(kept.pieces[0].params).toEqual({ ranking: ['a', 'b'] });
  });

  it('P3 · «بلا» is a piece with no effect: it carries no pieces and orders by nothing', () => {
    const none = rule('n', { blend: 'ORDER', then: [pull(['NEW'], { none: true, pieces: [] })] });
    expect(run([none]).stack.NEW?.pieces).toEqual([]);
  });

  it('P4 · one answer: the same inputs, twice, give the same thing — and the input is not touched', () => {
    const state = stateOf(docOf([loud('a'), rule('b', { blend: 'ADD' })]));
    const frozen = JSON.stringify(state);
    expect(resolve(state, agent(), TUESDAY_10)).toEqual(resolve(state, agent(), TUESDAY_10));
    expect(JSON.stringify(state)).toBe(frozen);
  });

  it('P5 · يقيّد cannot widen and يرتّب cannot change who is in', () => {
    let seed = 7;
    const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const pick = (): BucketKey[] => [...new Set(Array.from({ length: 1 + next(4) }, () => BUCKET_KEYS[next(BUCKET_KEYS.length)]))];
    for (let i = 0; i < 200; i++) {
      const restrict = run([rule('r', { blend: 'RESTRICT', filters: next(2) ? SRC('web') : null, limits: next(2) ? { perDay: next(20) } : {}, then: [pull(pick())] })]);
      expect(restrict.buckets.every((b) => BASE.buckets.includes(b))).toBe(true);
      expect(restrict.buckets.length).toBeGreaterThan(0);
      for (const b of restrict.buckets) {
        const cap = restrict.caps[b]?.DAY;
        const was = BASE.caps[b]?.DAY;
        if (typeof cap === 'number' && typeof was === 'number') expect(cap).toBeLessThanOrEqual(was);
      }
      const order = run([rule('o', { blend: 'ORDER', filters: SRC('web'), limits: { perDay: 1 }, then: [pull(pick(), stack(piece('NEWEST')))] })]);
      expect(order.buckets).toEqual(BASE.buckets);
      expect(order.filters).toEqual(BASE.filters);
      expect(order.caps).toEqual(BASE.caps);
    }
  });

  it('P6 · a restriction that would leave nobody a bucket to pull «الجديد» from is refused, never applied', () => {
    const gap = rule('gap', { blend: 'RESTRICT', then: [pull(['ISSUES'])] });
    expect(run([gap]).buckets).toEqual(BASE.buckets);
  });

  it('P7 · with no engine layer at all the answer is exactly today’s base', () => {
    const r = run([]);
    expect(shape(r)).toEqual({ buckets: BASE.buckets, filters: BASE.filters, caps: BASE.caps, stack: BASE.stack });
    expect(r.why).toEqual([]);
  });
});

// ───────────────────────── layer order ─────────────────────────

describe('layer precedence — the `better` chain, bottom → top', () => {
  const buckets = (...rs: Rule[]) => run(rs).buckets[0];
  const mk = (id: string, bucket: BucketKey, over: Partial<Rule> = {}) => rule(id, { then: [pull([bucket])], ...over });

  it('a one-off sits above everything inside its scope, even a rule the plan puts first', () => {
    const plain = mk('p', 'RETURNS');
    const oneOff = mk('z', 'ISSUES', { oneOff: true, end: { at: '2026-12-31' } });
    const plans: Plan[] = [{ id: 'pl', nameAr: 'خطة', enabled: true, ruleIds: ['p', 'z'] }];
    expect(run([plain, oneOff], { plans }).buckets[0]).toBe('ISSUES');
  });
  it('plan order: the rule the plan lists first is stronger', () => {
    const a = mk('a', 'RETURNS');
    const b = mk('b', 'ISSUES');
    expect(run([a, b], { plans: [{ id: 'pl', nameAr: 'خطة', enabled: true, ruleIds: ['b', 'a'] }] }).buckets[0]).toBe('ISSUES');
    expect(run([a, b], { plans: [{ id: 'pl', nameAr: 'خطة', enabled: true, ruleIds: ['a', 'b'] }] }).buckets[0]).toBe('RETURNS');
  });
  it('a rule in a plan is stronger than one in none', () => {
    const planned = mk('b', 'RETURNS');
    const loose = mk('a', 'ISSUES');
    expect(run([planned, loose], { plans: [{ id: 'pl', nameAr: 'خطة', enabled: true, ruleIds: ['b'] }] }).buckets[0]).toBe('RETURNS');
  });
  it('more conditions beat fewer', () => {
    const few = mk('a', 'RETURNS', { filters: SRC('web') });
    const many = mk('b', 'ISSUES', { filters: { op: 'AND', items: [{ field: 'order.source', operator: 'is', value: 'web' }, { field: 'order.age', operator: 'gt', value: 5 }] } });
    expect(buckets(few, many)).toBe('ISSUES');
  });
  it('the later start beats the earlier', () => {
    const range = (from: string) => ({ kind: 'SCHEDULE' as const, schedule: { kind: 'RANGE' as const, from, to: '2026-12-31' } });
    expect(buckets(mk('a', 'RETURNS', { when: range('2026-11-01') }), mk('b', 'ISSUES', { when: range('2026-11-20') }))).toBe('ISSUES');
  });
  it('last, the smaller id wins', () => {
    expect(buckets(mk('b', 'RETURNS'), mk('a', 'ISSUES'))).toBe('ISSUES');
  });
});

// ───────────────────────── when ─────────────────────────

describe('when: schedules, windows, ranges, relative dates', () => {
  const fires = (when: Rule['when'], m = TUESDAY_10, runs?: Record<string, RuleRun>) => run([rule('w', { when, then: [pull(['RETURNS'])] })], {}, m, agent(), runs).buckets[0] === 'RETURNS';
  const schedule = (schedule: Extract<Rule['when'], { kind: 'SCHEDULE' }>['schedule']): Rule['when'] => ({ kind: 'SCHEDULE', schedule });

  it('once: on its day, from its time', () => {
    expect(fires(schedule({ kind: 'ONCE', date: '2026-12-01' }))).toBe(true);
    expect(fires(schedule({ kind: 'ONCE', date: '2026-12-02' }))).toBe(false);
    expect(fires(schedule({ kind: 'ONCE', date: '2026-12-01', at: '14:00' }))).toBe(false);
    expect(fires(schedule({ kind: 'ONCE', date: '2026-12-01', at: '09:00' }))).toBe(true);
  });
  it('recurring: the weekdays, and a window that may run through midnight', () => {
    expect(fires(schedule({ kind: 'RECURRING', weekdays: [2] }))).toBe(true);
    expect(fires(schedule({ kind: 'RECURRING', weekdays: [1, 3] }))).toBe(false);
    expect(fires(schedule({ kind: 'RECURRING', weekdays: [], window: { from: '09:00', to: '11:00' } }))).toBe(true);
    expect(fires(schedule({ kind: 'RECURRING', weekdays: [], window: { from: '11:00', to: '12:00' } }))).toBe(false);
    expect(fires(schedule({ kind: 'RECURRING', weekdays: [], window: { from: '22:00', to: '12:00' } }))).toBe(true);
  });
  it('a range of dates, with its own weekdays', () => {
    expect(fires(schedule({ kind: 'RANGE', from: '2026-11-25', to: '2026-12-01' }))).toBe(true);
    expect(fires(schedule({ kind: 'RANGE', from: '2026-12-02', to: '2026-12-09' }))).toBe(false);
    expect(fires(schedule({ kind: 'RANGE', from: '2026-11-25', to: '2026-12-09', weekdays: [4] }))).toBe(false);
  });
  it('relative: counted from the day the rule was saved — and with no saved day it cannot be placed', () => {
    const tomorrow = schedule({ kind: 'RELATIVE', unit: 'DAY', offset: 1, at: '09:00' });
    expect(fires(tomorrow, TUESDAY_10, { w: { anchorDate: '2026-11-30' } })).toBe(true);
    expect(fires(tomorrow, TUESDAY_10, { w: { anchorDate: '2026-12-01' } })).toBe(false);
    expect(fires(tomorrow)).toBe(false);
    const nextWeek = schedule({ kind: 'RELATIVE', unit: 'WEEK', offset: 1, window: { from: '09:00', to: '11:00' } });
    expect(fires(nextWeek, TUESDAY_10, { w: { anchorDate: '2026-11-24' } })).toBe(true); // saved the Tuesday before → this week is «next»
    expect(fires(nextWeek, TUESDAY_10, { w: { anchorDate: '2026-12-01' } })).toBe(false);
  });
  it('the mask names her or her role', () => {
    const r = rule('role', { then: [pull(['RETURNS'])] });
    const byRole = run([r], { assignments: [{ id: 'x', ruleId: 'role', userIds: [], roleIds: ['role-x'] }] });
    expect(byRole.buckets[0]).toBe('RETURNS');
    expect(run([r], { assignments: [{ id: 'x', ruleId: 'role', userIds: [], roleIds: ['other'] }] }).buckets).toEqual(BASE.buckets);
  });
});

// ───────────────────────── conditions about her, the queue and the time ─────────────────────────

describe('«إذا»: conditions about the agent, the queue and the time decide the layer; the order’s go on as filters', () => {
  const when = (filters: Selection, a = agent()) => run([rule('c', { blend: 'ADD', filters, then: [pull(['RETURNS'])] })], {}, TUESDAY_10, a);
  const inShift: Selection['items'][number] = { field: 'agent.inShift', operator: 'is', value: true };
  const web: Selection['items'][number] = { field: 'order.source', operator: 'is', value: 'web' };

  it('an agent condition that is false keeps the layer out; true lets it in with no filter', () => {
    expect(when({ op: 'AND', items: [inShift] }, agent({ facts: { ...agent().facts, inShift: false } })).buckets).toEqual(BASE.buckets);
    const r = when({ op: 'AND', items: [inShift] });
    expect(r.buckets).toContain('RETURNS');
    expect(r.filters.RETURNS).toBeUndefined();
  });
  it('mixed: the order part survives as the bucket’s filter', () => {
    expect(when({ op: 'AND', items: [inShift, web] }).filters.RETURNS).toEqual({ op: 'AND', items: [web] });
  });
  it('OR: a true agent condition makes the whole thing true (no filter); a false one drops out', () => {
    expect(when({ op: 'OR', items: [inShift, web] }).filters.RETURNS).toBeUndefined();
    expect(when({ op: 'OR', items: [inShift, web] }, agent({ facts: { ...agent().facts, inShift: false } })).filters.RETURNS).toEqual({ op: 'OR', items: [web] });
  });
  it('the time fields read the moment', () => {
    expect(when({ op: 'AND', items: [{ field: 'time.hour', operator: 'gte', value: 10 }] }).buckets).toContain('RETURNS');
    expect(when({ op: 'AND', items: [{ field: 'time.weekday', operator: 'is', value: 0 }] }).buckets).not.toContain('RETURNS');
  });
  it('`matches` evaluates a selection in full', () => {
    expect(matches({ op: 'AND', items: [{ field: 'order.age', operator: 'gt', value: 5 }] }, { order: { ...orderFacts, ageMinutes: 9 } })).toBe(true);
    expect(matches({ op: 'AND', items: [{ field: 'order.age', operator: 'gt', value: 5 }] }, {})).toBe(false);
  });
});
const orderFacts = { bucket: 'NEW', confirmationStatus: 'NEW', ageMinutes: 0, source: null, channelKind: null, productId: null, offerId: null, cancelReason: null, regionId: null, attempts: 0, lastOutcome: null, promisedInMinutes: null, value: 0, currency: 'JOD' } as const;

// ───────────────────────── events ─────────────────────────

describe('events are read from the queue facts passed in', () => {
  const eventRule = (event: string, threshold?: number) => rule('ev', { when: { kind: 'EVENT', event, ...(threshold !== undefined && { threshold }) }, then: [pull(['RETURNS'])] });
  const resolveWith = (r: Rule, q: QueueFacts, a = agent(), m = TUESDAY_10) => resolve({ document: docOf([r]), base: BASE, queue: q }, a, m);

  it('«لما يفضى الجديد»: only when NEW is empty', () => {
    expect(resolveWith(eventRule('NEW_EMPTY'), queue({ NEW: 0 })).buckets[0]).toBe('RETURNS');
    expect(resolveWith(eventRule('NEW_EMPTY'), queue({ NEW: 3 })).buckets).toEqual(BASE.buckets);
  });
  it('«لما الطابور يزيد عن N»: the whole queue', () => {
    expect(resolveWith(eventRule('QUEUE_OVER', 10), queue({ NEW: 6, RETURNS: 5 })).buckets[0]).toBe('RETURNS');
    expect(resolveWith(eventRule('QUEUE_OVER', 10), queue({ NEW: 6, RETURNS: 4 })).buckets).toEqual(BASE.buckets);
  });
  it('«لما بنت تخلّص حصتها»: every limited quota of hers is spent', () => {
    const done = agent({ facts: { ...agent().facts, quotaLeft: { ...NULLS, NEW: 0, NO_ANSWER_DUE: 0 } } });
    const partly = agent({ facts: { ...agent().facts, quotaLeft: { ...NULLS, NEW: 0, NO_ANSWER_DUE: 2 } } });
    expect(resolveWith(eventRule('AGENT_DONE_QUOTA'), queue(), done).buckets[0]).toBe('RETURNS');
    expect(resolveWith(eventRule('AGENT_DONE_QUOTA'), queue(), partly).buckets).toEqual(BASE.buckets);
    expect(resolveWith(eventRule('AGENT_DONE_QUOTA'), queue()).buckets).toEqual(BASE.buckets); // no limited quota at all ≠ finished
  });
  it('«أول الدوام» / «آخر الدوام»: the first and last hour of her own shift', () => {
    expect(resolveWith(eventRule('SHIFT_START'), queue(), agent(), at('2026-12-01T09:30:00Z')).buckets[0]).toBe('RETURNS');
    expect(resolveWith(eventRule('SHIFT_START'), queue(), agent(), at('2026-12-01T12:00:00Z')).buckets).toEqual(BASE.buckets);
    expect(resolveWith(eventRule('SHIFT_END'), queue(), agent(), at('2026-12-01T16:30:00Z')).buckets[0]).toBe('RETURNS');
  });
});

// ───────────────────────── one-offs end by themselves ─────────────────────────

describe('«عابرة» ends by itself, and the base returns', () => {
  const facts = { queue: queue() };
  const oneOff = (end: Rule['end'], over: Partial<Rule> = {}) => rule('o', { oneOff: true, end, then: [pull(['RETURNS'])], ...over });
  const base = shape(run([]));

  it('by a date — the whole of that day still counts', () => {
    const r = oneOff({ at: '2026-12-01' });
    expect(isEnded(r, undefined, facts, TUESDAY_10)).toBe(false);
    expect(isEnded(r, undefined, facts, at('2026-12-02T00:01:00Z'))).toBe(true);
  });
  it('by a duration from when it started', () => {
    const r = oneOff({ durationMinutes: 60 });
    expect(isEnded(r, { startedAtMs: TUESDAY_10.instantMs - 59 * 60_000 }, facts, TUESDAY_10)).toBe(false);
    expect(isEnded(r, { startedAtMs: TUESDAY_10.instantMs - 60 * 60_000 }, facts, TUESDAY_10)).toBe(true);
  });
  it('by a count of pulls (the rule’s own end, or its `count` limit)', () => {
    expect(isEnded(oneOff({ count: 20 }), { uses: 19 }, facts, TUESDAY_10)).toBe(false);
    expect(isEnded(oneOff({ count: 20 }), { uses: 20 }, facts, TUESDAY_10)).toBe(true);
    expect(isEnded(oneOff({ durationMinutes: 600 }, { limits: { count: 3 } }), { uses: 3 }, facts, TUESDAY_10)).toBe(true);
  });
  it('by a condition becoming true', () => {
    const r = oneOff({ until: { op: 'AND', items: [{ field: 'queue.count.NEW', operator: 'lt', value: 3 }] } });
    expect(isEnded(r, undefined, { queue: queue({ NEW: 5 }) }, TUESDAY_10)).toBe(false);
    expect(isEnded(r, undefined, { queue: queue({ NEW: 2 }) }, TUESDAY_10)).toBe(true);
  });
  it('while it runs it is the top layer; when it ends the base returns by itself, and says so', () => {
    const r = oneOff({ count: 2 });
    expect(run([r], {}, TUESDAY_10, agent(), { o: { uses: 1 } }).buckets).toEqual(['RETURNS']);
    const ended = run([r], {}, TUESDAY_10, agent(), { o: { uses: 2 } });
    expect(shape(ended)).toEqual(base);
    expect(ended.why.map((w) => w.code)).toEqual(['ENDED']);
  });
});

// ───────────────────────── quotas ─────────────────────────

describe('quotas: what is left, and a reached one moves her to her next bucket', () => {
  const counters = (c: Partial<Record<BucketKey, Partial<{ doneToday: number; doneThisHour: number; doneThisRun: number; inHand: number }>>>) =>
    Object.fromEntries(Object.entries(c).map(([b, v]) => [b, { doneToday: 0, doneThisHour: 0, doneThisRun: 0, inHand: 0, ...v }])) as AgentContext['counters'];
  const withCaps = (caps: BaseState['caps']) => resolve({ document: docOf([]), base: { ...BASE, caps }, queue: queue() }, agent({ counters: counters({ NEW: { doneToday: 4, doneThisHour: 1, doneThisRun: 2, inHand: 3 }, NO_ANSWER_DUE: { doneToday: 1 } }) }), TUESDAY_10);

  it('each period reads its own counter; the smallest remainder is what is left', () => {
    expect(withCaps({ NEW: { DAY: 10 } }).quotaLeft.NEW).toBe(6);
    expect(withCaps({ NEW: { HOUR: 5 } }).quotaLeft.NEW).toBe(4);
    expect(withCaps({ NEW: { RUN: 5 } }).quotaLeft.NEW).toBe(3);
    expect(withCaps({ NEW: { IN_HAND: 5 } }).quotaLeft.NEW).toBe(2);
    expect(withCaps({ NEW: { DAY: 10, HOUR: 2 } }).quotaLeft.NEW).toBe(1);
  });
  it('per agent counts what she did in every bucket today', () => {
    expect(withCaps({ NEW: { AGENT: 6 } }).quotaLeft.NEW).toBe(1);
  });
  it('no cap, or «بلا حد», is null', () => {
    expect(withCaps({}).quotaLeft).toEqual({ NEW: null, NO_ANSWER_DUE: null });
    expect(withCaps({ NEW: { DAY: 'UNLIMITED' } }).quotaLeft.NEW).toBeNull();
  });
  it('a reached quota moves her to the next bucket she is allowed', () => {
    const r = withCaps({ NEW: { DAY: 4 }, NO_ANSWER_DUE: { DAY: 9 } });
    expect(r.exhausted).toEqual(['NEW']);
    expect(r.pullFrom).toBe('NO_ANSWER_DUE');
  });
  it('when every bucket is spent there is nowhere to pull from', () => {
    const r = withCaps({ NEW: { DAY: 4 }, NO_ANSWER_DUE: { DAY: 1 } });
    expect(r.exhausted).toEqual(['NEW', 'NO_ANSWER_DUE']);
    expect(r.pullFrom).toBeNull();
  });
  it('a layer’s quota flows into what is left', () => {
    const quota = rule('q', { then: [{ action: 'QUOTA', bucket: 'NEW', per: 'DAY', limit: 4 }] });
    expect(run([quota], {}, TUESDAY_10, agent({ counters: counters({ NEW: { doneToday: 4 } }) })).pullFrom).toBe('NO_ANSWER_DUE');
  });
});

// ───────────────────────── switches and effects ─────────────────────────

describe('what a layer does that shapes nothing', () => {
  it('«شغّل/طفّي قاعدة»: the strongest layer’s word decides whether another counts, once', () => {
    const target = rule('t', { then: [pull(['RETURNS'])] });
    const off = rule('a', { then: [{ action: 'SWITCH_RULE', ruleId: 't', on: false }] });
    expect(run([target]).buckets).toEqual(['RETURNS']);
    const r = run([target, off]);
    expect(r.buckets).toEqual(BASE.buckets); // a switched t off
    expect(r.why.map((w) => w.code)).toContain('SWITCHED_OFF');
    const dormant = rule('d', { enabled: false, then: [pull(['ISSUES'])] });
    const on = rule('b', { then: [{ action: 'SWITCH_RULE', ruleId: 'd', on: true }] });
    expect(run([dormant, on]).buckets[0]).toBe('ISSUES');
  });
  it('a switched-off target stops counting', () => {
    const target = rule('t', { then: [pull(['RETURNS'])] });
    const off = rule('a', { when: { kind: 'SCHEDULE', schedule: { kind: 'ONCE', date: '2026-12-01' } }, then: [{ action: 'SWITCH_RULE', ruleId: 't', on: false }] });
    expect(run([target, off]).buckets).toEqual(BASE.buckets);
  });
  it('list, move, postpone, notify and switch-plan are handed on as effects, in application order', () => {
    const note = rule('n', { blend: 'ADD', then: [{ action: 'NOTIFY', textAr: 'انتبهي' }] });
    expect(run([note]).effects).toEqual([{ ruleId: 'n', action: { action: 'NOTIFY', textAr: 'انتبهي' } }]);
    expect(shape(run([note]))).toEqual(shape(run([])));
  });
});

// ───────────────────────── determinism, identity, ordering of the input ─────────────────────────

describe('determinism and identity', () => {
  const rules = [
    rule('c', { blend: 'ADD', limits: { perDay: 2 }, then: [pull(['RETURNS'])] }),
    rule('a', { blend: 'RESTRICT', then: [pull(['NEW', 'RETURNS'])] }),
    rule('b', { blend: 'ORDER', then: [pull(['NEW'], stack(piece('NEWEST')))] }),
    rule('d', { blend: 'REPLACE', filters: SRC('web'), then: [pull(['NEW', 'NO_ANSWER_DUE'])] }),
  ];
  const plans: Plan[] = [{ id: 'p', nameAr: 'خطة', enabled: true, ruleIds: ['d', 'a'] }];

  it('shuffled rule, plan and assignment arrays give the same answer', () => {
    const expected = run(rules, { plans });
    const permutations = [[3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1], [0, 1, 2, 3]];
    for (const order of permutations) {
      const shuffled = order.map((i) => rules[i]);
      expect(run(shuffled, { plans, assignments: give(shuffled).reverse() })).toEqual(expected);
    }
  });
  it('an empty document and base B resolve to exactly B', () => {
    const empty = resolve({ document: { version: 1, enabled: true, rules: [], plans: [], assignments: [] }, base: BASE, queue: queue() }, agent(), TUESDAY_10);
    expect(shape(empty)).toEqual(BASE);
    expect(empty.effects).toEqual([]);
    expect(empty.exhausted).toEqual([]);
  });
  it('the answer is a copy: changing it does not change the base', () => {
    const r = run([]);
    r.buckets = [];
    (r.caps as Record<string, unknown>).NEW = {};
    expect(BASE.buckets).toEqual(['NEW', 'NO_ANSWER_DUE']);
    expect(BASE.caps.NEW).toEqual({ DAY: 10 });
  });
});

describe('the budget', () => {
  it('resolve() takes under 5 ms at 50 rules and 20 agents (median of many runs)', () => {
    const blends = ['REPLACE', 'ADD', 'RESTRICT', 'ORDER'] as const;
    const rules = Array.from({ length: 50 }, (_, i) =>
      rule(`r${String(i).padStart(2, '0')}`, {
        blend: blends[i % 4],
        filters: i % 3 === 0 ? SRC('web') : null,
        limits: { perDay: 5 + i },
        then: [pull([...new Set<BucketKey>([BUCKET_KEYS[i % 7], BUCKET_KEYS[(i + 1) % 7], 'NEW'])], stack(piece('OLDEST')))],
      })
    );
    const agents = Array.from({ length: 20 }, (_, i) => agent({ id: `u${i}` }));
    const state = stateOf({ ...docOf(rules), assignments: agents.flatMap((a) => give(rules, a.id)) });
    for (const a of agents) resolve(state, a, TUESDAY_10); // warm up
    const times: number[] = [];
    for (let round = 0; round < 15; round++) {
      for (const a of agents) {
        const t = performance.now();
        resolve(state, a, TUESDAY_10);
        times.push(performance.now() - t);
      }
    }
    times.sort((x, y) => x - y);
    expect(times[Math.floor(times.length / 2)]).toBeLessThan(5);
  });
});

describe('privacy: the facts hold no customer field', () => {
  const code = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  it('resolve, sort and desk name no customer, phone, address or e-mail', () => {
    for (const file of ['./resolve.ts', './sort.ts', './desk.ts']) {
      expect(code(file), file).not.toMatch(/customer|phone|address|e-?mail|fullName|\bname\b/i);
    }
  });
  it('the facts it reads are the registry’s: ids, counts, times and the order’s own value', () => {
    const keys = Object.keys(orderFacts).join(',');
    expect(keys).not.toMatch(/customer|phone|address|email|name/i);
  });
});
