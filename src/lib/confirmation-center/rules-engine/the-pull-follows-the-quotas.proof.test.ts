import { World, at, minutesBefore, pullFrom, rule } from './pull-proof-world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * RE2a2 PROOF — THE QUOTAS. A girl's quota per bucket, per hour, per day, per run, per agent and in her hand — counted from the history lines the pulls already write —
 * moves her to her next bucket when it is spent, and ends her pull when every one is. The hand limit and the pace stay the pull's own and win.
 */

let route: () => Promise<Response>;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  route = (await import('@/app/api/confirmation/pull/route')).POST;
});
afterAll(() => vi.useRealTimers());

function desk(w: World, news = 4, retries = 4): void {
  for (let i = 1; i <= news; i++) w.order({ id: `new-${i}`, createdAt: minutesBefore(w.now, 900 - i) });
  for (let i = 1; i <= retries; i++) w.order({ id: `retry-${i}`, createdAt: minutesBefore(w.now, 1200 - i), confirmationStatus: 'NO_ANSWER', attempts: 1 });
}
const dealtBy = async (w: World, agent: string, n: number): Promise<(string | null)[]> => {
  const out: (string | null)[] = [];
  for (let i = 0; i < n; i++) out.push((await w.pull(route, agent)).id);
  return out;
};
const bothBuckets = (over: Parameters<typeof rule>[1] extends infer T ? Partial<T> : never) => rule('quota', { then: [pullFrom(['NEW', 'NO_ANSWER_DUE'])], ...over } as Parameters<typeof rule>[1]);

describe('a quota spent moves her to her next bucket', () => {
  it('per bucket, per day: two new ones, then the no-answer ones — and only hers; a colleague is not counted', async () => {
    const w = new World(['a1', 'a2']);
    desk(w);
    w.setEngine([bothBuckets({ limits: { perBucket: { NEW: 2 } } })]);
    expect(await dealtBy(w, 'a1', 4)).toEqual(['new-1', 'new-2', 'retry-1', 'retry-2']);
    expect((await w.pull(route, 'a2')).id).toBe('new-3'); // her own count, not a1's
  });

  it('per hour: the hour passes and the bucket is hers again', async () => {
    const w = new World(['a1']);
    desk(w);
    w.setEngine([bothBuckets({ then: [pullFrom(['NEW', 'NO_ANSWER_DUE']), { action: 'QUOTA', bucket: 'NEW', per: 'HOUR', limit: 1 }] })]);
    expect(await dealtBy(w, 'a1', 2)).toEqual(['new-1', 'retry-1']);
    w.advance(61);
    expect((await w.pull(route, 'a1')).id).toBe('new-2');
  });

  it('in her hand: while she holds one new order she takes no second, until it leaves her hand', async () => {
    const w = new World(['a1']);
    desk(w);
    w.setEngine([bothBuckets({ then: [pullFrom(['NEW', 'NO_ANSWER_DUE']), { action: 'QUOTA', bucket: 'NEW', per: 'IN_HAND', limit: 1 }] })]);
    expect(await dealtBy(w, 'a1', 2)).toEqual(['new-1', 'retry-1']); // new-1 is still in her hand
    w.mem.write('order', w.mem.row('order', 'new-1'), { claimedById: null, confirmationStatus: 'CONFIRMED', status: 'CONFIRMED' }); // she finished it
    expect((await w.pull(route, 'a1')).id).toBe('new-2');
  });

  it('per run: only what she pulled since she checked in counts', async () => {
    const w = new World(['a1']);
    desk(w);
    // She checked in at 09:00; an old pull at 08:00 (before it) counts for the day and not for the run.
    w.mem.insert('attendanceMark', { companyId: w.ids.companyId, userId: 'a1', kind: 'CHECK_IN', at: at(9, 0) });
    w.order({ id: 'earlier', createdAt: minutesBefore(w.now, 2000), confirmationStatus: 'CONFIRMED' });
    w.mem.insert('orderClaimHistory', { companyId: w.ids.companyId, orderId: 'earlier', userId: 'a1', action: 'CLAIMED', reason: 'PULL_NEXT', metadata: JSON.stringify({ why: 'NEW' }), createdAt: at(8, 0) });
    w.setEngine([bothBuckets({ then: [pullFrom(['NEW', 'NO_ANSWER_DUE']), { action: 'QUOTA', bucket: 'NEW', per: 'RUN', limit: 1 }] })]);
    expect(await dealtBy(w, 'a1', 2)).toEqual(['new-1', 'retry-1']); // one new this run, then her next bucket
  });

  it('per agent: every bucket together — when it is spent there is nothing for her now', async () => {
    const w = new World(['a1', 'a2']);
    desk(w);
    w.setEngine([bothBuckets({ limits: { perAgent: 2 } })]);
    const got = await w.pull(route, 'a1');
    expect(got.id).toBe('new-1');
    expect(await dealtBy(w, 'a1', 2)).toEqual(['new-2', null]);
    expect((await w.pull(route, 'a2')).id).toBe('new-3');
  });

  it('a quota of ZERO closes the bucket for her; «بلا حد» lets it through', async () => {
    const w = new World(['a1']);
    desk(w);
    w.setEngine([bothBuckets({ then: [pullFrom(['NEW', 'NO_ANSWER_DUE']), { action: 'QUOTA', bucket: 'NEW', per: 'DAY', limit: 0 }] })]);
    expect((await w.pull(route, 'a1')).id).toBe('retry-1');
    w.setEngine([bothBuckets({ then: [pullFrom(['NEW', 'NO_ANSWER_DUE']), { action: 'QUOTA', bucket: 'NEW', per: 'DAY', limit: 'UNLIMITED' }] })]);
    expect((await w.pull(route, 'a1')).id).toBe('new-1');
  });

  it('the rule off, or the engine off: no quota, today’s order', async () => {
    const w = new World(['a1']);
    desk(w);
    w.setEngine([bothBuckets({ limits: { perBucket: { NEW: 1 } } })]);
    expect(await dealtBy(w, 'a1', 2)).toEqual(['new-1', 'retry-1']);
    w.switchEngine(false);
    expect((await w.pull(route, 'a1')).id).toBe('new-2');
  });

  it('quotas count what the other doors dealt too — the lines of any pick say its bucket', async () => {
    const w = new World(['a1']);
    desk(w);
    // Pulled before the engine existed (today's pull: `why: NEW`) — and it counts.
    expect((await w.pull(route, 'a1')).id).toBe('new-1');
    w.setEngine([bothBuckets({ limits: { perBucket: { NEW: 1 } } })]);
    expect((await w.pull(route, 'a1')).id).toBe('retry-1');
  });
});

describe('the pull’s own limits stay the authority', () => {
  it('the hand limit refuses even when the quota is unlimited', async () => {
    const w = new World(['a1']);
    desk(w);
    w.setHand(1);
    w.setEngine([bothBuckets({ limits: { perDay: 'UNLIMITED' } })]);
    expect((await w.pull(route, 'a1')).id).toBe('new-1');
    const second = await w.pull(route, 'a1');
    expect(second.id).toBeNull();
    expect(second.status).toBe(409);
  });

  it('the pace of the pull refuses after its hourly number, whatever the quota says', async () => {
    const w = new World(['a1']);
    desk(w);
    w.setEngine([bothBuckets({ limits: { perDay: 'UNLIMITED' } })]);
    for (let i = 0; i < 40; i++) {
      w.mem.insert('orderClaimHistory', { companyId: w.ids.companyId, orderId: `gone-${i}`, userId: 'a1', action: 'CLAIMED', reason: 'PULL_NEXT', metadata: '{}', createdAt: minutesBefore(w.now, 5) });
    }
    const refused = await w.pull(route, 'a1');
    expect(refused.id).toBeNull();
    expect(refused.status).toBe(409);
  });
});
