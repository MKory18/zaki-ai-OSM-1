import { World, COUNTRY, minutesBefore, pullFrom, rule, where } from './pull-proof-world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkProposal, type AiAgentState, type AiLimitState, type AiRefusalCode } from '../ai-limits';
import { CENTER_SETTINGS_TODAY } from '../settings-model';
import type { PullBucket } from '../settings-model';

/**
 * RE2a3 — THE AI MODE PULLS BY THE ENGINE, AND THE JUDGE READS THE SAME RESOLVER. Through the REAL `POST /api/confirmation/pull` (memory database, injected clock, rules written
 * in the engine's own format): with the store in AI mode and the engine ON, the pull follows the rules; the AI judge, fed the SAME fixtures through the SAME resolver
 * (`readEngineForAi`), accepts exactly what the pull would give and refuses — with the engine's own reason — what it would not. Engine OFF, both are today's.
 */

let route: () => Promise<Response>;
let readEngineForAi: typeof import('./ai-read').readEngineForAi;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  route = (await import('@/app/api/confirmation/pull/route')).POST;
  readEngineForAi = (await import('./ai-read')).readEngineForAi;
});
afterAll(() => vi.useRealTimers());

const AGENT: AiAgentState = {
  id: 'a1', name: 'a1', workFrom: 0, workTo: 24 * 60, takesWinback: false, noAnswerHour: null, winbackHour: null,
  mayWork: true, load: 0, withoutAttempt: 0, handLimit: 99, givenOtherThanNew: false,
};

/** Four waiting orders, one per kind: two new (one from Facebook), a retry and a postponed one that is due. */
function desk(w: World): { id: string; bucket: PullBucket }[] {
  w.order({ id: 'new-fb', createdAt: minutesBefore(w.now, 900), source: 'Facebook' });
  w.order({ id: 'new-man', createdAt: minutesBefore(w.now, 800), source: 'Manual' });
  w.order({ id: 'retry-1', createdAt: minutesBefore(w.now, 700), confirmationStatus: 'NO_ANSWER', attempts: 1 });
  w.order({ id: 'def-1', createdAt: minutesBefore(w.now, 600), confirmationStatus: 'POSTPONED', postponedUntil: minutesBefore(w.now, 5) });
  return [
    { id: 'new-fb', bucket: 'NEW' },
    { id: 'new-man', bucket: 'NEW' },
    { id: 'retry-1', bucket: 'NO_ANSWER_DUE' },
    { id: 'def-1', bucket: 'DEFERRED_DUE' },
  ];
}

/** What the judge says of each order for her — through the very resolver the pull reads. */
async function judged(w: World, rows: { id: string; bucket: PullBucket }[]): Promise<Record<string, AiRefusalCode | 'ok'>> {
  const settings = { ...CENTER_SETTINGS_TODAY, mode: 'AI' as const };
  const engine = await readEngineForAi({ ...w.ids, country: COUNTRY, now: w.now, settings }, [AGENT], rows, { returns: async () => null, routing: async () => null });
  const state: AiLimitState = {
    ...(engine ? { engine } : {}),
    settings: { pullOrder: null, forced: settings.forced, noAnswerPlan: null },
    agents: [AGENT],
    orders: rows.map((r) => ({ orderId: r.id, bucket: r.bucket, noAnswerCount: 0, firstNoAnswerBy: null, daysSinceFirstNoAnswer: null, minutesSinceLastNoAnswer: null, blockedFor: new Map(), winbackOffers: null, customerKey: `c-${r.id}` })),
    minute: 10 * 60,
    caps: { withoutAttempt: 99, total: 99 },
  };
  return Object.fromEntries(rows.map((r) => {
    const v = checkProposal(state, { orderId: r.id, agentId: 'a1', atMinute: null, discount: null });
    return [r.id, v.ok ? 'ok' : v.code];
  }));
}

const accepted = (v: Record<string, string>): string[] => Object.keys(v).filter((id) => v[id] === 'ok').sort();

/** Everything the pull would give her, pressing until it has nothing. */
async function dealtAll(w: World): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < 8; i++) {
    const got = await w.pull(route, 'a1');
    if (!got.id) break;
    out.push(got.id);
  }
  return out.sort();
}

describe('AI mode + engine ON: the pull follows the rules and the judge agrees', () => {
  it('a filter on one bucket: only the Facebook new order is hers — to pull and to be suggested', async () => {
    const w = new World(['a1']);
    const rows = desk(w);
    w.setCenter({ mode: 'AI' });
    w.setEngine([rule('fb', { filters: where('order.source', 'is', 'Facebook'), then: [pullFrom(['NEW'])] })]);
    const verdict = await judged(w, rows);
    expect(verdict).toEqual({ 'new-fb': 'ok', 'new-man': 'ENGINE_FILTER', 'retry-1': 'ENGINE_BUCKET', 'def-1': 'ENGINE_BUCKET' });
    expect(await dealtAll(w)).toEqual(accepted(verdict));
    expect(w.line('new-fb')?.engine).toBeDefined(); // the engine dealt it, in AI mode
    expect(w.faults).toEqual([]);
  });

  it('the rules name the buckets: new and postponed, never the retries', async () => {
    const w = new World(['a1']);
    const rows = desk(w);
    w.setCenter({ mode: 'AI' });
    w.setEngine([rule('two', { then: [pullFrom(['DEFERRED_DUE', 'NEW'])] })]);
    const verdict = await judged(w, rows);
    expect(accepted(verdict)).toEqual(['def-1', 'new-fb', 'new-man']);
    expect(verdict['retry-1']).toBe('ENGINE_BUCKET');
    expect(await dealtAll(w)).toEqual(accepted(verdict));
  });

  it('a quota spent: the judge refuses the bucket exactly when the pull stops dealing it', async () => {
    const w = new World(['a1']);
    const rows = desk(w);
    w.setCenter({ mode: 'AI' });
    w.setEngine([rule('q', { then: [pullFrom(['NEW', 'NO_ANSWER_DUE']), { action: 'QUOTA', bucket: 'NEW', per: 'DAY', limit: 1 }] })]);
    expect(accepted(await judged(w, rows))).toEqual(['new-fb', 'new-man', 'retry-1']);
    expect((await w.pull(route, 'a1')).id).toBe('new-fb');
    const after = await judged(w, rows.filter((r) => r.id !== 'new-fb'));
    expect(after['new-man']).toBe('ENGINE_QUOTA');
    expect(after['retry-1']).toBe('ok');
    expect(await dealtAll(w)).toEqual(['retry-1']); // the pull moves on to the retries, as the judge says
  });

  it('a layer that does not reach her changes nothing: the judge and the pull are today’s', async () => {
    const w = new World(['a1']);
    const rows = desk(w);
    w.setCenter({ mode: 'AI' });
    w.setEngine([rule('else', { then: [pullFrom(['NEW'])] })], ['somebody-else']);
    const verdict = await judged(w, rows);
    expect(accepted(verdict)).toEqual(['def-1', 'new-fb', 'new-man', 'retry-1']);
    expect(await dealtAll(w)).toEqual(accepted(verdict));
  });

  it('the way back: engine off, the rule off — both give today’s answer again', async () => {
    const w = new World(['a1']);
    const rows = desk(w);
    w.setCenter({ mode: 'AI' });
    w.setEngine([rule('fb', { filters: where('order.source', 'is', 'Facebook'), then: [pullFrom(['NEW'])] })]);
    w.switchEngine(false);
    const off = await judged(w, rows);
    expect(accepted(off)).toEqual(['def-1', 'new-fb', 'new-man', 'retry-1']);
    expect(await dealtAll(w)).toEqual(accepted(off));
    expect(w.line('new-fb')?.engine).toBeUndefined();

    const v = new World(['a1']);
    const vrows = desk(v);
    v.setCenter({ mode: 'AI' });
    v.setEngine([rule('fb', { filters: where('order.source', 'is', 'Facebook'), then: [pullFrom(['NEW'])] })]);
    v.switchRule('fb', false);
    expect(accepted(await judged(v, vrows))).toEqual(['def-1', 'new-fb', 'new-man', 'retry-1']);
  });

  it('the manual mode still never deals by the engine', async () => {
    const w = new World(['a1']);
    desk(w);
    w.setCenter({ mode: 'MANUAL' });
    w.setEngine([rule('fb', { filters: where('order.source', 'is', 'Facebook'), then: [pullFrom(['NEW'])] })]);
    expect((await w.pull(route, 'a1')).id).toBe('new-fb'); // today's oldest first, which here is also the filter's: the line says who dealt it
    expect(w.line('new-fb')?.engine).toBeUndefined();
  });
});
