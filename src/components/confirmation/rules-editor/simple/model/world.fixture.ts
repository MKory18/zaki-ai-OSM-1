import { findEngineConflicts, type EngineConflict } from '@/lib/confirmation-center/rules-engine/conflicts';
import type { GuardState } from '@/lib/confirmation-center/rules-engine/guard';
import type { EngineDocument, Rule } from '@/lib/confirmation-center/rules-engine/model';
import type { BucketKey } from '@/lib/confirmation-center/rules-engine/registry';
import type { ConflictAgent, ConflictBase, ConflictDesk } from '@/lib/confirmation-center/rules-engine/segments';

/**
 * THE WORLD THE PROPERTY TESTS OF THE SIMPLE MODEL RUN IN — test support only (nothing in production reads it).
 * A seeded generator (mulberry32, the one the conflict gate uses: the seed is printed on failure, so any failure replays), a small desk with two roles, and random rules.
 * Ids and engine nouns only: no customer field and no staff name exists here.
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

export interface Rng {
  next: () => number;
  int: (n: number) => number;
  chance: (p: number) => boolean;
  pick: <T>(xs: readonly T[]) => T;
}
export const rngOf = (seed: number): Rng => {
  const next = mulberry32(seed);
  const int = (n: number) => Math.floor(next() * n);
  return { next, int, chance: (p) => next() < p, pick: <T,>(xs: readonly T[]): T => xs[int(xs.length)] };
};

export const INSTANT = new Date('2026-12-01T09:00:00Z');
export const BASE: ConflictBase = { buckets: ['NEW', 'NO_ANSWER_DUE', 'RETURNS'], filters: {}, caps: { NEW: { DAY: 40 } }, stack: {}, pullsPerHour: 10 };
export const EMPTY_DOC: EngineDocument = { version: 1, enabled: true, rules: [], plans: [], assignments: [] };

const hhmm = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const agent = (id: string, role: string, workFrom: number, workTo: number, restDays: number[]): ConflictAgent => ({
  id,
  nameAr: `موظفة ${id}`,
  workFrom,
  workTo,
  restDays,
  restToday: false,
  disabled: false,
  jobRoleIds: [role],
  shiftsToday: [],
  attendance: { checkedIn: false, checkedOut: false, firstInAtMs: null, lastOutAtMs: null },
});
export const DESK: ConflictDesk = { timezone: 'UTC', agents: [agent('a1', 'role-a', 540, 1020, [5]), agent('a2', 'role-a', 540, 1020, [5]), agent('a3', 'role-b', 600, 1080, [6])] };
export const AGENT_IDS = DESK.agents.map((a) => a.id);
export const ROLE_IDS = ['role-a', 'role-b'];

export const guardOf = (document: EngineDocument = EMPTY_DOC): GuardState => ({ document, context: { desk: DESK, base: BASE, instant: INSTANT } });

/** The REAL checker's ERRORs on a state — the oracle, not the thing under test. */
export const errorsOf = (s: Pick<GuardState, 'document' | 'pending'>): EngineConflict[] =>
  findEngineConflicts({ document: s.document, pending: s.pending }, DESK, BASE, undefined, INSTANT).filter((c) => c.severity === 'ERROR');

export function genRule(r: Rng, id: string): Rule {
  const blend = r.pick(['REPLACE', 'REPLACE', 'ADD', 'RESTRICT', 'ORDER'] as const);
  const from = 420 + 30 * r.int(16);
  const window = r.chance(0.7) ? { from: hhmm(from), to: hhmm(from + 60 + 30 * r.int(8)) } : undefined;
  const weekdays = r.chance(0.5) ? [r.int(7), r.int(7)].filter((d, i, all) => all.indexOf(d) === i).sort((a, b) => a - b) : [];
  const buckets = [r.pick(['NEW', 'NO_ANSWER_DUE', 'RETURNS'] as BucketKey[])];
  const limits: Rule['limits'] = blend !== 'ORDER' && r.chance(0.5) ? { perDay: r.chance(0.15) ? 0 : r.pick([5, 8, 20, 150]) } : {};
  return { id, nameAr: `قاعدة ${id}`, enabled: r.chance(0.9), locked: r.chance(0.05), blend, when: { kind: 'SCHEDULE', schedule: { kind: 'RECURRING', weekdays, ...(window && { window }) } }, filters: null, then: [{ action: 'PULL', buckets }], limits, end: null, oneOff: false };
}
