import { describe, expect, it } from 'vitest';
import { decidePull } from '../pull-decision';
import { forcedSlots, type CenterAgent } from '../conflicts';
import { CENTER_SETTINGS_TODAY, PULL_BUCKETS, validateCenterSettings, type CenterSettings, type ForcedRotation, type PullBucket } from '../settings-model';
import { validateEngineDocument, validateRule, type Assignment, type EngineDocument, type Rule } from './model';
import { momentOf, resolve, type AgentContext, type BaseState, type Resolved } from './resolve';
import { NEUTRAL_QUEUE } from './segments';
import { baseStateOf, engineBucketsOf, todayOrder } from './today';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE GOLDEN GATE OF PHASE 1 (RE1d — blocking). The engine must be INVISIBLE until a rule says otherwise:
 *
 *   (a) `baseStateOf` expresses today's store settings (saved order, forced hours, no-answer / winback, seats, numbers) as the resolver's base state;
 *   (b) with an EMPTY engine document, for every girl and every minute, `resolve()`'s bucket order is the bucket order of the REAL `decidePull` (≥2000 seeded cases:
 *       null/all-today settings, a saved order, a forced no-answer, a forced winback, «الجديد بيقطعها», alone / everybody forced, a girl who does not take winback);
 *       and a few cases are walked minute by minute over a whole week;
 *   (c) the same settings ALSO written as engine rules (layers: a window, an assignment, a blend each) resolve the same — today «expressed as rules» is today;
 *   (d) engine OFF (`enabled: false`) is the identity, whatever rules the document holds — the contract the Phase 2 pull adapter relies on.
 *
 * The cases come from a SEEDED generator (mulberry32); the seed is printed on failure so any failure replays. The replay week's cast is not reused: its shifts are
 * private to `replay/week.ts`, which this gate must not touch (its golden has to stay byte for byte).
 * ═══════════════════════════════════════════════════════════════════════
 */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
interface Rng {
  next: () => number;
  int: (n: number) => number;
  chance: (p: number) => boolean;
  pick: <T>(xs: readonly T[]) => T;
}
const rngOf = (seed: number): Rng => {
  const next = mulberry32(seed);
  const int = (n: number) => Math.floor(next() * n);
  return { next, int, chance: (p) => next() < p, pick: <T,>(xs: readonly T[]): T => xs[int(xs.length)] };
};

const hhmm = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const DEFAULT_BASE: BaseState = { buckets: engineBucketsOf(PULL_BUCKETS), filters: {}, caps: {}, stack: {} };

function genRotation(r: Rng): ForcedRotation {
  return { start: hhmm(540 + 15 * r.int(36)), slotMinutes: 15 * (1 + r.int(16)), agentsAtOnce: 1 + r.int(3), newInterrupts: r.chance(0.4) };
}

function genSettings(r: Rng): CenterSettings {
  const rest = PULL_BUCKETS.filter((b) => b !== 'NEW');
  const shuffled = [...rest].sort(() => r.next() - 0.5);
  const kind = r.int(6);
  const settings: CenterSettings = {
    ...CENTER_SETTINGS_TODAY,
    pullOrder: kind === 0 ? null : r.chance(0.6) ? (['NEW', ...shuffled] as PullBucket[]) : null,
    forced: { noAnswer: r.chance(0.6) ? genRotation(r) : null, winback: r.chance(0.5) ? genRotation(r) : null },
  };
  return kind === 0 ? CENTER_SETTINGS_TODAY : settings;
}

function genSeats(r: Rng): CenterAgent[] {
  return Array.from({ length: 1 + r.int(5) }, (_, i) => {
    const workFrom = 480 + 30 * r.int(6);
    return {
      id: `u${i}`,
      name: `موظفة ${i}`,
      workFrom,
      workTo: workFrom + 360 + 30 * r.int(6),
      takesWinback: r.chance(0.7),
      noAnswerHour: r.chance(0.15) ? 600 + 30 * r.int(10) : null,
      winbackHour: r.chance(0.15) ? 600 + 30 * r.int(10) : null,
    };
  });
}

const ctxOf = (a: CenterAgent): AgentContext => ({ id: a.id, roleIds: [], workFrom: a.workFrom, workTo: a.workTo, facts: { role: '', inShift: true, inHand: 0, doneToday: {} as never, quotaLeft: {} as never }, counters: {} });
const DATES = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'];
const momentAt = (day: number, minute: number) => ({ ...momentOf(new Date(`${DATES[day]}T00:00:00Z`), 'UTC'), minute });
const OFF: EngineDocument = { version: 1, enabled: true, rules: [], plans: [], assignments: [] };

/** What today's real pull would ask her at this minute, in the engine's words. */
const todays = (settings: CenterSettings, seats: readonly CenterAgent[], puller: CenterAgent, minute: number): string[] => {
  const decision = decidePull(settings, { onDuty: seats, puller, minute });
  return engineBucketsOf(decision ? decision.choices.map((c) => c.bucket) : PULL_BUCKETS);
};

/** The minutes worth asking: every edge of every slot and the minute on each side of it, then some at random. */
function minutesOf(r: Rng, settings: CenterSettings, seats: readonly CenterAgent[]): number[] {
  const edges = (['noAnswer', 'winback'] as const).flatMap((k) => forcedSlots(settings.forced[k], seats, k).flatMap((s) => [s.from, s.to]));
  const near = [0, 1439, ...edges.flatMap((e) => [e - 1, e, e + 1])].filter((m) => m >= 0 && m < 1440);
  return [...new Set([...near, ...Array.from({ length: 12 }, () => r.int(1440))])];
}

const CASES = 2400;

describe('(a) + (b) an empty engine document changes nothing: resolve() asks the buckets today\'s decidePull asks', () => {
  it(`${CASES} seeded cases, every girl, every edge minute`, () => {
    let forcedSeen = 0;
    let nullSeen = 0;
    for (let seed = 1; seed <= CASES; seed++) {
      const r = rngOf(seed);
      const settings = genSettings(r);
      if (!validateCenterSettings(settings).ok) throw new Error(`seed ${seed}: the generator made settings the model refuses`);
      const seats = genSeats(r);
      const numbers = r.chance(0.5) ? { hand: 1 + r.int(8) } : null;
      for (const puller of seats) {
        for (const minute of minutesOf(r, settings, seats)) {
          const base = baseStateOf(settings, seats, numbers, { puller, minute });
          const got: Resolved = resolve({ document: OFF, base, queue: NEUTRAL_QUEUE }, ctxOf(puller), momentAt(seed % 7, minute));
          const want = todays(settings, seats, puller, minute);
          if (JSON.stringify(got.buckets) !== JSON.stringify(want)) throw new Error(`seed ${seed} ${puller.id} @${minute}: engine ${got.buckets.join()} ≠ today ${want.join()}`);
          expect(got.filters).toEqual({});
          expect(got.stack).toEqual({});
          if (numbers) for (const b of got.buckets) expect(got.caps[b]).toEqual({ IN_HAND: numbers.hand });
          else expect(got.caps).toEqual({});
          if (decidePull(settings, { onDuty: seats, puller, minute })?.forced.length) forcedSeen++;
          else if (!decidePull(settings, { onDuty: seats, puller, minute })) nullSeen++;
        }
      }
    }
    // The generator really reaches both worlds, or this proves nothing.
    expect(forcedSeen).toBeGreaterThan(2000);
    expect(nullSeen).toBeGreaterThan(500);
  });

  it('a few cases walked over a WHOLE WEEK — every girl, every minute of seven days', () => {
    for (let seed = 9000; seed < 9006; seed++) {
      const r = rngOf(seed);
      const settings = { ...genSettings(r), forced: { noAnswer: genRotation(r), winback: genRotation(r) } };
      const seats = genSeats(r);
      for (let day = 0; day < 7; day++) {
        for (const puller of seats) {
          for (let minute = 0; minute < 1440; minute++) {
            const got = resolve({ document: OFF, base: baseStateOf(settings, seats, null, { puller, minute }), queue: NEUTRAL_QUEUE }, ctxOf(puller), momentAt(day, minute)).buckets;
            const want = todays(settings, seats, puller, minute);
            if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`seed ${seed} day ${day} ${puller.id} @${minute}: ${got.join()} ≠ ${want.join()}`);
          }
        }
      }
    }
  });

  it('the named cases: all-today, alone, everybody forced, a girl who does not take winback', () => {
    const rotation = (start: string, slotMinutes: number, agentsAtOnce: number, newInterrupts: boolean): ForcedRotation => ({ start, slotMinutes, agentsAtOnce, newInterrupts });
    const seat = (id: string, takesWinback = true): CenterAgent => ({ id, name: `موظفة ${id}`, workFrom: 540, workTo: 1020, takesWinback, noAnswerHour: null, winbackHour: null });
    const ask = (settings: CenterSettings, seats: CenterAgent[], who: string, minute: number): readonly string[] => baseStateOf(settings, seats, null, { puller: seats.find((s) => s.id === who)!, minute }).buckets;
    expect(ask(CENTER_SETTINGS_TODAY, [seat('a')], 'a', 600)).toEqual(['NEW', 'DEFERRED_DUE', 'NO_ANSWER_DUE', 'WINBACK_NEW', 'WINBACK_OLD']);
    const alone = { ...CENTER_SETTINGS_TODAY, forced: { noAnswer: rotation('10:00', 60, 1, false), winback: null } };
    expect(ask(alone, [seat('a')], 'a', 600)).toEqual(['NEW', 'NO_ANSWER_DUE', 'DEFERRED_DUE', 'WINBACK_NEW', 'WINBACK_OLD']);
    const two = [seat('a'), seat('b')];
    expect(ask(alone, two, 'a', 600)).toEqual(['NO_ANSWER_DUE', 'NEW', 'DEFERRED_DUE', 'WINBACK_NEW', 'WINBACK_OLD']);
    expect(ask(alone, two, 'b', 600)).toEqual(['NEW', 'DEFERRED_DUE', 'NO_ANSWER_DUE', 'WINBACK_NEW', 'WINBACK_OLD']);
    const interrupts = { ...alone, forced: { noAnswer: rotation('10:00', 60, 1, true), winback: null } };
    expect(ask(interrupts, two, 'a', 600)).toEqual(['NEW', 'NO_ANSWER_DUE', 'DEFERRED_DUE', 'WINBACK_NEW', 'WINBACK_OLD']);
    const everybody = { ...alone, forced: { noAnswer: rotation('10:00', 60, 2, false), winback: null } };
    expect(ask(everybody, two, 'a', 600)).toEqual(['NEW', 'NO_ANSWER_DUE', 'DEFERRED_DUE', 'WINBACK_NEW', 'WINBACK_OLD']);
    const noWinback = [seat('a', false), seat('b')];
    expect(ask(alone, noWinback, 'a', 700)).toEqual(['NEW', 'DEFERRED_DUE', 'NO_ANSWER_DUE']);
    expect(todayOrder(alone, noWinback, { puller: noWinback[0], minute: 700 })).toEqual(['NEW', 'DEFERRED_DUE', 'NO_ANSWER_DUE']);
  });
});

// ───────────────────────── (c) today, written as rules ─────────────────────────

/** Today's settings as ENGINE RULES: the saved order as an always-on layer for each kind of girl, and each forced stretch as a layer with its own window. */
function todayAsRules(settings: CenterSettings, seats: readonly CenterAgent[]): EngineDocument {
  const rules: Rule[] = [];
  const assignments: Assignment[] = [];
  const add = (rule: Rule, userIds: string[]): void => {
    const checked = validateRule(rule);
    if (!checked.ok) throw new Error(checked.errorAr);
    rules.push(rule);
    assignments.push({ id: `as-${rule.id}`, ruleId: rule.id, userIds, roleIds: [] });
  };
  const rule = (id: string, buckets: string[], window?: { from: string; to: string }): Rule => ({
    id, nameAr: `قاعدة ${id}`, enabled: true, locked: false, blend: 'REPLACE', filters: null, limits: {}, end: null, oneOff: false,
    when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [], ...(window && { window }) } },
    then: [{ action: 'PULL', buckets }],
  });
  const decided = settings.pullOrder !== null || settings.forced.noAnswer !== null || settings.forced.winback !== null;
  const order = settings.pullOrder ?? PULL_BUCKETS;
  const groups = [
    { name: 'takers', ids: seats.filter((s) => s.takesWinback).map((s) => s.id), buckets: engineBucketsOf(order) },
    { name: 'others', ids: seats.filter((s) => !s.takesWinback).map((s) => s.id), buckets: engineBucketsOf(order.filter((b) => b !== 'WINBACK')) },
  ];
  // These sit BELOW the forced stretches: the smaller id has the last word, and `z` sorts after `a`.
  if (decided) for (const g of groups) if (g.ids.length > 0) add(rule(`z-order-${g.name}`, g.buckets), g.ids);
  const edges = [...new Set([0, 1440, ...(['noAnswer', 'winback'] as const).flatMap((k) => forcedSlots(settings.forced[k], seats, k).flatMap((s) => [s.from, s.to]))].map((e) => Math.min(1440, Math.max(0, e))))].sort((a, b) => a - b);
  for (const seat of seats) {
    const own = groups.find((g) => g.ids.includes(seat.id))!;
    for (let i = 0; i + 1 < edges.length; i++) {
      const wanted = engineBucketsOf(todayOrder(settings, seats, { puller: seat, minute: edges[i] }));
      if (!decided || JSON.stringify(wanted) === JSON.stringify(own.buckets)) continue;
      add(rule(`a-${seat.id}-${edges[i]}`, wanted, edges[i] === 0 && edges[i + 1] === 1440 ? undefined : { from: hhmm(edges[i]), to: edges[i + 1] === 1440 ? '00:00' : hhmm(edges[i + 1]) }), [seat.id]);
    }
  }
  const document: EngineDocument = { version: 1, enabled: true, rules, plans: [], assignments };
  const checked = validateEngineDocument(document);
  if (!checked.ok) throw new Error(checked.errorAr);
  return document;
}

describe('(c) today written as engine rules resolves exactly as today', () => {
  it(`${CASES / 2} seeded cases: the rules path = decidePull, every girl, every edge minute`, () => {
    let layered = 0;
    for (let seed = 20000; seed < 20000 + CASES / 2; seed++) {
      const r = rngOf(seed);
      const settings = genSettings(r);
      const seats = genSeats(r);
      const document = todayAsRules(settings, seats);
      for (const puller of seats) {
        for (const minute of minutesOf(r, settings, seats)) {
          const got = resolve({ document, base: DEFAULT_BASE, queue: NEUTRAL_QUEUE }, ctxOf(puller), momentAt(seed % 7, minute));
          const want = todays(settings, seats, puller, minute);
          if (JSON.stringify(got.buckets) !== JSON.stringify(want)) throw new Error(`seed ${seed} ${puller.id} @${minute}: rules ${got.buckets.join()} ≠ today ${want.join()}`);
          if (got.why.some((w) => w.code === 'APPLIED')) layered++;
        }
      }
    }
    expect(layered).toBeGreaterThan(1000);
  });
});

// ───────────────────────── (d) the switch ─────────────────────────

describe('(d) engine OFF is the identity — the contract of the Phase 2 pull adapter', () => {
  it('with `enabled: false` the answer is exactly the base, whatever rules the document holds', () => {
    for (let seed = 40000; seed < 40300; seed++) {
      const r = rngOf(seed);
      const settings = genSettings(r);
      const seats = genSeats(r);
      const document: EngineDocument = { ...todayAsRules(settings, seats), enabled: false };
      const puller = r.pick(seats);
      const minute = r.int(1440);
      const base = baseStateOf(settings, seats, { hand: 3 }, { puller, minute });
      const got = resolve({ document, base, queue: NEUTRAL_QUEUE }, ctxOf(puller), momentAt(0, minute));
      expect({ buckets: got.buckets, filters: got.filters, caps: got.caps, stack: got.stack }).toEqual(base);
      expect(got.why).toEqual([]);
      expect(got.effects).toEqual([]);
    }
  });
});
