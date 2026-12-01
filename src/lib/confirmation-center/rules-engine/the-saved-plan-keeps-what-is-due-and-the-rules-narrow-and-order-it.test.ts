import { World, minutesBefore, piece, pullFrom, rule, stackOf, where } from './pull-proof-world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * RE2a3 — THE SAVED NO-ANSWER PLAN × THE ENGINE'S FILTERS AND ORDERING. Through the REAL `POST /api/confirmation/pull`: the PLAN stays the authority on what is due and whose
 * turn it is; the rules' filter narrows the plan-due orders, their ordering stack orders them, and an order the plan does not call due is NEVER dealt, whatever the rules say.
 */

let route: () => Promise<Response>;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  route = (await import('@/app/api/confirmation/pull/route')).POST;
});
afterAll(() => vi.useRealTimers());

/** Attempt 1 is the pull's; the second is due 60 minutes after it, by anybody. */
const PLAN = { minGapMinutes: 0, attempts: [{ day: 1, when: { kind: 'AFTER' as const, minutes: 60 }, who: 'ANY' as const }] };

function planned(): World {
  const w = new World(['a1']);
  w.setCenter({ noAnswerPlan: PLAN });
  // Due (rung more than an hour ago): the oldest fails the filter below; two pass it. One that passes it is NOT due (rung 20 minutes ago).
  w.order({ id: 'due-old-manual', createdAt: minutesBefore(w.now, 700), source: 'Manual', confirmationStatus: 'NO_ANSWER', attempts: 1 });
  w.order({ id: 'due-mid-fb', createdAt: minutesBefore(w.now, 500), source: 'Facebook', confirmationStatus: 'NO_ANSWER', attempts: 1 });
  w.order({ id: 'due-new-fb', createdAt: minutesBefore(w.now, 300), source: 'Facebook', confirmationStatus: 'NO_ANSWER', attempts: 1 });
  w.order({ id: 'not-due-fb', createdAt: minutesBefore(w.now, 20), source: 'Facebook', confirmationStatus: 'NO_ANSWER', attempts: 1 });
  return w;
}
const dealt = async (w: World, n = 6): Promise<string[]> => {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const got = await w.pull(route, 'a1');
    if (!got.id) break;
    out.push(got.id);
  }
  return out;
};
const retries = (over: Partial<Parameters<typeof rule>[1]>) => rule('r', { then: [pullFrom(['NO_ANSWER_DUE'])], ...over });

describe('with a saved plan, the engine narrows and orders ON TOP of what the plan says is due', () => {
  it('the plan alone (no rule says anything): the due ones, oldest first, and never the one that is not due', async () => {
    const w = planned();
    w.setEngine([rule('r', { then: [pullFrom(['NO_ANSWER_DUE'])] })]);
    expect(await dealt(w)).toEqual(['due-old-manual', 'due-mid-fb', 'due-new-fb']);
  });

  it('a filter: a plan-due order that fails it is skipped; a not-due order that matches it is NEVER dealt', async () => {
    const w = planned();
    w.setEngine([retries({ filters: where('order.source', 'is', 'Facebook') })]);
    expect(await dealt(w)).toEqual(['due-mid-fb', 'due-new-fb']);
    expect(w.faults).toEqual([]);
  });

  it('the ordering stack orders the due ones — newest first here — and still never the not-due one', async () => {
    const w = planned();
    w.setEngine([rule('r', { then: [pullFrom(['NO_ANSWER_DUE'], stackOf(piece('NEWEST')))] })]);
    expect(await dealt(w)).toEqual(['due-new-fb', 'due-mid-fb', 'due-old-manual']);
  });

  it('filter and ordering together', async () => {
    const w = planned();
    w.setEngine([rule('r', { filters: where('order.source', 'is', 'Facebook'), then: [pullFrom(['NO_ANSWER_DUE'], stackOf(piece('NEWEST')))] })]);
    expect(await dealt(w)).toEqual(['due-new-fb', 'due-mid-fb']);
  });

  it('time passes: the not-due order becomes due by the PLAN, and then the rules deal it', async () => {
    const w = planned();
    w.setEngine([retries({ filters: where('order.source', 'is', 'Facebook') })]);
    expect(await dealt(w)).toEqual(['due-mid-fb', 'due-new-fb']);
    w.advance(45); // 65 minutes since its call
    expect(await dealt(w)).toEqual(['not-due-fb']);
  });

  it('the way back: rule off, engine off — the plan alone deals, oldest due first', async () => {
    const w = planned();
    w.setEngine([retries({ filters: where('order.source', 'is', 'Facebook') })]);
    w.switchRule('r', false);
    expect(await dealt(w)).toEqual(['due-old-manual', 'due-mid-fb', 'due-new-fb']);
    const e = planned();
    e.setEngine([retries({ filters: where('order.source', 'is', 'Facebook') })]);
    e.switchEngine(false);
    expect(await dealt(e)).toEqual(['due-old-manual', 'due-mid-fb', 'due-new-fb']);
  });

  it('NO plan saved: nothing changes — the rules’ filter and ordering deal the whole pool, not-due or not', async () => {
    const w = new World(['a1']);
    w.order({ id: 'old-manual', createdAt: minutesBefore(w.now, 700), source: 'Manual', confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.order({ id: 'fresh-fb', createdAt: minutesBefore(w.now, 20), source: 'Facebook', confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.setEngine([retries({ filters: where('order.source', 'is', 'Facebook') })]);
    expect(await dealt(w)).toEqual(['fresh-fb']);
  });
});
