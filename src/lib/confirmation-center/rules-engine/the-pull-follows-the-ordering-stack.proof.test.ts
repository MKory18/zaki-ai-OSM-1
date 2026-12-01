import { World, at, minutesBefore, piece, pullFrom, rule, stackOf } from './pull-proof-world';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { OrderingStack } from './model';
import type { BucketKey } from './registry';

/**
 * RE2a2 PROOF — THE ORDERING STACK. Every piece of the stack decides, through the real pull, which order a girl is given first inside a bucket; a piece that is OFF is
 * skipped; with the rule off or the engine off the order is today's (the oldest first).
 */

let route: () => Promise<Response>;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  route = (await import('@/app/api/confirmation/pull/route')).POST;
});
afterAll(() => vi.useRealTimers());

const ordered = (stack: OrderingStack, buckets: BucketKey[] = ['NEW']) => rule('order', { blend: 'ORDER', then: [pullFrom(buckets, stack)] });

/** Pull until the bucket is empty: the order she was dealt them in. */
async function dealt(w: World, agent = 'a1'): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < 12; i++) {
    const got = await w.pull(route, agent);
    if (!got.id) break;
    out.push(got.id);
  }
  return out;
}

/** Three new orders: `mid` the oldest, `young` the newest, `old` between — by the age in minutes. */
function three(w: World, over: Record<string, Partial<Parameters<World['order']>[0]>> = {}): void {
  w.order({ id: 'oldest', createdAt: minutesBefore(w.now, 600), ...over.oldest });
  w.order({ id: 'middle', createdAt: minutesBefore(w.now, 300), ...over.middle });
  w.order({ id: 'newest', createdAt: minutesBefore(w.now, 10), ...over.newest });
}

describe('the pieces of the stack', () => {
  it('OLDEST and NEWEST', async () => {
    const w = new World(['a1']);
    three(w);
    w.setEngine([ordered(stackOf(piece('NEWEST')))]);
    expect(await dealt(w)).toEqual(['newest', 'middle', 'oldest']);
    const o = new World(['a1']);
    three(o);
    o.setEngine([ordered(stackOf(piece('OLDEST')))]);
    expect(await dealt(o)).toEqual(['oldest', 'middle', 'newest']);
  });

  it('SOURCE_RANK: the ranked sources first in their order, the excluded and the unranked last', async () => {
    const w = new World(['a1']);
    three(w, { oldest: { source: 'Manual' }, middle: { source: 'Facebook' }, newest: { source: 'TikTok' } });
    w.setEngine([ordered(stackOf(piece('SOURCE_RANK', { ranking: ['TikTok', 'Facebook'], excluded: ['Manual'] })))]);
    expect(await dealt(w)).toEqual(['newest', 'middle', 'oldest']);
  });

  it('TIME_WINDOW: the orders made inside the night window first', async () => {
    const w = new World(['a1'], at(14, 0));
    // created at 02:30, 13:00 and 03:15 the same day (UTC): the two night ones first, the oldest of them first.
    w.order({ id: 'noon', createdAt: at(13, 0) });
    w.order({ id: 'night-2', createdAt: at(3, 15) });
    w.order({ id: 'night-1', createdAt: at(2, 30) });
    w.setEngine([ordered(stackOf(piece('TIME_WINDOW', { from: '00:00', to: '06:00' })))]);
    expect(await dealt(w)).toEqual(['night-1', 'night-2', 'noon']);
  });

  it('FRESH_UNDER: orders younger than N minutes first, then the rest oldest first', async () => {
    const w = new World(['a1']);
    three(w, { middle: { createdAt: minutesBefore(w.now, 20) }, newest: { createdAt: minutesBefore(w.now, 5) } });
    w.setEngine([ordered(stackOf(piece('FRESH_UNDER', { minutes: 30 })))]);
    // the two fresh ones (oldest of them first), then the old one
    expect(await dealt(w)).toEqual(['middle', 'newest', 'oldest']);
  });

  it('PROMISED_TIME (deferred): the promise that comes first, whatever the order’s age', async () => {
    const w = new World(['a1']);
    const deferred = (id: string, age: number, due: number) => w.order({ id, createdAt: minutesBefore(w.now, age), confirmationStatus: 'POSTPONED', postponedUntil: minutesBefore(w.now, due) });
    deferred('old-late', 900, 10);
    deferred('mid-early', 500, 300);
    deferred('young-mid', 100, 120);
    w.setEngine([ordered(stackOf(piece('PROMISED_TIME')), ['DEFERRED_DUE'])]);
    expect(await dealt(w)).toEqual(['mid-early', 'young-mid', 'old-late']);
  });

  it('VALUE_RANGE_FIRST: the order’s own value, in its own currency, picks the range that goes first', async () => {
    const w = new World(['a1']);
    three(w, { oldest: { totalAmount: 5 }, middle: { totalAmount: 75 }, newest: { totalAmount: 500 } });
    w.setEngine([ordered(stackOf(piece('VALUE_RANGE_FIRST', { ranges: [{ from: 50, to: 100 }, { from: 400, to: 1000 }] })))]);
    expect(await dealt(w)).toEqual(['middle', 'newest', 'oldest']);
  });

  it('LATE_RETRY_SHARE: of every N pulls, a share goes first to the retries — evenly', async () => {
    const w = new World(['a1']);
    for (let i = 1; i <= 3; i++) w.order({ id: `new-${i}`, createdAt: minutesBefore(w.now, 600 - i) });
    for (let i = 1; i <= 3; i++) w.order({ id: `retry-${i}`, createdAt: minutesBefore(w.now, 700 - i), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.setEngine([ordered(stackOf(piece('LATE_RETRY_SHARE', { percent: 50 })), ['NEW', 'NO_ANSWER_DUE'])]);
    // 50%: new, retry, new, retry … (the same pull number always answers the same)
    expect(await dealt(w)).toEqual(['new-1', 'retry-1', 'new-2', 'retry-2', 'new-3', 'retry-3']);
  });
});

describe('how the stack combines', () => {
  it('the top piece decides, the next breaks its ties', async () => {
    const w = new World(['a1']);
    three(w, { oldest: { source: 'TikTok' }, middle: { source: 'Manual' }, newest: { source: 'TikTok' } });
    w.setEngine([ordered(stackOf(piece('SOURCE_RANK', { ranking: ['TikTok'] }), piece('NEWEST')))]);
    expect(await dealt(w)).toEqual(['newest', 'oldest', 'middle']);
  });

  it('a piece that is OFF is skipped; with every piece off it is today’s order', async () => {
    const w = new World(['a1']);
    three(w, { newest: { source: 'TikTok' } });
    w.setEngine([ordered(stackOf(piece('SOURCE_RANK', { ranking: ['TikTok'] }, false), piece('NEWEST', {}, false)))]);
    expect(await dealt(w)).toEqual(['oldest', 'middle', 'newest']);
  });

  it('«بلا» (no ordering) is today’s order', async () => {
    const w = new World(['a1']);
    three(w);
    w.setEngine([rule('none', { blend: 'ORDER', then: [pullFrom(['NEW'], { none: true, pieces: [] })] })]);
    expect(await dealt(w)).toEqual(['oldest', 'middle', 'newest']);
  });

  it('the rule off, or the engine off: today’s order again', async () => {
    const w = new World(['a1']);
    three(w);
    w.setEngine([ordered(stackOf(piece('NEWEST')))]);
    w.switchRule('order', false);
    expect((await w.pull(route, 'a1')).id).toBe('oldest');
    w.switchRule('order', true);
    expect((await w.pull(route, 'a1')).id).toBe('newest');
    w.switchEngine(false);
    expect((await w.pull(route, 'a1')).id).toBe('middle');
    expect(w.faults).toEqual([]);
  });

  it('an ORDER rule never changes who is in: a bucket it does not name is still dealt after, in today’s order', async () => {
    const w = new World(['a1']);
    three(w);
    w.order({ id: 'retry', createdAt: minutesBefore(w.now, 900), confirmationStatus: 'NO_ANSWER', attempts: 1 });
    w.setEngine([ordered(stackOf(piece('NEWEST')))]);
    expect(await dealt(w)).toEqual(['newest', 'middle', 'oldest', 'retry']);
  });

  it('the window is cut from the end the first piece wants: the newest of many, not the oldest 200', async () => {
    const w = new World(['a1']);
    for (let i = 0; i < 230; i++) w.order({ id: `o${String(i).padStart(3, '0')}`, createdAt: minutesBefore(w.now, 1000 - i) });
    w.setEngine([ordered(stackOf(piece('NEWEST')))]);
    expect((await w.pull(route, 'a1')).id).toBe('o229');
  });
});
