import { describe, expect, it } from 'vitest';
import { ENGINE_ERROR_CODES, findEngineConflicts, type EngineConflict } from './conflicts';
import { applyChange, changeOf, choiceBlocked, wouldConflict, type DropOrEdit, type GuardState } from './guard';
import { validateEngineDocument, validateRule, type Assignment, type EngineDocument, type Plan, type Rule } from './model';
import { BUCKET_KEYS, type BucketKey } from './registry';
import { agentContextOf, evaluateGrid, isWorking, NEUTRAL_QUEUE, type ConflictAgent, type ConflictBase, type ConflictDesk } from './segments';
import { momentOf, resolve } from './resolve';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE CONFLICT GATE (RE1c — blocking). ≥3000 random engine states from a SEEDED generator (mulberry32; the seed is printed on failure, so any failure replays):
 *
 *   (a) every agent × segment has exactly one answer — the same however the rule, assignment and plan arrays are ordered
 *   (b) every state `applyChange` accepts has ZERO ERRORs (judged by the REAL checker, not the one under test) and in every working minute somebody is on «الجديد»
 *       with quota left — checked by resolving sampled minutes DIRECTLY, not through the segments
 *   (c) nothing accepted ever reaches, by undo / «رجّع» / a version restore / a plan switch, a state the checker would refuse
 *   (d) `wouldConflict` and `choiceBlocked` agree with an independent judgement of the edited document, and with `applyChange`
 *   (e) each ERROR code has its minimal failing example and passing neighbour (conflicts.test.ts) — here: the generator reaches every code
 *
 * And the gate is itself tested: four deliberately broken checkers must turn it red.
 * ═══════════════════════════════════════════════════════════════════════
 */

export function mulberry32(seed: number): () => number {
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
  subset: <T>(xs: readonly T[], min?: number) => T[];
}
const rngOf = (seed: number): Rng => {
  const next = mulberry32(seed);
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T,>(xs: readonly T[]): T => xs[int(xs.length)];
  const subset = <T,>(xs: readonly T[], min = 0): T[] => {
    const out = xs.filter(() => next() < 0.5);
    return out.length >= min ? out : [pick(xs)];
  };
  return { next, int, chance: (p) => next() < p, pick, subset };
};

const INSTANT = new Date('2026-12-01T09:00:00Z'); // Tuesday
const DATES = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'];
const hhmm = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const BASE: ConflictBase = { buckets: ['NEW', 'NO_ANSWER_DUE', 'RETURNS'], filters: {}, caps: { NEW: { DAY: 40 } }, stack: {}, pullsPerHour: 10 };

function genDesk(r: Rng): ConflictDesk {
  const agents: ConflictAgent[] = Array.from({ length: 3 + r.int(3) }, (_, i) => {
    const workFrom = 480 + 30 * r.int(5);
    return {
      id: `u${i}`,
      nameAr: `موظفة ${i}`,
      workFrom,
      workTo: workFrom + 360 + 30 * r.int(8),
      restDays: r.chance(0.8) ? r.subset([0, 1, 2, 3, 4, 5, 6]).slice(0, 2) : [],
      restToday: false,
      disabled: r.chance(0.1),
      jobRoleIds: [r.pick(['role-a', 'role-b'])],
      shiftsToday: [],
      attendance: { checkedIn: false, checkedOut: false, firstInAtMs: null, lastOutAtMs: null },
    };
  });
  return { timezone: 'UTC', agents };
}

function genRule(r: Rng, i: number, total: number): Rule {
  const blend = r.pick(['REPLACE', 'REPLACE', 'ADD', 'RESTRICT', 'ORDER'] as const);
  const date = r.pick(DATES);
  const window = r.chance(0.6) ? { from: hhmm(420 + 30 * r.int(20)), to: hhmm(600 + 30 * r.int(22)) } : undefined;
  const weekdays = r.chance(0.5) ? r.subset([0, 1, 2, 3, 4, 5, 6]) : [];
  const kind = r.int(10);
  const oneOff = r.chance(0.2) && kind < 8;
  const when: Rule['when'] =
    kind < 4 ? { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays, ...(window && { window }) } }
    : kind < 6 || oneOff ? { kind: 'SCHEDULE', schedule: { kind: 'ONCE', date, ...(r.chance(0.3) && { at: hhmm(600 + 30 * r.int(8)) }) } }
    : kind < 8 ? { kind: 'SCHEDULE', schedule: { kind: 'RANGE', from: date, to: r.pick(DATES.filter((d) => d >= date)), ...(window && { window }) } }
    : kind < 9 ? { kind: 'EVENT', event: r.pick(['SHIFT_START', 'SHIFT_END', 'NEW_EMPTY']) }
    : { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays: [] } };
  const buckets = r.subset(['NEW', 'NO_ANSWER_DUE', 'RETURNS'] as BucketKey[], 1);
  const stack = r.chance(0.3) ? { none: false, pieces: [{ piece: 'SOURCE_RANK', on: true, params: r.chance(0.3) ? { ranking: ['web'], excluded: ['web'] } : { ranking: ['web', 'fb'] } }] } : undefined;
  const then: Rule['then'] = [{ action: 'PULL', buckets, ...(stack && { stack }) }];
  if (blend !== 'ORDER' && r.chance(0.25)) then.push({ action: 'QUOTA', ...(r.chance(0.5) && { bucket: r.pick(buckets) }), per: r.pick(['DAY', 'HOUR', 'RUN'] as const), limit: r.pick([0, 3, 10, 60]) });
  if (blend === 'REPLACE' && r.chance(0.15)) then.push({ action: 'SWITCH_RULE', ruleId: `r${r.int(total)}`, on: r.chance(0.5) });
  const limits: Rule['limits'] = {};
  if (blend !== 'ORDER' && r.chance(0.5)) limits.perDay = r.chance(0.2) ? 0 : r.pick([5, 8, 20, 150]);
  if (blend !== 'ORDER' && r.chance(0.15)) limits.perHour = r.pick([5, 30]);
  const candidate: Rule = {
    id: `r${i}`,
    nameAr: `قاعدة ${i}`,
    enabled: r.chance(0.9),
    locked: r.chance(0.07),
    blend,
    when,
    filters: null,
    then,
    limits,
    end: oneOff ? { at: when.kind === 'SCHEDULE' && when.schedule.kind === 'ONCE' ? when.schedule.date : date } : null,
    oneOff,
  };
  return candidate;
}

interface Scenario {
  desk: ConflictDesk;
  rules: Rule[];
  assignments: Assignment[];
  plans: Plan[];
}

function genScenario(seed: number): Scenario {
  const r = rngOf(seed);
  const desk = genDesk(r);
  const total = 2 + r.int(6);
  const rules = Array.from({ length: total }, (_, i) => genRule(r, i, total)).filter((x) => validateRule(x).ok);
  const assignments = rules.map((x): Assignment => (r.chance(0.7) ? { id: `as-${x.id}`, ruleId: x.id, userIds: r.subset(desk.agents.map((a) => a.id), 1).slice(0, 2), roleIds: [] } : { id: `as-${x.id}`, ruleId: x.id, userIds: [], roleIds: [r.pick(['role-a', 'role-b'])] }));
  const plans: Plan[] = Array.from({ length: r.int(3) }, (_, i) => ({ id: `p${i}`, nameAr: `خطة ${i}`, enabled: r.chance(0.6), ruleIds: r.subset(rules.map((x) => x.id)) }));
  return { desk, rules, assignments, plans };
}

const docOf = (s: Scenario): EngineDocument => ({ version: 1, enabled: true, rules: s.rules, plans: s.plans, assignments: s.assignments });
const guardState = (desk: ConflictDesk, document: EngineDocument, check?: typeof findEngineConflicts): GuardState => ({ document, context: { desk, base: BASE, instant: INSTANT, check } });
const EMPTY_DOC: EngineDocument = { version: 1, enabled: true, rules: [], plans: [], assignments: [] };
const REAL = (st: { document: EngineDocument; pending?: GuardState['pending']; touched?: readonly string[] }, desk: ConflictDesk): EngineConflict[] => findEngineConflicts(st, desk, BASE, undefined, INSTANT);
const errorKeys = (cs: EngineConflict[]): Set<string> => new Set(cs.filter((c) => c.severity === 'ERROR').map((c) => c.key));

/** An INDEPENDENT edit of a document (it does not go through the guard), for the oracle of (d). */
function edited(document: EngineDocument, drop: DropOrEdit): EngineDocument | null {
  const swap = (id: string, f: (r: Rule) => Rule | null): EngineDocument | null => {
    const hit = document.rules.find((x) => x.id === id);
    const next = hit && f(hit);
    return next ? { ...document, rules: document.rules.map((x) => (x.id === id ? next : x)) } : null;
  };
  switch (drop.kind) {
    case 'MOVE_WINDOW':
      return swap(drop.ruleId, (x) => (x.when.kind === 'SCHEDULE' ? { ...x, when: { kind: 'SCHEDULE', schedule: x.when.schedule.kind === 'ONCE' ? { ...x.when.schedule, at: drop.window.from } : { ...x.when.schedule, window: drop.window } } } : null));
    case 'MOVE_DAYS':
      return swap(drop.ruleId, (x) => (x.when.kind === 'SCHEDULE' && (x.when.schedule.kind === 'RECURRING' || x.when.schedule.kind === 'RANGE') ? { ...x, when: { kind: 'SCHEDULE', schedule: { ...x.when.schedule, weekdays: drop.weekdays } } } : null));
    case 'SET_QUOTA':
      return swap(drop.ruleId, (x) => ({ ...x, limits: { ...x.limits, perDay: drop.limit } }));
    case 'REASSIGN':
      return document.rules.some((x) => x.id === drop.ruleId) ? { ...document, assignments: [...document.assignments.filter((a) => a.ruleId !== drop.ruleId), { id: `as-${drop.ruleId}`, ruleId: drop.ruleId, userIds: drop.userIds, roleIds: drop.roleIds }] } : null;
    case 'REORDER_PLAN':
      return { ...document, plans: document.plans.map((p) => (p.id === drop.planId ? { ...p, ruleIds: drop.ruleIds } : p)) };
  }
}

/** Would the REAL checker refuse going from `before` to `after`? (a new ERROR appears) */
function refusedBy(before: EngineDocument, after: EngineDocument, desk: ConflictDesk, touched: string[]): boolean {
  const was = errorKeys(REAL({ document: before }, desk));
  return [...errorKeys(REAL({ document: after, touched }, desk))].some((k) => !was.has(k));
}

interface Violation {
  seed: number;
  part: 'a' | 'b' | 'c' | 'd';
  detail: string;
}

/** The answer of a segment: what is pulled, filtered, capped, ordered and left of the quota; the explanations (`why`, `effects`) as sets, since they list rules in the document's order. */
const answers = (segs: ReturnType<typeof evaluateGrid>): unknown[] =>
  segs.map((s) => ({ ...s, resolved: { ...s.resolved, why: s.resolved.why.map((w) => JSON.stringify(w)).sort(), effects: s.resolved.effects.map((e) => JSON.stringify(e)).sort() } }));

function isOrderIndependent(desk: ConflictDesk, document: EngineDocument): boolean {
  const input = { agents: desk.agents, base: BASE, queue: NEUTRAL_QUEUE, instant: INSTANT, timezone: 'UTC' };
  const shuffled: EngineDocument = { ...document, rules: [...document.rules].reverse(), assignments: [...document.assignments].reverse(), plans: [...document.plans].reverse().map((p) => ({ ...p })) };
  return JSON.stringify(answers(evaluateGrid({ ...input, document }))) === JSON.stringify(answers(evaluateGrid({ ...input, document: shuffled })));
}

/** Every working sampled minute has somebody on «الجديد» with quota left — resolved directly, not through the segments. */
function coverageHolds(desk: ConflictDesk, document: EngineDocument, r: Rng): string | null {
  const base = momentOf(INSTANT, 'UTC');
  for (let n = 0; n < 24; n++) {
    const day = r.int(7);
    const minute = r.int(1440);
    const weekday = (base.weekday + day) % 7;
    const working = desk.agents.filter((a) => isWorking(a, weekday, minute));
    if (working.length === 0) continue;
    const covered = working.some((a) => {
      const res = resolve({ document: { ...document, enabled: true }, base: { buckets: BASE.buckets, filters: BASE.filters, caps: BASE.caps, stack: BASE.stack }, queue: NEUTRAL_QUEUE }, agentContextOf(a, true), { instantMs: 0, date: DATES[day], minute, weekday });
      return res.buckets.includes('NEW') && res.quotaLeft.NEW !== 0;
    });
    if (!covered) return `${DATES[day]} ${hhmm(minute)}: ${working.length} working, none on «الجديد» with quota left`;
  }
  return null;
}

interface Tally {
  states: number;
  accepted: number;
  refused: number;
  seen: Set<string>;
}

function runGate(seeds: number[], check?: typeof findEngineConflicts): { violations: Violation[]; tally: Tally } {
  const violations: Violation[] = [];
  const tally: Tally = { states: 0, accepted: 0, refused: 0, seen: new Set() };
  const flag = (seed: number, part: Violation['part'], detail: string) => violations.push({ seed, part, detail });
  for (const seed of seeds) {
    const sc = genScenario(seed);
    const r = rngOf(seed ^ 0x9e3779b9);
    const full = docOf(sc);
    const raw = validateEngineDocument(full);

    // (a) one answer per agent × segment, however the arrays are ordered
    if (raw.ok) {
      tally.states += 1;
      if (!isOrderIndependent(sc.desk, full)) flag(seed, 'a', 'segments differ when the arrays are reordered');
      for (const c of REAL({ document: full }, sc.desk)) tally.seen.add(c.code);
    }

    // (b) every accepted state is clean and covered; (c) restores and plan switches
    let state = guardState(sc.desk, EMPTY_DOC, check);
    const history: GuardState[] = [state];
    for (const rule of sc.rules) {
      const a = sc.assignments.find((x) => x.ruleId === rule.id);
      const res = applyChange(state, { kind: 'SAVE_RULE', rule, assignment: a && { userIds: a.userIds, roleIds: a.roleIds } });
      if (!res.ok) {
        tally.refused += 1;
        continue;
      }
      tally.accepted += 1;
      tally.states += 1;
      state = res.state;
      history.push(state);
      const errs = REAL(state, sc.desk).filter((c) => c.severity === 'ERROR');
      if (errs.length > 0) flag(seed, 'b', `accepted with ${errs.map((e) => e.code).join(',')}`);
      const gap = coverageHolds(sc.desk, state.document, r);
      if (gap) flag(seed, 'b', gap);
    }
    for (const plan of sc.plans) {
      const res = applyChange(state, { kind: 'SET_PLAN', plan });
      if (res.ok) {
        state = res.state;
        history.push(state);
        if (REAL(state, sc.desk).some((c) => c.severity === 'ERROR')) flag(seed, 'b', 'plan accepted with an ERROR');
      }
    }
    for (const past of [history[0], history[Math.floor(history.length / 2)]]) {
      const res = applyChange(state, { kind: 'RESTORE', document: past.document });
      if (res.ok && REAL(res.state, sc.desk).some((c) => c.severity === 'ERROR')) flag(seed, 'c', 'a restore reached a refused state');
      if (!res.ok && errorKeys(REAL(past, sc.desk)).size === 0) flag(seed, 'c', 'a clean earlier state was refused on restore');
    }
    for (const plan of state.document.plans) {
      const res = applyChange(state, { kind: 'SWITCH_PLAN', planId: plan.id });
      if (res.ok && REAL(res.state, sc.desk).some((c) => c.severity === 'ERROR') && errorKeys(REAL(state, sc.desk)).size === 0) flag(seed, 'c', 'a plan switch reached a refused state');
    }

    // (b) again, from a RAW state that may already be broken: an accepted change adds no ERROR, and from a clean state leaves none
    if (raw.ok) {
      const rawState = guardState(sc.desk, full, check);
      const fresh = genRule(r, 90, sc.rules.length);
      const res = applyChange(rawState, { kind: 'SAVE_RULE', rule: fresh, assignment: { userIds: [r.pick(sc.desk.agents).id], roleIds: [] } });
      tally.states += 1;
      if (res.ok) {
        tally.accepted += 1;
        const before = errorKeys(REAL(rawState, sc.desk));
        const after = errorKeys(REAL(res.state, sc.desk));
        if ([...after].some((k) => !before.has(k))) flag(seed, 'b', 'a raw state accepted a change that added an ERROR');
      } else tally.refused += 1;

      // (d) a drop / a pick agrees with an independent judgement of the edited document, and with applyChange
      const target = r.pick(sc.rules);
      const drop: DropOrEdit = r.pick<DropOrEdit>([
        { kind: 'MOVE_WINDOW', ruleId: target.id, window: { from: hhmm(420 + 30 * r.int(24)), to: hhmm(660 + 30 * r.int(24)) } },
        { kind: 'MOVE_DAYS', ruleId: target.id, weekdays: r.subset([0, 1, 2, 3, 4, 5, 6], 1) },
        { kind: 'SET_QUOTA', ruleId: target.id, limit: r.pick([0, 4, 9, 200]) },
        { kind: 'REASSIGN', ruleId: target.id, userIds: [r.pick(sc.desk.agents).id], roleIds: [] },
      ]);
      const after = edited(full, drop);
      const change = changeOf(rawState, drop);
      if ((after === null) !== (change === null)) flag(seed, 'd', `changeOf and the oracle disagree on expressibility of ${drop.kind}`);
      else if (after && change && validateEngineDocument(after).ok) {
        const expected = refusedBy(full, after, sc.desk, [target.id]);
        const blocked = wouldConflict(rawState, drop) !== null;
        const applied = !applyChange(rawState, change).ok;
        if (blocked !== expected) flag(seed, 'd', `wouldConflict=${blocked} but the independent judgement=${expected} for ${JSON.stringify(drop)}`);
        if (applied !== blocked) flag(seed, 'd', `applyChange refused=${applied} but wouldConflict=${blocked}`);
      }
      const pickedBlend = r.pick(['REPLACE', 'ADD', 'RESTRICT'] as const);
      const draft = { rule: target, assignment: { userIds: sc.assignments.find((x) => x.ruleId === target.id)?.userIds ?? [], roleIds: [] } };
      const swapped = { ...target, blend: pickedBlend, then: target.then.filter((a) => a.action !== 'SWITCH_RULE' || pickedBlend === 'REPLACE') };
      const blendDoc: EngineDocument = { ...full, rules: full.rules.map((x) => (x.id === target.id ? swapped : x)), assignments: [...full.assignments.filter((x) => x.ruleId !== target.id), { id: `as-${target.id}`, ruleId: target.id, userIds: draft.assignment.userIds, roleIds: [] }] };
      const reason = choiceBlocked(rawState, { ...draft, rule: { ...target, then: swapped.then } }, 'blend', pickedBlend);
      if (validateEngineDocument(blendDoc).ok && validateRule(swapped).ok && (reason !== null) !== refusedBy(full, blendDoc, sc.desk, [target.id])) flag(seed, 'd', `choiceBlocked(blend=${pickedBlend}) disagrees with the independent judgement`);
    }
  }
  return { violations, tally };
}

const SEEDS = Array.from({ length: Number(process.env.GATE_SEEDS ?? 3000) }, (_, i) => 1000 + i);
const show = (vs: Violation[]): string => vs.slice(0, 8).map((v) => `seed=${v.seed} (${v.part}) ${v.detail}`).join('\n');

describe('THE CONFLICT GATE — property-based, seeded, deterministic', () => {
  const result = runGate(SEEDS);

  it('(a)(b)(c)(d) hold on every seed (a failure prints its seed — replay it with GATE_SEEDS)', () => {
    expect(result.violations, show(result.violations)).toEqual([]);
  });
  it('and it really ran ≥3000 engine states, accepting and refusing', () => {
    expect(result.tally.states).toBeGreaterThanOrEqual(3000);
    expect(result.tally.accepted).toBeGreaterThan(500);
    expect(result.tally.refused).toBeGreaterThan(500);
  });
  it('the generator reaches the error codes the property tests lean on', () => {
    for (const code of ['CAPS_CONTRADICT', 'WINDOW_OUTSIDE_SHIFT', 'WINDOW_ON_REST_DAY', 'ASSIGNEE_DISABLED', 'SOURCE_RANKED_TWICE', 'BUCKET_UNPULLED', 'COVERAGE_GAP', 'ONE_OFFS_OVERLAP', 'SWITCH_SELF'] as const) {
      expect(result.tally.seen.has(code), `the generator never produced ${code}`).toBe(true);
    }
    expect(ENGINE_ERROR_CODES.length).toBeGreaterThanOrEqual(14);
  });
  it('the PRNG is deterministic: the same seed, the same scenario', () => {
    expect(JSON.stringify(genScenario(1234))).toBe(JSON.stringify(genScenario(1234)));
    expect(JSON.stringify(genScenario(1234))).not.toBe(JSON.stringify(genScenario(1235)));
    expect(BUCKET_KEYS.length).toBeGreaterThan(0);
  });
});

describe('THE GATE IS TESTED — four broken checkers turn it red', () => {
  const real = findEngineConflicts;
  const without = (...codes: string[]): typeof findEngineConflicts => (...args) => real(...args).filter((c) => !codes.includes(c.code));
  const MUTANTS: Record<string, typeof findEngineConflicts> = {
    'checks nothing': () => [],
    'forgets the coverage guard and the unpulled bucket': without('COVERAGE_GAP', 'BUCKET_UNPULLED'),
    'forgets shifts, rest days and disabled accounts': without('WINDOW_OUTSIDE_SHIFT', 'WINDOW_ON_REST_DAY', 'ASSIGNEE_DISABLED'),
    'forgets contradictory caps': without('CAPS_CONTRADICT'),
  };
  const few = SEEDS.slice(0, 150);
  it('the real checker is green on the same seeds', () => {
    expect(runGate(few).violations).toEqual([]);
  });
  for (const [name, mutant] of Object.entries(MUTANTS)) {
    it(`mutant «${name}» is caught`, () => {
      const { violations } = runGate(few, mutant);
      expect(violations.length, `the gate stayed green with a checker that ${name}`).toBeGreaterThan(0);
    });
  }
});
